import {createHash,timingSafeEqual} from 'node:crypto';
import type {Pool} from 'pg';
import {z} from 'zod';
import {productAsin,productMarkets,type ManagedMarket,type ProductManagementBridgeCommand} from '../domain/product-management';
import {productSchema,offerSchema} from '../domain/product-contract';
import {productCatalogue} from '../domain/theme-products';
import {productPinSchema} from '../domain/product-pins';
import {knowledgePinSchema} from '../domain/knowledge-ids';
import {themeUpdateInputSchema} from '../domain/knowledge-theme-registration';
import {KnowledgeError} from './knowledge-foundation';
import {dispatchThemeRegistration} from './member/knowledge-theme-registration';
import {dispatchProductAuthoring,readEditorialProduct} from './member/product-editorial';
import {createThemeAuthoringReader} from './knowledge-theme-authoring-reader';
import {ordinaryThemeBaseline,themeEditions} from './knowledge-theme-editions';

const problem=(message:string,code='PRODUCT_MANAGEMENT_INPUT',status=400)=>new KnowledgeError(message,status,code);
const hash=(value:string)=>createHash('sha256').update(value).digest();
const productPinsSchema=productPinSchema.array();
const hostnames=new Set<string>(Object.values(productMarkets).map(m=>m.host));
const shortHosts=new Set(['amzn.to','link.amazon']);
const parseAmazon=(value:string)=>{
 const url=new URL(value);
 if(url.protocol!=='https:'||url.username||url.password||url.port||!hostnames.has(url.hostname)&&!shortHosts.has(url.hostname))throw problem('AmazonのHTTPSアフィリエイトリンクを指定してください。');
 return url;
};

export function productBridgeOwner(headers:Headers,origin:string,env=process.env){
 const token=env.PLUNODE_PRODUCT_MANAGEMENT_TOKEN;
 const tokenHash=env.PLUNODE_PRODUCT_MANAGEMENT_TOKEN_SHA256??(token&&token.length>=32?hash(token).toString('hex'):'');
 const authorization=headers.get('authorization')?.match(/^Bearer (\S{32,256})$/)?.[1];
 const owner=z.uuidv4().safeParse(env.PLUNODE_PRODUCT_MANAGEMENT_OWNER);
 if(!owner.success||!authorization||!/^[a-f0-9]{64}$/.test(tokenHash)||env.PLUNODE_PRODUCT_MANAGEMENT_ORIGIN!==origin||headers.has('origin')||
  !timingSafeEqual(hash(authorization),Buffer.from(tokenHash,'hex')))throw problem('商品管理の接続設定を確認してください。','PRODUCT_MANAGEMENT_DENIED',404);
 return owner.data;
}

export async function resolveProductLink(market:ManagedMarket,link:string,inputAsin?:string,request=fetch){
 let current=parseAmazon(link);
 for(let n=0;shortHosts.has(current.hostname);n++){
  if(n>=4)throw problem('短縮リンクの転送先を確認できません。Amazonの商品リンクを貼ってください。');
  let response:Response;
  try{response=await request(current,{method:'HEAD',redirect:'manual',signal:AbortSignal.timeout(4500)});}
  catch{throw problem('短縮リンクを照合できません。Amazonの商品リンクを貼ってください。','PRODUCT_LINK_UNAVAILABLE',422);}
  const next=response.headers.get('location');
  if(response.status<300||response.status>=400||!next)throw problem('短縮リンクの転送先を確認できません。Amazonの商品リンクを貼ってください。');
  current=parseAmazon(new URL(next,current).href);
 }
 if(current.hostname!==productMarkets[market].host)throw problem('リンク先のAmazonと選んだ販売地域が一致しません。');
 const asin=productAsin.safeParse(current.pathname.match(/\/(?:dp|gp\/product)\/([a-z0-9]{10})(?:\/|$)/iu)?.[1].toUpperCase());
 if(!asin.success||inputAsin&&inputAsin!==asin.data)throw problem('リンク先の商品IDを照合できません。商品ページのURLとASINを確認してください。');
 if(!shortHosts.has(new URL(link).hostname)&&!current.searchParams.get('tag'))throw problem('アソシエイトのトラッキングIDが入ったリンクを指定してください。');
 return {asin:asin.data,metadataSource:`https://${current.hostname}/dp/${asin.data}`};
}

