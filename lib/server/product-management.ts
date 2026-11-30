import {amazonProductHosts} from '../domain/product-marketplaces';
import {createHash,timingSafeEqual} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import {productAsin,productMarkets,type ManagedMarket,type ProductManagementBridgeCommand} from '../domain/product-management';
import {productSchema,offerSchema} from '../domain/product-contract';
import {productCatalogue} from '../domain/theme-products';
import {productPinSchema} from '../domain/product-pins';
import {knowledgePinSchema} from '../domain/knowledge-ids';
import {KnowledgeError,knowledgeDigest,resolvePublicKnowledgeTheme} from './knowledge-foundation';
import {dispatchThemeRegistration} from './member/knowledge-theme-registration';
import {authorizeProductOperator,dispatchProductAuthoring,readEditorialProduct} from './member/product-editorial';
import {memberTransaction} from './member/operations';
import {checkProductEvent,currentProductEvent,insertProductEvent,lockProductManagement,mergeThemeProductPins,productEventByRequest,
 productEventHistory,productEvents,publicProductEvents,removedThemeProductIds,snapshotProductTargets,type ProductEvent,type ProductTarget} from './member/product-publications';
import {createThemeAuthoringReader} from './knowledge-theme-authoring-reader';
import {themeEditions} from './knowledge-theme-editions';

const problem=(message:string,code='PRODUCT_MANAGEMENT_INPUT',status=400)=>new KnowledgeError(message,status,code);
const hash=(value:string)=>createHash('sha256').update(value).digest();
const productPinsSchema=productPinSchema.array();

