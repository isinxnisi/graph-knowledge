import type {Pool,PoolClient} from 'pg';
import {beforeEach,describe,expect,it,vi} from 'vitest';
import {productBridgeOwner,productManagement,resolveProductLink} from '../lib/server/product-management';
import {conversationPrompt} from '../lib/domain/product-management-prompt';
import {officialProductRows} from '../lib/server/product-management-public';
import {dispatchThemeRegistration} from '../lib/server/member/knowledge-theme-registration';
import {dispatchProductAuthoring,readEditorialProduct} from '../lib/server/member/product-editorial';
import {insertProductEvent,productEvents,publicProductEvents,type ProductEvent} from '../lib/server/member/product-publications';
import {resolvePublicKnowledgeTheme} from '../lib/server/knowledge-foundation';

const {read}=vi.hoisted(()=>({read:vi.fn()}));
vi.mock('../lib/server/member/knowledge-theme-registration',()=>({dispatchThemeRegistration:vi.fn()}));
vi.mock('../lib/server/member/product-editorial',()=>({dispatchProductAuthoring:vi.fn(),readEditorialProduct:vi.fn(),authorizeProductOperator:vi.fn()}));
vi.mock('../lib/server/member/product-publications',async importOriginal=>({
 ...await importOriginal<typeof import('../lib/server/member/product-publications')>(),
 productEventByRequest:vi.fn(async()=>null),productEvents:vi.fn(async()=>[]),productEventHistory:vi.fn(async()=>[]),
 lockProductManagement:vi.fn(),insertProductEvent:vi.fn(),
}));
vi.mock('../lib/server/member/operations',()=>({memberTransaction:(_pool:Pool,write:(c:PoolClient)=>unknown)=>write({} as PoolClient)}));
vi.mock('../lib/server/knowledge-foundation',async importOriginal=>({
 ...await importOriginal<typeof import('../lib/server/knowledge-foundation')>(),resolvePublicKnowledgeTheme:vi.fn(),
}));
vi.mock('../lib/server/knowledge-theme-authoring-reader',()=>({createThemeAuthoringReader:()=>({read})}));
vi.mock('../lib/server/knowledge-theme-editions',()=>({themeEditions:async()=>({published:{revision:2,releaseId:'release'},draft:null,workingRevision:2})}));

const owner='b41871e0-898a-4fa2-8fe9-945596e86d17';
const requestId='66afc3f5-288f-4f04-abe2-acf0962ec81b';
const origin='https://graph-beta.isinxnisi.com';
const checkedAt='2026-11-29T01:00:00.000Z';
const link='https://www.amazon.com/dp/B000ABC123?tag=test-20';