function requestKey(requestId:string,step:string){
 const id=hash(requestId+'\0'+step).toString('hex');
 return `${id.slice(0,8)}-${id.slice(8,12)}-4${id.slice(13,16)}-8${id.slice(17,20)}-${id.slice(20,32)}`;
}

type StoredProduct=ReturnType<typeof parseProduct>;
function parseProduct(value:unknown){
 return z.object({id:z.string(),revision:z.number(),product:productSchema.omit({image:true}),offers:offerSchema.array(),
  reason:z.object({ja:z.string(),en:z.string()}),appliesTo:z.array(z.object({kind:z.enum(['entity','record']),id:z.string()})),themeManaged:z.boolean().optional()}).parse(value);
}

function summarizeProduct(row:StoredProduct){
 return {id:row.id,revision:row.revision,title:row.product.displayName?.ja||row.product.title,offers:row.offers};
}

async function productThumbnail(pool:Pool,id:string|undefined){
 if(!id)return null;
 const asset=(await pool.query('SELECT thumbnail,alt FROM product_image_asset WHERE id=$1',[id])).rows[0];
 return asset&&Buffer.isBuffer(asset.thumbnail)?{base64:asset.thumbnail.toString('base64'),alt:asset.alt?.ja??asset.alt?.en??''}:null;
}

async function saveSelectedProduct(pool:Pool,owner:string,requestId:string,selected:StoredProduct,offers:StoredProduct['offers']){
 const result=await dispatchProductAuthoring(pool,owner,{
  action:'save-product',requestId:requestKey(requestId,'product'),expectedRevision:selected.revision,
  product:selected.product,reason:selected.reason,appliesTo:selected.appliesTo,
  offers:offers.map(({image,...offer})=>{void image;return offer;}),
 },true);
 return productPinSchema.parse(result);
}

async function pinProduct(owner:string,requestId:string,target:{id:string;revision:number},base:{revision:number|null;releaseId:string|null},
 pins:z.infer<typeof productPinsSchema>,saved:z.infer<typeof productPinSchema>,reason:string){
 const productPins=pins.some(pin=>pin.id===saved.id)?pins.map(pin=>pin.id===saved.id?saved:pin):[...pins,saved];
 const payload=themeUpdateInputSchema.parse({requestId:requestKey(requestId,'theme'),target,editorial:{base},changes:{productPins},reason});
 const receipt=await dispatchThemeRegistration(owner,{action:'update-theme',...payload});
 const rejected=z.object({ok:z.literal(false),code:z.string(),message:z.string(),retryable:z.boolean().optional()}).safeParse(receipt);
 if(rejected.success)throw problem(rejected.data.message,rejected.data.code,rejected.data.retryable?503:409);
 return {requestId,product:saved,receipt};
}

async function standardAssociations(pool:Pool){
 const result=await pool.query(`WITH current AS (
  SELECT DISTINCT ON(id) id,revision,content FROM product_editorial_version WHERE NOT (content ? 'themeManaged') ORDER BY id,revision DESC
 ) SELECT id,revision,content FROM current WHERE jsonb_array_length(content->'appliesTo')>0`);
 return result.rows.map(row=>parseProduct({...row.content,id:row.id,revision:row.revision}));
}