const shortHosts=new Set(['amzn.to','link.amazon']);
const linkAmazonRedirect='amzlinks.in';
const parseAmazon=(value:string,allowLinkAmazonRedirect=false)=>{
 const url=new URL(value);
 const allowedHost=amazonProductHosts.has(url.hostname)||shortHosts.has(url.hostname)||allowLinkAmazonRedirect&&url.hostname===linkAmazonRedirect;
 if(url.protocol!=='https:'||url.username||url.password||url.port||!allowedHost)throw problem('AmazonのHTTPSアフィリエイトリンクを指定してください。');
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
 for(let n=0;shortHosts.has(current.hostname)||current.hostname===linkAmazonRedirect;n++){
  if(n>=4)throw problem('短縮リンクの転送先を確認できません。Amazonの商品リンクを貼ってください。');
  let response:Response;
  const method=current.hostname==='amzn.to'?'HEAD':'GET';
  try{response=await request(current,{method,redirect:'manual',signal:AbortSignal.timeout(4500)});}
  catch{throw problem('短縮リンクを照合できません。Amazonの商品リンクを貼ってください。','PRODUCT_LINK_UNAVAILABLE',422);}
  const next=response.headers.get('location');
  void response.body?.cancel().catch(()=>{});
  if(response.status<300||response.status>=400||!next)throw problem('短縮リンクの転送先を確認できません。Amazonの商品リンクを貼ってください。');
  current=parseAmazon(new URL(next,current).href,current.hostname==='link.amazon');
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
 return {id:row.id,revision:row.revision,workId:row.product.workId,title:row.product.displayName?.ja||row.product.title,offers:row.offers,imageId:row.product.imageId??null};
}

async function productThumbnail(pool:Pool,id:string|undefined){
 if(!id)return null;
 const asset=(await pool.query('SELECT thumbnail,alt FROM product_image_asset WHERE id=$1',[id])).rows[0];
 return asset&&Buffer.isBuffer(asset.thumbnail)?{base64:asset.thumbnail.toString('base64'),alt:asset.alt?.ja??asset.alt?.en??''}:null;
}

type StageCommand=Extract<ProductManagementBridgeCommand,{action:'apply'|'edit'}>;
type PublishCommand=Extract<ProductManagementBridgeCommand,{action:'publish'}>;
type RemoveCommand=Extract<ProductManagementBridgeCommand,{action:'remove'}>;
type ThemeVersion={revision:number;publishedRevision:number|null};
type ProductPin=z.infer<typeof productPinSchema>;
const stagedProduct=(id:string,revision:number)=>({state:'staged',product:{id,revision}});
const toPin=(value:{id:unknown;revision:unknown})=>productPinSchema.parse({id:value.id,revision:value.revision});
const eventResult=(event:ProductEvent)=>({
 state:({stage:'staged',publish:'published',remove:'removed'} as const)[event.action],product:toPin(event),
});

function productEventVersion(events:ProductEvent[],themeId:string,id:string){
 return (['stage','publish','remove'] as const).map(action=>currentProductEvent(events,themeId,id,action)?.requestId??'').join(':');
}

function productRemovalVersion(theme:ThemeVersion,events:ProductEvent[],themeId:string,product:ProductPin){
 return knowledgeDigest({themeId,revision:theme.revision,publishedRevision:theme.publishedRevision,product,
  events:productEventVersion(events,themeId,product.id)});
}

async function saveSelectedProduct(pool:Pool,owner:string,command:StageCommand,selected:StoredProduct,offers:StoredProduct['offers'],
 targets:ProductTarget[],expectedEvents:ProductEvent[],reuse=false){
 const {requestId,themeId}=command,digest=knowledgeDigest(command);
 const record=async(c:PoolClient,pin:ProductPin)=>{
  await lockProductManagement(c,themeId);
  if(checkProductEvent(await productEventByRequest(c,requestId),owner,digest))return;
  const latest=await productEvents(c,[themeId]);
  if(productEventVersion(latest,themeId,pin.id)!==productEventVersion(expectedEvents,themeId,pin.id))throw problem('別の商品変更が保存されました。商品一覧を読み直してください。','PRODUCT_STAGE_CHANGED',409);
  await insertProductEvent(c,{requestId,owner,digest,themeId,...pin,action:'stage',targets,themeRevision:null});
 };
 if(reuse){
  const pin=toPin(selected);
  await memberTransaction(pool,async c=>{await authorizeProductOperator(c,owner);await record(c,pin);});
  return stagedProduct(pin.id,pin.revision);
 }
 const result=await dispatchProductAuthoring(pool,owner,{
  action:'save-product',requestId:requestKey(requestId,'product'),expectedRevision:selected.revision,
  product:selected.product,reason:selected.reason,appliesTo:selected.appliesTo,
  offers:offers.map(({image,...offer})=>{void image;return offer;}),
 },true,record);
 const pin=toPin(z.object({id:z.string(),revision:z.number()}).parse(result));
 return stagedProduct(pin.id,pin.revision);
}

function publicationBlock(publishedRevision:number|null,targets:ProductTarget[],visible:ProductTarget[]){
 if(!publishedRevision)return 'テーマの初回公開後に商品を掲載できます。';
 if(targets.some(t=>!visible.some(v=>v.kind===t.kind&&v.id===t.id)))return '掲載先のノードが公開されると、この商品を公開できます。';
 return null;
}

async function publishProduct(pool:Pool,knowledge:Pool,owner:string,command:PublishCommand,targets:ProductTarget[],
 expectedThemeRevision:number|null,expectedEvents:ProductEvent[]){
 const {themeId,requestId,product}=command,digest=knowledgeDigest(command);
 const stage=currentProductEvent(expectedEvents,themeId,product.id,'stage');
 const reader=await knowledge.connect();
 try{
  await reader.query('BEGIN');
  const head=(await reader.query(`SELECT h.published_revision FROM knowledge75.theme_publications h
   JOIN knowledge75.objects o ON o.kind='theme' AND o.id=h.theme_id WHERE h.theme_id=$1 AND o.visibility='public' FOR SHARE OF h,o`,[themeId])).rows[0]?.published_revision;
  if(!head||head!==expectedThemeRevision)throw problem('テーマの公開版が更新されました。商品情報を読み直してください。','PRODUCT_PUBLICATION_CHANGED',409);
  const approved=await resolvePublicKnowledgeTheme(reader,themeId,head);
  const blocked=publicationBlock(head,targets,snapshotProductTargets(approved.snapshot));
  if(blocked)throw problem(blocked,'PRODUCT_TARGET_UNPUBLISHED',409);
  const result=await memberTransaction(pool,async c=>{
   await authorizeProductOperator(c,owner);
   await lockProductManagement(c,themeId);
   const old=checkProductEvent(await productEventByRequest(c,requestId),owner,digest);
   if(old)return {state:'published',product:toPin(old)};
   const latest=await productEvents(c,[themeId]);
   if(productEventVersion(latest,themeId,product.id)!==productEventVersion(expectedEvents,themeId,product.id)){
    throw problem('別の商品変更が保存または公開されました。商品情報を読み直してください。','PRODUCT_PUBLICATION_CHANGED',409);
   }
   if(!stage){
    const legacy=(await reader.query(`SELECT r.content->'productPins' AS pins FROM knowledge75.theme_operator_drafts d
     JOIN knowledge75.revisions r ON r.kind='theme' AND r.id=d.theme_id AND r.revision=d.revision
     WHERE d.theme_id=$1 FOR SHARE OF d`,[themeId])).rows[0];
    if(!productPinsSchema.parse(legacy?.pins??[]).some(pin=>pin.id===product.id&&pin.revision===product.revision)){
     throw problem('テーマの作業版の商品指定が更新されました。商品情報を読み直してください。','PRODUCT_PUBLICATION_CHANGED',409);
    }
   }
   await insertProductEvent(c,{requestId,owner,digest,themeId,...product,action:'publish',targets,themeRevision:head});
   return {state:'published',product};
  });
  await reader.query('COMMIT');
  return result;
 }catch(error){await reader.query('ROLLBACK');throw error;}
 finally{reader.release();}
}

async function removeProduct(pool:Pool,knowledge:Pool,owner:string,command:RemoveCommand){
 const {requestId,themeId,product,expectedVersion}=command,digest=knowledgeDigest(command);
 const reader=await knowledge.connect();
 try{
  await reader.query('BEGIN');
  const head=(await reader.query(`SELECT o.current_revision,h.published_revision
   FROM knowledge75.objects o JOIN knowledge75.theme_publications h ON h.theme_id=o.id
   WHERE o.kind='theme' AND o.id=$1 AND o.visibility='public' FOR SHARE OF o,h`,[themeId])).rows[0];
  const draft=head?(await reader.query('SELECT revision FROM knowledge75.theme_operator_drafts WHERE theme_id=$1 FOR SHARE',[themeId])).rows[0]:null;
  const result=await memberTransaction(pool,async c=>{
   await authorizeProductOperator(c,owner);
   await lockProductManagement(c,themeId);
   const replay=checkProductEvent(await productEventByRequest(c,requestId),owner,digest);
   if(replay)return eventResult(replay);
   const latest=await productEvents(c,[themeId]);
   const version=head&&productRemovalVersion({revision:draft?.revision??Math.max(head.published_revision??0,head.current_revision),
    publishedRevision:head.published_revision},latest,themeId,product);
   if(version!==expectedVersion)throw problem('商品が更新されました。一覧を読み直してください。','PRODUCT_REMOVAL_CHANGED',409);
   return eventResult(await insertProductEvent(c,{requestId,owner,digest,themeId,...product,action:'remove',targets:[],themeRevision:null}));
  });
  await reader.query('COMMIT');
  return result;
 }catch(error){await reader.query('ROLLBACK');throw error;}
 finally{reader.release();}
}

async function standardAssociations(pool:Pool){
 const result=await pool.query(`WITH current AS (
  SELECT DISTINCT ON(id) id,revision,content FROM product_editorial_version WHERE NOT (content ? 'themeManaged') ORDER BY id,revision DESC
 ) SELECT id,revision,content FROM current WHERE jsonb_array_length(content->'appliesTo')>0`);
 return result.rows.map(row=>parseProduct({...row.content,id:row.id,revision:row.revision}));
}

export async function productManagement(pool:Pool,knowledge:Pool,origin:string,owner:string,command:ProductManagementBridgeCommand){
 if('requestId' in command){
  if(command.action==='status'){
   const event=await productEventByRequest(pool,command.requestId);
   if(event?.owner===owner)return eventResult(event);
   return dispatchThemeRegistration(owner,{action:'theme-status',requestId:requestKey(command.requestId,'theme')});
  }
  const event=checkProductEvent(await productEventByRequest(pool,command.requestId),owner,knowledgeDigest(command));
  if(event)return eventResult(event);
 }
 if(command.action==='resolve'){
  const target=await resolveProductLink(command.market,command.link,command.asin);
  const saved=await pool.query(`WITH current AS (SELECT DISTINCT ON(id) id,revision,content FROM product_editorial_version ORDER BY id,revision DESC)
   SELECT id,revision,content FROM current WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(content->'offers') o WHERE o->>'asin'=$1 AND o->>'marketplace'=$2) ORDER BY id LIMIT 2`,[target.asin,command.market]);
  const matches=saved.rows.map(r=>parseProduct({...r.content,id:r.id,revision:r.revision}));
  return {...target,matches};
 }
 if(command.action==='list'||command.action==='detail'||command.action==='publish'||command.action==='remove'){
  const onlyTheme=command.action==='list'?null:[command.themeId];
  const {rows}=await knowledge.query(`SELECT o.id,editing.content->>'title' AS title,editing.revision,p.published_revision,
   d.revision IS NOT NULL AS ordinary,
   editing.content->'productPins' AS working_pins,released.content->'productPins' AS public_pins,
   editing.content->'entityPins' AS working_entities,editing.content->'recordPins' AS working_records,
   released.content->'entityPins' AS public_entities,released.content->'recordPins' AS public_records
   FROM knowledge75.objects o JOIN knowledge75.theme_publications p ON p.theme_id=o.id
   LEFT JOIN knowledge75.theme_operator_drafts d ON d.theme_id=o.id
   JOIN knowledge75.revisions editing ON editing.kind='theme' AND editing.id=o.id AND editing.revision=COALESCE(d.revision,GREATEST(p.published_revision,o.current_revision))
   LEFT JOIN knowledge75.revisions released ON released.kind='theme' AND released.id=o.id AND released.revision=p.published_revision
   WHERE o.kind='theme' AND o.visibility='public' AND ($1::text IS NULL OR o.id=$1) ORDER BY o.id`,[onlyTheme?.[0]??null]);
  const events=await productEvents(pool,onlyTheme);
  const all=[...rows.flatMap(row=>[...productPinsSchema.parse(row.working_pins??[]),...productPinsSchema.parse(row.public_pins??[])]),
   ...events.map(toPin)];
  const loaded=all.length?(await pool.query(`SELECT DISTINCT p.id,p.revision,p.content FROM product_editorial_version p
   JOIN jsonb_to_recordset($1::jsonb) AS pin(id text,revision int) ON p.id=pin.id AND p.revision=pin.revision`,[JSON.stringify(all)])).rows:[];
  const byPin=new Map(loaded.map(r=>[`${r.id}@${r.revision}`,parseProduct({...r.content,id:r.id,revision:r.revision})]));
  const associated=await standardAssociations(pool);
  const read=(pins:unknown,themeId:string,version:number|null,entities:unknown,records:unknown,overlays:ProductEvent[])=>{
   const removed=removedThemeProductIds(events,themeId);
   const selected=mergeThemeProductPins(productPinsSchema.parse(pins??[]).filter(pin=>!removed.has(pin.id)),overlays).map(pin=>{
    const row=byPin.get(`${pin.id}@${pin.revision}`);
    if(!row)throw problem('テーマが参照する商品版を取得できません。','PRODUCT_REFERENCE_MISSING',503);
    return summarizeProduct(row);
   });
   const shortlist=new Set([...removed,...selected.map(p=>p.id)]);
   const entityIds=new Set(knowledgePinSchema.array().parse(entities??[]).map(p=>p.id));
   const recordIds=new Set(knowledgePinSchema.array().parse(records??[]).map(p=>p.id));
   const matches=associated.filter(p=>!shortlist.has(p.id)&&p.appliesTo.some(t=>(t.kind==='entity'?entityIds:recordIds).has(t.id)));
   const legacy=pins===null&&version?(()=>{
    const ids=new Set(productCatalogue.recommendations.filter(r=>r.target.kind==='theme'&&r.target.id===themeId&&r.target.revision===version&&r.state==='public').map(r=>r.productId));
    return productCatalogue.products.filter(p=>ids.has(p.id)&&!shortlist.has(p.id)&&!matches.some(m=>m.id===p.id)).map(p=>({id:p.id,revision:null,workId:p.workId,title:p.displayName?.ja||p.title,offers:productCatalogue.offers.filter(o=>o.productId===p.id),imageId:p.imageId??null}));
   })():[];
   return [...selected,...matches.map(summarizeProduct),...legacy];
  };
  const items=rows.map(r=>{
   const targets=(entities:unknown,records:unknown)=>snapshotProductTargets({entities:knowledgePinSchema.array().parse(entities??[]),records:knowledgePinSchema.array().parse(records??[])});
   const visible=targets(r.public_entities,r.public_records);
   const live=r.published_revision?publicProductEvents(events,r.id,visible):[];
   const staged=events.filter(e=>e.themeId===r.id&&e.action==='stage');
   return {id:r.id,title:r.title,revision:r.revision,publishedRevision:r.published_revision,ordinary:r.ordinary,visible,
    workingTargets:targets(r.working_entities,r.working_records),
    working:read(r.working_pins,r.id,r.revision,r.working_entities,r.working_records,[...live,...staged]),
    published:read(r.public_pins,r.id,r.published_revision,r.public_entities,r.public_records,live)};
  });
  if(command.action==='list')return {markets:productMarkets,items:items.map(({id,title,revision,publishedRevision,working,published})=>({id,title,revision,publishedRevision,working,published}))};
  const item=items[0];
  const working=item?.working.find(p=>p.id===command.product.id);
  const published=item?.published.find(p=>p.id===command.product.id);
  const matching=[working,published].find(p=>p?.revision===command.product.revision);
  if(!matching)throw problem('このテーマの登録商品を読み直してください。','PRODUCT_NOT_IN_THEME',404);
  const removalVersion=matching.revision!==null&&matching===(working??published)
   ?productRemovalVersion(item,events,item.id,toPin(matching)):null;
  if(command.action==='remove'){
   if(!removalVersion||removalVersion!==command.expectedVersion)throw problem('商品が更新されました。一覧を読み直してください。','PRODUCT_REMOVAL_CHANGED',409);
   return removeProduct(pool,knowledge,owner,command);
  }
  const row=matching.revision===null?null:byPin.get(matching.id+'@'+matching.revision)??associated.find(p=>p.id===matching.id&&p.revision===matching.revision);
  const product=row?.product??productCatalogue.products.find(p=>p.id===matching.id);
  if(!product)throw problem('登録商品を取得できません。','PRODUCT_REFERENCE_MISSING',503);
  const stage=currentProductEvent(events,item.id,matching.id,'stage');
  const targetRefs=stage?.targets??row?.appliesTo.filter(t=>item.workingTargets.some(n=>n.id===t.id&&n.kind===t.kind))??[];
  const pending=matching.revision!==null&&working?.revision===matching.revision&&published?.revision!==matching.revision;
  const publishBlock=pending?publicationBlock(item.publishedRevision,targetRefs,item.visible):null;
  const publishable=pending&&!publishBlock&&Boolean(stage||item.ordinary);
  if(command.action==='publish'){
   if((published?.revision??null)!==command.expectedPublishedRevision)throw problem('公開中の商品が変わりました。商品情報を読み直してください。','PRODUCT_PUBLICATION_CHANGED',409);
   if(!publishable)throw problem(publishBlock??'公開待ちの変更を商品管理で保存し、商品情報を読み直してください。','PRODUCT_NOT_READY',409);
   return publishProduct(pool,knowledge,owner,command,targetRefs,item.publishedRevision,events);
  }
  return {product,revision:matching.revision,themeTitle:item.title,reason:row?.reason.ja??null,
   edition:matching.revision===published?.revision?'published':'working',
   workingOffers:working?.offers??[],publishedOffers:published?.offers??[],
   editable:matching.revision!==null&&working?.revision===matching.revision,pending,publishable,publishBlock,publishedRevision:published?.revision??null,removalVersion,
   history:(await productEventHistory(pool,item.id,matching.id)).map(e=>({action:e.action,revision:e.revision,createdAt:e.createdAt})),
   thumbnail:await productThumbnail(pool,product.imageId)};
 }

 const editions=await themeEditions(knowledge,command.themeId);
 const workingRevision=editions.draft?.revision??Math.max(editions.workingRevision,editions.published.revision??0);
 const reader=createThemeAuthoringReader(knowledge,origin);
 const read=await reader.read(command.themeId,workingRevision,editions.draft?'editorial':'working');
 const approved=editions.published.revision?await reader.read(command.themeId,editions.published.revision,'published'):null;
 const nodes=[...read.snapshot.entities.map(e=>({kind:'entity' as const,id:e.id,label:e.content.name})),...read.snapshot.records.map(r=>({kind:'record' as const,id:r.id,label:r.content.assertion}))];
 const matchesNode=(target:{kind:'entity'|'record';id:string})=>nodes.some(node=>node.kind===target.kind&&node.id===target.id);
 const events=await productEvents(pool,[command.themeId]);
 const publicEvents=approved?publicProductEvents(events,command.themeId,snapshotProductTargets(approved.snapshot)):[];
 const removed=removedThemeProductIds(events,command.themeId);
 const pins=mergeThemeProductPins((read.theme.content.productPins??[]).filter(pin=>!removed.has(pin.id)),
  [...publicEvents,...events.filter(e=>e.action==='stage')]);
 const stageFor=(id:string)=>currentProductEvent(events,command.themeId,id,'stage');
 const targetsFor=(product:StoredProduct)=>stageFor(product.id)?.targets??product.appliesTo.filter(matchesNode);
 if(command.action==='context')return {id:read.theme.id,title:read.theme.content.title,revision:read.theme.revision,nodes,
  products:[...await Promise.all(pins.map(async p=>parseProduct(await readEditorialProduct(pool,p.id,p.revision)))),
   ...(await standardAssociations(pool)).filter(p=>!removed.has(p.id)&&!pins.some(pin=>pin.id===p.id)&&p.appliesTo.some(matchesNode))]};
 if(command.action==='edit'){
  const selected=parseProduct(await readEditorialProduct(pool,command.product.id,command.product.revision));
  const currentPin=pins.find(p=>p.id===selected.id);
  if(currentPin?.revision!==selected.revision&&(currentPin||removed.has(selected.id)||selected.themeManaged||!selected.appliesTo.some(matchesNode))){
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
  return saveSelectedProduct(pool,owner,command,selected,offers,targetsFor(selected),events);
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
 if(existing&&(pin||!confirmedReuse)&&(command.image||command.imageId))throw problem('登録済み商品の画像は、商品詳細から変更してください。');
 if(command.image&&command.imageId)throw problem('画像ファイルまたは登録済み画像IDを指定してください。');
 if(!prepared&&(!offer||offer.affiliateUrl!==command.link)&&!existing?.offers.length)throw problem('既存商品の版を特定できません。','PRODUCT_EDITION_UNVERIFIED',422);

 const previousImageId=selected.product.imageId;
 if(command.imageId)selected.product.imageId=command.imageId;
 if(command.image){
  const image=await dispatchProductAuthoring(pool,owner,{action:'upload-product-image',requestId:requestKey(command.requestId,'image'),role:'product-photo',...command.image,alt:selected.product.displayName??{ja:selected.product.title,en:selected.product.title}});
  selected.product.imageId=z.object({imageId:z.string()}).parse(image).imageId;
 }
 const offers=confirmedReuse?selected.offers:
  [...selected.offers.filter(o=>o.marketplace!==command.market),{productId:selected.id,marketplace:command.market,asin,affiliateUrl:command.link,status:'ready' as const,checkedAt:command.checkedAt}];
 const keepEdition=confirmedReuse&&selected.product.imageId===previousImageId;
 return saveSelectedProduct(pool,owner,command,selected,offers,targetsFor(selected),events,keepEdition);
}
