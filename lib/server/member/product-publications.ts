import type {Pool,PoolClient} from 'pg';
import {z} from 'zod';
import {productPinSchema} from '../../domain/product-pins';
import {KnowledgeError,resolvePublicKnowledgeTheme} from '../knowledge-foundation';

export const productTargetSchema=z.strictObject({kind:z.enum(['entity','record']),id:z.string()});
export type ProductTarget=z.infer<typeof productTargetSchema>;
type ProductPin=z.infer<typeof productPinSchema>;
const eventSchema=z.strictObject({
 requestId:z.string(),owner:z.string().nullable(),digest:z.string(),themeId:z.string(),id:z.string(),revision:z.number().int().positive(),
 action:z.enum(['stage','publish','remove']),targets:productTargetSchema.array(),themeRevision:z.number().int().positive().nullable(),createdAt:z.date(),
});
export type ProductEvent=z.infer<typeof eventSchema>;
type Database=Pool|PoolClient;
const fields='request_id AS "requestId",owner_id AS owner,digest,theme_id AS "themeId",product_id AS id,revision,action,targets,theme_revision AS "themeRevision",created_at AS "createdAt"';
const missingTable=(error:unknown)=>typeof error==='object'&&error!==null&&'code' in error&&error.code==='42P01';

export async function productEvents(db:Database,themeIds:string[]|null,action?:ProductEvent['action']){
 if(themeIds?.length===0)return [];
 try{
  const {rows}=await db.query(`WITH latest AS (
   SELECT DISTINCT ON(theme_id,product_id,action) * FROM theme_product_event
   WHERE ($1::text[] IS NULL OR theme_id=ANY($1)) AND ($2::text IS NULL OR action IN ($2,'remove'))
   ORDER BY theme_id,product_id,action,sequence DESC
  ) SELECT ${fields} FROM latest e WHERE ($2::text IS NULL OR e.action=$2)
   AND (e.action='remove' OR NOT EXISTS (
    SELECT 1 FROM latest r WHERE r.action='remove' AND r.theme_id=e.theme_id AND r.product_id=e.product_id AND r.sequence>e.sequence
   )) ORDER BY e.theme_id,e.product_id,e.action`,[themeIds,action??null]);
  return eventSchema.array().parse(rows);
 }catch(error){if(missingTable(error))return [];throw error;}
}

export async function productEventByRequest(db:Database,requestId:string){
 try{
  const {rows}=await db.query(`SELECT ${fields} FROM theme_product_event WHERE request_id=$1`,[requestId]);
  return rows[0]?eventSchema.parse(rows[0]):null;
 }catch(error){if(missingTable(error))return null;throw error;}
}

export function checkProductEvent(event:ProductEvent|null,owner:string,digest:string){
 if(event&&(event.owner!==owner||event.digest!==digest))throw new KnowledgeError('同じ受付IDで異なる商品変更が送られました。',409,'REQUEST_CHANGED');
 return event;
}

export async function lockProductManagement(c:PoolClient,themeId:string){
 await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",['theme-product-management:'+themeId]);
}

export async function insertProductEvent(c:PoolClient,event:Omit<ProductEvent,'createdAt'>){
 const {rows}=await c.query(`INSERT INTO theme_product_event(request_id,owner_id,digest,theme_id,product_id,revision,action,targets,theme_revision)
  VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9) RETURNING ${fields}`,
  [event.requestId,event.owner,event.digest,event.themeId,event.id,event.revision,event.action,JSON.stringify(event.targets),event.themeRevision]);
 return eventSchema.parse(rows[0]);
}

export async function productEventHistory(db:Database,themeId:string,productId:string){
 try{
  const {rows}=await db.query(`SELECT ${fields} FROM theme_product_event WHERE theme_id=$1 AND product_id=$2 ORDER BY sequence DESC LIMIT 12`,[themeId,productId]);
  return eventSchema.array().parse(rows);
 }catch(error){if(missingTable(error))return [];throw error;}
}

export function currentProductEvent(events:ProductEvent[],themeId:string,id:string,action:ProductEvent['action']){
 return events.find(row=>row.themeId===themeId&&row.id===id&&row.action===action);
}

export function removedThemeProductIds(events:ProductEvent[],themeId:string){
 return new Set(events.filter(event=>event.action==='remove'&&event.themeId===themeId).map(event=>event.id));
}

export function publicProductEvents(events:ProductEvent[],themeId:string,targets:ProductTarget[]){
 const visible=new Set(targets.map(t=>t.kind+':'+t.id));
 return events.filter(row=>row.action==='publish'&&row.themeId===themeId&&row.targets.every(t=>visible.has(t.kind+':'+t.id)));
}

export function mergeThemeProductPins(base:ProductPin[],events:ProductEvent[]){
 const pins=new Map(base.map(pin=>[pin.id,pin]));
 for(const event of events)pins.set(event.id,{id:event.id,revision:event.revision});
 return [...pins.values()];
}

export async function publicThemeProductTargets(knowledge:Pool,themeId:string,readRevision?:number){
 const client=await knowledge.connect();
 try{
  const head=(await client.query('SELECT published_revision FROM knowledge75.theme_publications WHERE theme_id=$1',[themeId])).rows[0]?.published_revision;
  if(!head||readRevision!==undefined&&head!==readRevision)return null;
  const {snapshot}=await resolvePublicKnowledgeTheme(client,themeId,head);
  return {revision:head as number,targets:snapshotProductTargets(snapshot)};
 }catch(error){if(error instanceof KnowledgeError&&[403,404].includes(error.status))return null;throw error;}
 finally{client.release();}
}

export function snapshotProductTargets(snapshot:{entities:{id:string}[];records:{id:string}[]}):ProductTarget[]{
 return [...snapshot.entities.map(e=>({kind:'entity' as const,id:e.id})),...snapshot.records.map(r=>({kind:'record' as const,id:r.id}))];
}

export async function managedProductImageThemes(db:Database,assetId:string){
 try{
  const {rows}=await db.query(`WITH latest AS (SELECT DISTINCT ON(theme_id,product_id) ${fields}
   FROM theme_product_event WHERE action IN ('publish','remove') ORDER BY theme_id,product_id,sequence DESC)
   SELECT latest.* FROM latest JOIN product_editorial_version p ON p.id=latest.id AND p.revision=latest.revision
   WHERE latest.action='publish' AND p.image_id=$1`,[assetId]);
  return eventSchema.array().parse(rows);
 }catch(error){if(missingTable(error))return [];throw error;}
}
