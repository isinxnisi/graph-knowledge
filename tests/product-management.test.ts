import type {Pool} from 'pg';
import {describe,expect,it,vi} from 'vitest';
import {productBridgeOwner,productManagement,resolveProductLink} from '../lib/server/product-management';
import {conversationPrompt} from '../scripts/product-management/codex';
import {dispatchThemeRegistration} from '../lib/server/member/knowledge-theme-registration';
import {dispatchProductAuthoring,readEditorialProduct} from '../lib/server/member/product-editorial';

const {read}=vi.hoisted(()=>({read:vi.fn()}));
vi.mock('../lib/server/member/knowledge-theme-registration',()=>({dispatchThemeRegistration:vi.fn()}));
vi.mock('../lib/server/member/product-editorial',()=>({dispatchProductAuthoring:vi.fn(),readEditorialProduct:vi.fn()}));
vi.mock('../lib/server/knowledge-theme-authoring-reader',()=>({createThemeAuthoringReader:()=>({read})}));
vi.mock('../lib/server/knowledge-theme-editions',()=>({themeEditions:async()=>({published:{revision:2,releaseId:'release'},draft:null}),ordinaryThemeBaseline:async()=>null}));

const owner='b41871e0-898a-4fa2-8fe9-945596e86d17';
const requestId='66afc3f5-288f-4f04-abe2-acf0962ec81b';
const origin='https://graph-beta.isinxnisi.com';
const checkedAt='2026-11-29T01:00:00.000Z';
const link='https://www.amazon.com/dp/B000ABC123?tag=test-20';

describe('local product management',()=>{
 it('checks the affiliate retailer and item instead of inventing either',async()=>{
  await expect(resolveProductLink('US',link)).resolves.toEqual({asin:'B000ABC123',metadataSource:'https://www.amazon.com/dp/B000ABC123'});
  await expect(resolveProductLink('JP',link)).rejects.toThrow('販売地域');
  await expect(resolveProductLink('US',link,'B000XYZ999')).rejects.toThrow('商品ID');
  await expect(resolveProductLink('US','https://www.amazon.com/dp/B000ABC123')).rejects.toThrow('トラッキングID');
  const step=vi.fn<typeof fetch>().mockResolvedValue(new Response(null,{status:302,headers:{location:link}}));
  await expect(resolveProductLink('US','https://amzn.to/example',undefined,step)).resolves.toMatchObject({asin:'B000ABC123'});
  expect(step).toHaveBeenCalledWith(new URL('https://amzn.to/example'),expect.objectContaining({redirect:'manual'}));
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
  expect(prompt).not.toContain(token);
 });

 it('adds a regional offer while preserving the other offer, association and existing theme pins',async()=>{
  const product={id:'item:one',title:'A History',language:'en',metadataSource:'https://www.amazon.co.jp/dp/B000JP0001'};
  const existingOffer={productId:product.id,marketplace:'JP',asin:'B000JP0001',affiliateUrl:'https://www.amazon.co.jp/dp/B000JP0001?tag=test-22',status:'ready',checkedAt};
  const appliesTo=[{kind:'entity',id:'entity:one'}];
  read.mockResolvedValue({target:{id:'theme:one',revision:2},theme:{id:'theme:one',revision:2,content:{productPins:[{id:product.id,revision:4},{id:'item:other',revision:1}]}},snapshot:{entities:[],records:[]}});
  vi.mocked(readEditorialProduct).mockResolvedValue({id:product.id,revision:4,product,offers:[existingOffer],reason:{ja:'関連書籍',en:'Related book'},appliesTo});
  vi.mocked(dispatchProductAuthoring).mockResolvedValue({id:product.id,revision:5});
  vi.mocked(dispatchThemeRegistration).mockResolvedValue({state:'saved'});
  const pool={} as Pool;
  await expect(productManagement(pool,pool,origin,owner,{action:'apply',requestId,checkedAt,themeId:'theme:one',themeRevision:2,product:{id:product.id,revision:4},link,market:'US'})).resolves.toMatchObject({product:{revision:5}});
  expect(dispatchProductAuthoring).toHaveBeenCalledWith(pool,owner,expect.objectContaining({expectedRevision:4,appliesTo,offers:[existingOffer,expect.objectContaining({marketplace:'US',asin:'B000ABC123',affiliateUrl:link})]}),true);
  expect(dispatchThemeRegistration).toHaveBeenCalledWith(owner,expect.objectContaining({action:'update-theme',editorial:{base:{revision:2,releaseId:'release'}},changes:{productPins:[{id:product.id,revision:5},{id:'item:other',revision:1}]}}));
 });
});
