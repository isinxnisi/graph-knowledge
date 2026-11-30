import {knowledgeReadGuard} from "./knowledge-read-runtime";
import {knowledgePublicationPreview} from "./knowledge-publication-preview";
import {creatorsOffers,mergeProductOffers} from "./theme-product-provider";
import {contextualProducts,linkedThemeProducts,entityProducts,productCatalogue} from "../domain/theme-products";
import {editorialCatalogue,associatedEditorialCatalogue} from "./member/product-editorial";
import {memberRuntime} from "./member/runtime";
import {operatorThemePool} from "./theme-operator-preview";
import {productEvents,publicProductEvents,publicThemeProductTargets,removedThemeProductIds,type ProductEvent} from "./member/product-publications";

import {isProductMarket,productMarketCodes,type ProductMarket} from "../domain/product-marketplaces";
const headers={"Cache-Control":"no-store"};
export async function themeProductsResponse(request:Request,preview?:{resolve:(id:string,revision:number)=>Promise<import("../domain/knowledge-theme-reader").KnowledgeThemeRead>}){try{
 knowledgeReadGuard(request);
 const q=new URL(request.url).searchParams,id=q.get("themeId"),revision=Number(q.get("revision")),market=q.get("marketplace")??"JP";
 if(!isProductMarket(market))return Response.json({error:"Invalid context"},{status:400,headers});
 const service=await knowledgePublicationPreview();
 if(!id&&q.get("kind")==="entity"&&q.get("id")){
  const context=await service.entityProductContext(q.get("id")!);
  const pool=memberRuntime().pool;
  // The legacy catalogue is visible only through its still-readable theme edition.
  const fallbackIds=new Set(productCatalogue.recommendations.filter(r=>r.target.kind==="theme"&&context.themes.some(t=>!t.editorial&&t.id===r.target.id&&t.revision===r.target.revision)).map(r=>r.productId));
  const targets=context.entityIds.map(id=>({kind:"entity" as const,id}));
  const base=await associatedEditorialCatalogue(pool,targets,{...productCatalogue,recommendations:productCatalogue.recommendations.filter(r=>fallbackIds.has(r.productId))},context.productPins);
  const eligible=await productEvents(pool,context.themes.map(theme=>theme.id),"publish");
  const matching=new Map<string,ProductEvent>();
  for(const theme of context.themes){
   for(const event of publicProductEvents(eligible,theme.id,theme.targets??[])){
    if(!event.targets.some(target=>target.kind==="entity"&&context.entityIds.includes(target.id)))continue;
    if((matching.get(event.id)?.revision??0)<event.revision)matching.set(event.id,event);
   }
  }
  const catalog=await editorialCatalogue(pool,[...matching.values()],null,base);
  const rows=()=>entityProducts(context.entityIds,market,Date.now(),catalog);
  catalog.offers=mergeProductOffers(catalog.offers,await productOffers(rows().map(i=>i.product.id),market,q.get("alternatives")==="1"));
  return Response.json({products:rows()},{headers});
 }
 if(!id||!Number.isSafeInteger(revision)||revision<1)return Response.json({error:"Invalid context"},{status:400,headers});
 const v=preview?await preview.resolve(id,revision):await service.theme({themeId:id,revision}),kind=q.get("kind"),selected=q.get("id");
 if(selected&&(!["record","entity"].includes(kind??"")||!(kind==="record"?v.snapshot.records:v.snapshot.entities).some(r=>r.id===selected)))return new Response(null,{status:404,headers});
 const selection=selected?{kind:kind as "record"|"entity",id:selected}:null;
 const associations=q.get("associations")==="1"&&!selection;
 const needsMember=Boolean(selection||associations||v.theme.content.productPins!==undefined);
 const pool=needsMember||process.env.MEMBER_STORAGE_ENABLED==="1"?memberRuntime().pool:null;
 // Theme overview is curated by productPins. Element cards use their associations,
 // including registered products that this theme has never pinned for promotion.
 const targets=selection?[selection]:[...v.snapshot.entities.map(e=>({kind:"entity" as const,id:e.id})),...v.snapshot.records.map(r=>({kind:"record" as const,id:r.id}))];
 const base=!pool?productCatalogue:selection||associations
  ?await associatedEditorialCatalogue(pool,targets,productCatalogue,v.theme.content.productPins)
  :v.theme.content.productPins!==undefined
   ?await editorialCatalogue(pool,v.theme.content.productPins,v.theme,{products:[],offers:[],recommendations:[]})
   :productCatalogue;
 const events=preview||!pool?[]:await productEvents(pool,[id]);
 const head=events.length?await publicThemeProductTargets(await operatorThemePool(),id,revision):null;
 const live=head?publicProductEvents(events,id,head.targets):[];
 const removed=head?removedThemeProductIds(events,id):new Set<string>();
 const visibleBase=removed.size?{...base,recommendations:base.recommendations.filter(r=>!removed.has(r.productId))}:base;
 const catalog=pool&&live.length?await editorialCatalogue(pool,live,selection||associations?null:v.theme,visibleBase):visibleBase;
 // Product associations pin actual entity/record revisions from this theme snapshot.
 for(const rec of catalog.recommendations){if(rec.id.startsWith('product:')&&rec.target.kind!=='theme'){const pin=(rec.target.kind==='record'?v.snapshot.records:v.snapshot.entities).find(p=>p.id===rec.target.id);if(pin)rec.target.revision=pin.revision;}}
 const rows=(catalogue:typeof catalog)=>associations?linkedThemeProducts(v.theme,v.snapshot,market,Date.now(),catalogue):contextualProducts(v.theme,v.snapshot,selection,market,Date.now(),catalogue);
 const initial=rows(catalog);
 const offers=await productOffers([...new Set(initial.map(i=>i.product.id))],market,q.get("alternatives")==="1");
 return Response.json({products:rows({...catalog,offers:mergeProductOffers(catalog.offers,offers)})},{headers});
 }catch(e){return Response.json({error:"Products unavailable"},{status:e&&typeof e==="object"&&"status" in e&&[403,404].includes(Number(e.status))?404:e instanceof Error&&e.name==="ZodError"?400:503,headers});}}

async function productOffers(ids:string[],market:ProductMarket,alternatives:boolean){
 if(!ids.length)return [];
 const markets=alternatives?productMarketCodes:[market];
 return (await Promise.all(markets.map(m=>creatorsOffers(ids,m)))).flatMap(p=>p.offers);
}