describe('local product management',()=>{
 beforeEach(()=>{
  vi.clearAllMocks();
  vi.mocked(productEvents).mockResolvedValue([]);
 });
 it('combines products published on the formal theme and on its linked nodes without duplicating a product',async()=>{
  const theme={id:'theme:formal',revision:7,title:'Official theme',firstPublishedAt:checkedAt};
  const product={id:'item:one',workId:'work:one',title:'Official item',language:'ja',metadataSource:'https://example.org/book'};
  const jp={productId:product.id,marketplace:'JP',asin:'B000JP0001',affiliateUrl:'https://www.amazon.co.jp/dp/B000JP0001?tag=test-22',status:'ready',checkedAt};
  const us={productId:product.id,marketplace:'US',asin:'B000ABC123',affiliateUrl:link,status:'ready',checkedAt};
  const uk={...us,marketplace:'UK',affiliateUrl:'https://www.amazon.co.uk/dp/B000ABC123?tag=test-21'};
  const au={...us,marketplace:'AU',affiliateUrl:'https://www.amazon.com.au/dp/B000ABC123?tag=test-22'};
  const readPublic=vi.fn<typeof fetch>(async input=>{
   const url=new URL(String(input));
   expect(url.origin).toBe('https://plunode.net');
   expect(url.searchParams.get('themeId')).toBe(theme.id);
   expect(url.searchParams.get('revision')).toBe(String(theme.revision));
   const rows=url.searchParams.has('associations')
    ?[{product,offer:null,alternatives:[us,uk,au]},{product:{...product,id:'item:node-only'},offer:null,alternatives:[]}]
    :[{product,offer:jp,alternatives:[]}];
   return Response.json({products:rows});
  });
  const [row]=await officialProductRows([theme],readPublic);
  expect(row).toMatchObject({id:theme.id,canManage:false,productsKnown:true,working:[],
   published:[{id:product.id,workId:product.workId,offers:[jp,us,uk,au]},{id:'item:node-only',workId:product.workId,offers:[]}]});
  expect(readPublic).toHaveBeenCalledTimes(2);
 });

 it('returns work IDs in the editable catalogue and keeps older products without one',async()=>{
  const workId='work:one';
  const first={id:'item:one',revision:2}, legacy={id:'item:legacy',revision:1};
  const rows=[first,legacy].map(pin=>({...pin,content:{
   product:{id:pin.id,title:pin.id,language:'ja',metadataSource:'https://example.org/book',...(pin===first?{workId}:{})},
   offers:[],reason:{ja:'関連商品',en:'Related item'},appliesTo:[],
  }}));
  const member={query:vi.fn().mockResolvedValueOnce({rows}).mockResolvedValueOnce({rows:[]})} as unknown as Pool;
  const knowledge={query:vi.fn().mockResolvedValue({rows:[{id:'theme:one',title:'Theme',revision:2,published_revision:1,
   working_pins:[first,legacy],public_pins:[first,legacy]}]})} as unknown as Pool;
  await expect(productManagement(member,knowledge,origin,owner,{action:'list'})).resolves.toMatchObject({
   items:[{working:[{id:first.id,workId},{id:legacy.id,workId:''}],published:[{id:first.id,workId},{id:legacy.id,workId:''}]}],
  });
 });

 it('distinguishes a failed formal product read from a theme with no public products',async()=>{
  const readPublic=vi.fn<typeof fetch>(async input=>{
   const url=new URL(String(input));
   return url.searchParams.get('themeId')==='theme:failed'&&url.searchParams.has('associations')
    ?new Response(null,{status:503}):Response.json({products:[]});
  });
  const rows=await officialProductRows([
   {id:'theme:failed',revision:2,title:'Read failure'},
   {id:'theme:empty',revision:3,title:'No products'},
  ],readPublic);
  expect(rows.map(row=>[row.productsKnown,row.published])).toEqual([[false,[]],[true,[]]]);
 });

 it('checks the affiliate retailer and item instead of inventing either',async()=>{
  await expect(resolveProductLink('US',link)).resolves.toEqual({asin:'B000ABC123',metadataSource:'https://www.amazon.com/dp/B000ABC123'});
  await expect(resolveProductLink('JP',link)).rejects.toThrow('販売地域');
  await expect(resolveProductLink('US',link,'B000XYZ999')).rejects.toThrow('商品ID');
  await expect(resolveProductLink('US','https://www.amazon.com/dp/B000ABC123')).rejects.toThrow('トラッキングID');
  const step=vi.fn<typeof fetch>().mockResolvedValue(new Response(null,{status:302,headers:{location:link}}));
  await expect(resolveProductLink('US','https://amzn.to/example',undefined,step)).resolves.toMatchObject({asin:'B000ABC123'});
  expect(step).toHaveBeenCalledWith(new URL('https://amzn.to/example'),expect.objectContaining({redirect:'manual'}));
 });

 it.each([["UK","www.amazon.co.uk"],["AU","www.amazon.com.au"]] as const)(
  'accepts %s affiliate links and rejects the URL when the market selection differs',async(market,host)=>{
   const asin='B000ABC123',metadataSource='https://'+host+'/dp/'+asin,regionalLink=metadataSource+'?tag=test-22';
   await expect(resolveProductLink(market,regionalLink,asin)).resolves.toEqual({asin,metadataSource});
   const redirects=vi.fn<typeof fetch>().mockResolvedValue(new Response(null,{status:302,headers:{location:regionalLink}}));
   await expect(resolveProductLink(market,'https://amzn.to/regional',undefined,redirects)).resolves.toEqual({asin,metadataSource});
   await expect(resolveProductLink('US',regionalLink,asin)).rejects.toThrow('販売地域');
 });

 it('follows the Amazon app short link through its redirect service and checks the Amazon US ASIN',async()=>{
  const short='https://link.amazon/B05DMCEjn';
  const relay='https://amzlinks.in/B05DMCEjn';
  const landing='https://www.amazon.com/Pluto-Urasawa-Tezuka-Complete-Vol/dp/B0CXS8CRJJ?tag=test-20';
  const redirects=vi.fn<typeof fetch>(async url=>{
   const dest=String(url)===short?relay:landing;
   return new Response(null,{status:302,headers:{location:dest}});
  });
  await expect(resolveProductLink('US',short,'B0CXS8CRJJ',redirects)).resolves.toEqual({
   asin:'B0CXS8CRJJ',metadataSource:'https://www.amazon.com/dp/B0CXS8CRJJ',
  });
  expect(redirects).toHaveBeenNthCalledWith(1,new URL(short),expect.objectContaining({method:'GET',redirect:'manual'}));
  expect(redirects).toHaveBeenNthCalledWith(2,new URL(relay),expect.objectContaining({method:'GET',redirect:'manual'}));
  await expect(resolveProductLink('JP',short,'B0CXS8CRJJ',redirects)).rejects.toThrow('販売地域');
  await expect(resolveProductLink('US',short,'B000XYZ999',redirects)).rejects.toThrow('商品ID');
  await expect(resolveProductLink('US',relay,'B0CXS8CRJJ',redirects)).rejects.toThrow('Amazon');
  const unexpected=vi.fn<typeof fetch>().mockResolvedValue(new Response(null,{status:302,headers:{location:'https://example.org/redirect'}}));
  await expect(resolveProductLink('US',short,'B0CXS8CRJJ',unexpected)).rejects.toThrow('Amazon');
  expect(unexpected).toHaveBeenCalledTimes(1);
 });

 it('binds the dedicated connection to its environment and keeps it out of the copy prompt',()=>{
  const token='fixture-token-with-32-characters-only';
  const env={NODE_ENV:'test' as const,PLUNODE_PRODUCT_MANAGEMENT_TOKEN:token,PLUNODE_PRODUCT_MANAGEMENT_OWNER:owner,PLUNODE_PRODUCT_MANAGEMENT_ORIGIN:origin};
  const headers=new Headers({authorization:`Bearer ${token}`});
  expect(productBridgeOwner(headers,origin,env)).toBe(owner);
  expect(()=>productBridgeOwner(headers,'https://plunode.net',env)).toThrow();
  headers.set('Origin',origin);
  expect(()=>productBridgeOwner(headers,origin,env)).toThrow();
  const prompt=conversationPrompt({themeId:'theme:one',themeRevision:2,market:'US',link,product:{id:'item:one',revision:4}},origin,requestId,checkedAt);
  expect(prompt).toContain('item:one');
  expect(prompt).toContain('manage_theme_products');
  expect(prompt).toContain(requestId);
  expect(prompt).toContain('同じASINを掲載した販売店の情報');
  expect(prompt).toContain('画像の見た目から商品や版を判断しない');
  expect(prompt).not.toContain(token);
 });

 it('stages a regional offer independently of the theme while retaining the other offer and associations',async()=>{
  const product={id:'item:one',title:'A History',language:'en',metadataSource:'https://www.amazon.co.jp/dp/B000JP0001'};
  const existingOffer={productId:product.id,marketplace:'JP',asin:'B000JP0001',affiliateUrl:'https://www.amazon.co.jp/dp/B000JP0001?tag=test-22',status:'ready',checkedAt};
  const appliesTo=[{kind:'entity',id:'entity:one'},{kind:'entity',id:'entity:other-theme'}];
  read.mockResolvedValue({target:{id:'theme:one',revision:2},theme:{id:'theme:one',revision:2,content:{productPins:[{id:product.id,revision:4},{id:'item:other',revision:1}]}},snapshot:{entities:[{id:'entity:one',content:{name:'Node'}}],records:[]}});
  vi.mocked(readEditorialProduct).mockResolvedValue({id:product.id,revision:4,product,offers:[existingOffer],reason:{ja:'関連書籍',en:'Related book'},appliesTo});
  vi.mocked(dispatchProductAuthoring).mockImplementationOnce(async(_pool,_owner,_value,_managed,save)=>{
   const pin={id:product.id,revision:5};
   await save?.({} as PoolClient,pin);
   return pin;
  });
  const pool={} as Pool;
  await expect(productManagement(pool,pool,origin,owner,{action:'apply',requestId,checkedAt,themeId:'theme:one',themeRevision:1,product:{id:product.id,revision:4},link,market:'US'})).resolves.toMatchObject({state:'staged',product:{revision:5}});
  expect(dispatchProductAuthoring).toHaveBeenCalledWith(pool,owner,expect.objectContaining({expectedRevision:4,appliesTo,offers:[existingOffer,expect.objectContaining({marketplace:'US',asin:'B000ABC123',affiliateUrl:link})]}),true,expect.any(Function));
  expect(insertProductEvent).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({action:'stage',themeId:'theme:one',id:product.id,revision:5,targets:[appliesTo[0]]}));
  expect(dispatchThemeRegistration).not.toHaveBeenCalled();
 });

 it('returns the exact registered product details and its thumbnail only within the specified theme',async()=>{
  const imageId='e'.repeat(64);
  const pin={id:'item:detail',revision:3};
  const product={id:pin.id,title:'A History',language:'en',imageId,metadataSource:'https://example.org/book'};
  const offer={productId:pin.id,marketplace:'US',asin:'B000ABC123',affiliateUrl:link,status:'ready',checkedAt};
  const query=vi.fn().mockResolvedValueOnce({rows:[{...pin,content:{product,offers:[offer],reason:{ja:'関連商品',en:'Related item'},appliesTo:[]}}]})
   .mockResolvedValueOnce({rows:[]}).mockResolvedValueOnce({rows:[{thumbnail:Buffer.from('test'),alt:{ja:'表紙'}}]});
  const knowledge={query:vi.fn().mockResolvedValue({rows:[{id:'theme:one',title:'Theme',revision:2,published_revision:2,ordinary:true,working_pins:[pin],public_pins:[pin]}]})} as unknown as Pool;
  await expect(productManagement({query} as unknown as Pool,knowledge,origin,owner,{action:'detail',themeId:'theme:one',product:pin})).resolves.toMatchObject({
   product:{id:pin.id,title:product.title},revision:3,editable:true,workingOffers:[offer],publishedOffers:[offer],thumbnail:{base64:'dGVzdA==',alt:'表紙'},
  });
  expect(knowledge.query).toHaveBeenCalledWith(expect.stringContaining('o.id=$1'),['theme:one']);
  const unrelated={query:vi.fn().mockResolvedValue({rows:[]})} as unknown as Pool;
  await expect(productManagement({query:vi.fn().mockResolvedValue({rows:[]})} as unknown as Pool,unrelated,origin,owner,{action:'detail',themeId:'theme:unrelated',product:pin})).rejects.toMatchObject({code:'PRODUCT_NOT_IN_THEME'});
 });

 it('updates one existing link from the local edit command and preserves the image and other region',async()=>{
  const id='item:manual', imageId='b'.repeat(64);
  const target={id:'theme:one',revision:2};
  const jp={productId:id,marketplace:'JP',asin:'B000JP0001',affiliateUrl:'https://www.amazon.co.jp/dp/B000JP0001?tag=test-22',status:'ready',checkedAt};
  const us={productId:id,marketplace:'US',asin:'B000ABC123',affiliateUrl:link,status:'ready',checkedAt};
  read.mockResolvedValue({target,theme:{...target,content:{productPins:[{id,revision:4}]}},snapshot:{entities:[],records:[]}});
  vi.mocked(readEditorialProduct).mockResolvedValue({id,revision:4,product:{id,title:'A History',language:'en',metadataSource:'https://example.org/book',imageId},offers:[jp,us],reason:{ja:'関連商品',en:'Related item'},appliesTo:[]});
  vi.mocked(dispatchProductAuthoring).mockResolvedValue({id,revision:5});
  const pool={} as Pool;
  const editedLink=link.replace('test-20','other-20');
  await productManagement(pool,pool,origin,owner,{action:'edit',requestId,checkedAt,themeId:target.id,themeRevision:2,product:{id,revision:4},change:{kind:'link',market:'US',link:editedLink}});
  expect(dispatchProductAuthoring).toHaveBeenLastCalledWith(pool,owner,expect.objectContaining({action:'save-product',product:expect.objectContaining({imageId}),offers:[jp,{...us,affiliateUrl:editedLink}]}),true,expect.any(Function));
  expect(dispatchThemeRegistration).not.toHaveBeenCalled();
 });

 it('stores a pasted image as a new product version and keeps the registered offer',async()=>{
  const id='item:image', target={id:'theme:one',revision:2}, imageId='a'.repeat(64);
  const offer={productId:id,marketplace:'US',asin:'B000ABC123',affiliateUrl:link,status:'ready',checkedAt};
  read.mockResolvedValue({target,theme:{...target,content:{productPins:[{id,revision:4}]}},snapshot:{entities:[],records:[]}});
  vi.mocked(readEditorialProduct).mockResolvedValue({id,revision:4,product:{id,title:'A History',language:'en',metadataSource:'https://example.org/book'},offers:[offer],reason:{ja:'関連商品',en:'Related item'},appliesTo:[]});
  vi.mocked(dispatchProductAuthoring).mockResolvedValueOnce({imageId}).mockResolvedValueOnce({id,revision:5});
  const pool={} as Pool;
  await productManagement(pool,pool,origin,owner,{action:'edit',requestId,checkedAt,themeId:target.id,themeRevision:2,product:{id,revision:4},change:{kind:'image',image:{base64:'QUJDREVGRw==',provenance:{id:'product:art',kind:'generated',credit:'',terms:'生成画像'}}}});
  expect(dispatchProductAuthoring).toHaveBeenCalledWith(pool,owner,expect.objectContaining({action:'upload-product-image',role:'illustration'}));
  expect(dispatchProductAuthoring).toHaveBeenLastCalledWith(pool,owner,expect.objectContaining({action:'save-product',product:expect.objectContaining({imageId}),offers:[offer]}),true,expect.any(Function));
 });

 it('publishes only the selected edition and waits for the public snapshot to contain its target',async()=>{
  const themeId='theme:one',id='item:one',pin={id,revision:5},target={kind:'entity' as const,id:'entity:one'};
  const stage:ProductEvent={...pin,themeId,action:'stage',targets:[target],digest:'stage',owner,requestId,themeRevision:null,createdAt:new Date(checkedAt)};
  const existing={id:'item:other',revision:1};
  const row=(pin:{id:string;revision:number})=>({...pin,content:{product:{id:pin.id,title:pin.id,language:'en',metadataSource:'https://example.org/book'},offers:[],reason:{ja:'商品',en:'Product'},appliesTo:[target]}});
  const member={query:vi.fn(async(sql:string)=>({rows:sql.includes('jsonb_to_recordset')?[row(pin),row(existing)]:[]}))} as unknown as Pool;
  vi.mocked(productEvents).mockResolvedValue([stage]);
  const visible=[{id:target.id,revision:1}];
  const theme={id:themeId,title:'Theme with unreleased edits',revision:7,published_revision:2,ordinary:true,working_pins:[existing],public_pins:[existing],working_entities:visible,public_entities:[] as typeof visible};
  const query=vi.fn(async(sql:string)=>({rows:sql.includes('FOR SHARE OF h,o')?[{published_revision:2}]:[]}));
  const knowledge={query:vi.fn().mockResolvedValue({rows:[theme]}),connect:vi.fn().mockResolvedValue({query,release:vi.fn()})} as unknown as Pool;
  const command={action:'publish' as const,themeId,product:pin,expectedPublishedRevision:null,requestId:'78bae2cd-589d-4f52-9f05-55ba8d665908'};
  await expect(productManagement(member,knowledge,origin,owner,command)).rejects.toMatchObject({code:'PRODUCT_NOT_READY'});
  expect(insertProductEvent).not.toHaveBeenCalled();

  theme.public_entities=visible;
  vi.mocked(resolvePublicKnowledgeTheme).mockResolvedValue({snapshot:{entities:visible,records:[]}} as unknown as Awaited<ReturnType<typeof resolvePublicKnowledgeTheme>>);
  await expect(productManagement(member,knowledge,origin,owner,command)).resolves.toEqual({state:'published',product:pin});
  const event=vi.mocked(insertProductEvent).mock.calls[0][1];
  expect(event).toMatchObject({...pin,action:'publish',themeRevision:2,targets:[target]});
  expect(insertProductEvent).toHaveBeenCalledTimes(1);
  expect(dispatchThemeRegistration).not.toHaveBeenCalled();
  expect(query.mock.calls.every(([sql])=>!/UPDATE|INSERT/.test(sql))).toBe(true);
  const entries=[stage,{...event,createdAt:new Date(checkedAt)}];
  expect(publicProductEvents(entries,themeId,[])).toEqual([]);
  expect(publicProductEvents(entries,themeId,[target]).map(e=>e.revision)).toEqual([5]);
 });
});