export async function productManagement(pool:Pool,knowledge:Pool,origin:string,owner:string,command:ProductManagementBridgeCommand){
 if(command.action==='status')return dispatchThemeRegistration(owner,{action:'theme-status',requestId:requestKey(command.requestId,'theme')});
 if(command.action==='resolve'){
  const target=await resolveProductLink(command.market,command.link,command.asin);
  const saved=await pool.query(`WITH current AS (SELECT DISTINCT ON(id) id,revision,content FROM product_editorial_version ORDER BY id,revision DESC)
   SELECT id,revision,content FROM current WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(content->'offers') o WHERE o->>'asin'=$1 AND o->>'marketplace'=$2) ORDER BY id LIMIT 2`,[target.asin,command.market]);
  const matches=saved.rows.map(r=>parseProduct({...r.content,id:r.id,revision:r.revision}));
  return {...target,matches};
 }
 if(command.action==='list'||command.action==='detail'){
  const {rows}=await knowledge.query(`SELECT o.id,editing.content->>'title' AS title,editing.revision,p.published_revision,
   (d.revision IS NOT NULL OR p.published_revision IS NOT NULL) AS ordinary,
   editing.content->'productPins' AS working_pins,released.content->'productPins' AS public_pins,
   editing.content->'entityPins' AS working_entities,editing.content->'recordPins' AS working_records,
   released.content->'entityPins' AS public_entities,released.content->'recordPins' AS public_records
   FROM knowledge75.objects o JOIN knowledge75.theme_publications p ON p.theme_id=o.id
   LEFT JOIN knowledge75.theme_operator_drafts d ON d.theme_id=o.id
   JOIN knowledge75.revisions editing ON editing.kind='theme' AND editing.id=o.id AND editing.revision=COALESCE(d.revision,p.published_revision,o.current_revision)
   LEFT JOIN knowledge75.revisions released ON released.kind='theme' AND released.id=o.id AND released.revision=p.published_revision
   WHERE o.kind='theme' AND o.visibility='public' AND ($1::text IS NULL OR o.id=$1) ORDER BY o.id`,[command.action==='detail'?command.themeId:null]);
  const all=rows.flatMap(row=>[...productPinsSchema.parse(row.working_pins??[]),...productPinsSchema.parse(row.public_pins??[])]);
  const loaded=all.length?(await pool.query(`SELECT DISTINCT p.id,p.revision,p.content FROM product_editorial_version p
   JOIN jsonb_to_recordset($1::jsonb) AS pin(id text,revision int) ON p.id=pin.id AND p.revision=pin.revision`,[JSON.stringify(all)])).rows:[];
  const byPin=new Map(loaded.map(r=>[`${r.id}@${r.revision}`,parseProduct({...r.content,id:r.id,revision:r.revision})]));
  const associated=await standardAssociations(pool);
  const read=(pins:unknown,themeId:string,version:number|null,entities:unknown,records:unknown)=>{
   const selected=productPinsSchema.parse(pins??[]).map(pin=>{
    const row=byPin.get(`${pin.id}@${pin.revision}`);
    if(!row)throw problem('テーマが参照する商品版を取得できません。','PRODUCT_REFERENCE_MISSING',503);
    return summarizeProduct(row);
   });
   const shortlist=new Set(selected.map(p=>p.id));
   const entityIds=new Set(knowledgePinSchema.array().parse(entities??[]).map(p=>p.id));
   const recordIds=new Set(knowledgePinSchema.array().parse(records??[]).map(p=>p.id));
   const matches=associated.filter(p=>!shortlist.has(p.id)&&p.appliesTo.some(t=>(t.kind==='entity'?entityIds:recordIds).has(t.id)));
   const legacy=pins===null&&version?(()=>{
    const ids=new Set(productCatalogue.recommendations.filter(r=>r.target.kind==='theme'&&r.target.id===themeId&&r.target.revision===version&&r.state==='public').map(r=>r.productId));
    return productCatalogue.products.filter(p=>ids.has(p.id)&&!matches.some(m=>m.id===p.id)).map(p=>({id:p.id,revision:null,title:p.displayName?.ja||p.title,offers:productCatalogue.offers.filter(o=>o.productId===p.id)}));
   })():[];
   return [...selected,...matches.map(summarizeProduct),...legacy];
  };
  const items=rows.map(r=>({id:r.id,title:r.title,revision:r.revision,publishedRevision:r.published_revision,
   ordinary:r.ordinary,working:read(r.working_pins,r.id,r.revision,r.working_entities,r.working_records),published:read(r.public_pins,r.id,r.published_revision,r.public_entities,r.public_records)}));
  if(command.action==='list')return {markets:productMarkets,items};
  const item=items[0];
  const working=item?.working.find(p=>p.id===command.product.id);
  const published=item?.published.find(p=>p.id===command.product.id);
  const matching=[working,published].find(p=>p?.revision===command.product.revision);
  if(!matching)throw problem('このテーマの登録商品を読み直してください。','PRODUCT_NOT_IN_THEME',404);
  const row=matching.revision===null?null:byPin.get(matching.id+'@'+matching.revision)??associated.find(p=>p.id===matching.id&&p.revision===matching.revision);
  const product=row?.product??productCatalogue.products.find(p=>p.id===matching.id);
  if(!product)throw problem('登録商品を取得できません。','PRODUCT_REFERENCE_MISSING',503);
  return {product,revision:matching.revision,themeTitle:item.title,reason:row?.reason.ja??null,
   edition:matching.revision===published?.revision?'published':'working',
   workingOffers:working?.offers??[],publishedOffers:published?.offers??[],
   editable:item.ordinary&&matching.revision!==null&&working?.revision===matching.revision,
   thumbnail:await productThumbnail(pool,product.imageId)};
 }

 const editions=await themeEditions(knowledge,command.themeId);
 const ordinaryRevision=editions.draft?.revision??editions.published.revision;
 if(!ordinaryRevision)throw problem('公開版または通常編集の作業版ができてから商品を追加してください。','PRODUCT_THEME_UNAVAILABLE',409);
 // Reject an ordinary draft whose published base changed. Never switch the user's target silently.
 await ordinaryThemeBaseline(knowledge,command.themeId,ordinaryRevision,{base:editions.published});
 const read=await createThemeAuthoringReader(knowledge,origin).read(command.themeId,ordinaryRevision,'editorial');
 const nodes=[...read.snapshot.entities.map(e=>({kind:'entity' as const,id:e.id,label:e.content.name})),...read.snapshot.records.map(r=>({kind:'record' as const,id:r.id,label:r.content.assertion}))];
 const matchesNode=(target:{kind:'entity'|'record';id:string})=>nodes.some(node=>node.kind===target.kind&&node.id===target.id);
 const pins=read.theme.content.productPins??[];
 if(command.action==='context')return {id:read.theme.id,title:read.theme.content.title,revision:read.theme.revision,nodes,
  products:[...await Promise.all(pins.map(async p=>parseProduct(await readEditorialProduct(pool,p.id,p.revision)))),
   ...(await standardAssociations(pool)).filter(p=>!pins.some(pin=>pin.id===p.id)&&p.appliesTo.some(matchesNode))]};
 if(command.themeRevision!==ordinaryRevision)throw problem('テーマ版が更新されました。登録画面を読み直してください。','REVISION_CONFLICT',409);
 if(!read.theme.content.productPins&&productCatalogue.recommendations.some(r=>r.target.kind==='theme'&&r.target.id===read.theme.id&&r.target.revision===read.theme.revision&&r.state==='public')){
  throw problem('このテーマは旧形式の商品を参照しています。掲載中の商品を現行の商品版へ移してから追加してください。','LEGACY_PRODUCTS',409);
 }

 if(command.action==='edit'){
  const selected=parseProduct(await readEditorialProduct(pool,command.product.id,command.product.revision));
  const currentPin=pins.find(p=>p.id===selected.id);
  if(currentPin?.revision!==selected.revision&&(currentPin||selected.themeManaged||!selected.appliesTo.some(matchesNode))){
   throw problem('このテーマに掲載されている商品の版を選んでください。','PRODUCT_PIN_CHANGED',409);
  }
  if(!currentPin&&pins.length>=24)throw problem('このテーマの紹介商品は上限の24件に達しました。','PRODUCT_PIN_LIMIT',409);
  const change=command.change;
  let offers=selected.offers;
  if(change.kind==='link'){
   const {asin}=await resolveProductLink(change.market,change.link,change.asin);
   const previous=offers.find(offer=>offer.marketplace===change.market);
   if(previous&&previous.asin!==asin&&change.asin!==asin)throw problem('リンク先のASINが変わります。同じ商品であることを確認し、新しいASINを入力してください。','PRODUCT_EDITION_CHANGED',409);
   if(previous?.affiliateUrl===change.link&&previous.status==='ready')return {requestId:command.requestId,unchanged:true};
   offers=[...offers.filter(offer=>offer.marketplace!==change.market),{productId:selected.id,marketplace:change.market,asin,
    affiliateUrl:change.link,status:'ready',checkedAt:command.checkedAt}];
  }else{
   const result=await dispatchProductAuthoring(pool,owner,{action:'upload-product-image',requestId:requestKey(command.requestId,'image'),
    role:change.image.provenance.kind==='generated'?'illustration':'product-photo',...change.image,
    alt:selected.product.displayName??{ja:selected.product.title,en:selected.product.title}});
   selected.product.imageId=z.object({imageId:z.string()}).parse(result).imageId;
  }
  const saved=await saveSelectedProduct(pool,owner,command.requestId,selected,offers);
  return pinProduct(owner,command.requestId,read.target,editions.published,pins,saved,
   change.kind==='image'?'商品管理から既存商品の画像を更新':'商品管理から既存商品の販売リンクを更新');
 }

 const {asin,metadataSource}=await resolveProductLink(command.market,command.link,command.asin);
 const existing=command.product?parseProduct(await readEditorialProduct(pool,command.product.id,command.product.revision)):null;
 const prepared:StoredProduct|null=command.info?{
  id:`amazon:${command.market}:${asin}`,revision:0,
  product:{id:`amazon:${command.market}:${asin}`,workId:'',title:command.info.title,displayName:command.info.displayName,language:command.info.language,
   author:command.info.author,edition:command.info.edition,isbn:command.info.isbn||undefined,category:command.info.category,metadataSource},
  reason:command.info.reason,appliesTo:command.info.targets,offers:[],
 }:null;
 if(Boolean(existing)===Boolean(prepared))throw problem('既存の商品版または新規の商品情報を指定してください。');
 const selected=(existing??prepared)!;
 const pin=pins.find(p=>p.id===selected.id);
 const offer=selected.offers.find(o=>o.marketplace===command.market);
 const confirmedReuse=offer?.asin===asin&&offer.status==='ready';
 if(existing&&pin?.revision!==existing.revision&&!confirmedReuse&&(pin||existing.themeManaged||!existing.appliesTo.some(matchesNode)))throw problem('このテーマに掲載されている商品の版を選んでください。','PRODUCT_PIN_CHANGED',409);
 if(offer&&offer.status==='ready'&&offer.affiliateUrl!==command.link)throw problem('この地域には確認済みリンクがあります。既存リンクを保持しました。','PRODUCT_OFFER_EXISTS',409);
 if(!pin&&pins.length>=24)throw problem('このテーマの紹介商品は上限の24件に達しました。','PRODUCT_PIN_LIMIT',409);
 if(prepared&&prepared.appliesTo.some(target=>!matchesNode(target)))throw problem('掲載先は選択テーマ内のノードを指定してください。');
 if(existing&&(command.image||command.imageId))throw problem('商品画像の添付は新規商品で行ってください。');
 if(command.image&&command.imageId)throw problem('画像ファイルまたは登録済み画像IDを指定してください。');
 if(!prepared&&(!offer||offer.affiliateUrl!==command.link)&&!existing?.offers.length)throw problem('既存商品の版を特定できません。','PRODUCT_EDITION_UNVERIFIED',422);

 if(command.imageId)selected.product.imageId=command.imageId;
 if(command.image){
  const image=await dispatchProductAuthoring(pool,owner,{action:'upload-product-image',requestId:requestKey(command.requestId,'image'),role:'product-photo',...command.image,alt:selected.product.displayName??{ja:selected.product.title,en:selected.product.title}});
  selected.product.imageId=z.object({imageId:z.string()}).parse(image).imageId;
 }
 const saved=confirmedReuse?productPinSchema.parse({id:selected.id,revision:selected.revision}):await saveSelectedProduct(pool,owner,command.requestId,selected,
  [...selected.offers.filter(o=>o.marketplace!==command.market),{productId:selected.id,marketplace:command.market,asin,affiliateUrl:command.link,status:'ready',checkedAt:command.checkedAt}]);
 return pinProduct(owner,command.requestId,read.target,editions.published,pins,saved,'商品管理から関連商品と販売リンクを保存');
}
