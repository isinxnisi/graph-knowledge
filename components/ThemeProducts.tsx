"use client";
import Image from "next/image";
import {useEffect,useState} from "react";
import type {contextualProducts} from "../lib/domain/theme-products";
import {productMarketCodes,productMarkets,productMarketLabelsEn} from "../lib/domain/product-marketplaces";
import {useUiLocale} from "../lib/client/ui-locale";
import Icon from "./Icon";
import {usePurchaseRegion} from "./PurchaseRegion";
import ReadingDetailSection,{ReadingList} from "./ReadingDetailSection";
import css from "./ThemeProducts.module.css";
export type ProductCardItem=ReturnType<typeof contextualProducts>[number];
type ThemeRef={id:string;revision:number};
type Selection={kind:"record"|"entity";id:string};
export function useThemeItems(theme?:ThemeRef,selection?:Selection|null,associations=false){
 const preference=usePurchaseRegion();
 const {market,ready,onMarket,geolocated}=preference;
 const [state,setState]=useState<{contextKey:string;market:string;items:ProductCardItem[];error:boolean}>({contextKey:"",market:"",items:[],error:false});
 const contextKey=theme?JSON.stringify({themeId:theme.id,revision:String(theme.revision),...(associations?{associations:"1"}:{}),...(selection?{kind:selection.kind,id:selection.id}:{})}):selection?.kind==="entity"?JSON.stringify({kind:"entity",id:selection.id}):"";
 useEffect(()=>{
  if(!contextKey||!ready)return;
  const controller=new AbortController();
  const params=new URLSearchParams({...JSON.parse(contextKey),marketplace:market,alternatives:"1"});
  const path=/^\/operations\/themes\//.test(location.pathname)?"/api/site-operations/theme-products?":"/api/knowledge/theme-products?";
  void fetch(path+params,{signal:controller.signal}).then(async response=>{
   if(!response.ok)throw Error();
   const {products}=await response.json();
   if(!controller.signal.aborted)setState({contextKey,market,items:products,error:false});
  }).catch(()=>{
   if(!controller.signal.aborted)setState({contextKey,market,items:[],error:true});
  });
  return()=>controller.abort();
 },[contextKey,market,ready]);
 const sameContext=state.contextKey===contextKey;
 const loaded=sameContext&&state.market===market;
 return {market,onMarket,geolocated,items:loaded?state.items:[],error:loaded&&state.error,loading:sameContext&&!loaded&&state.items.length>0};
}
export default function ThemeProducts({theme,selection=null}:{theme:ThemeRef;selection?:Selection|null}){
 const {locale}=useUiLocale();return <ThemeItemsResult result={useThemeItems(theme,selection)} en={locale==="en"}/>;
}
export function EntityProducts({entityId}:{entityId:string}){
 const {locale}=useUiLocale();
 return <ThemeItemsResult result={useThemeItems(undefined,{kind:"entity",id:entityId})} en={locale==="en"}/>;
}
export function ThemeItemsResult({result,en}:{result:ReturnType<typeof useThemeItems>;en:boolean}){
 if(result.error)return <p className={css.notice}>{en?"Related items are temporarily unavailable.":"関連アイテムを一時的に読み込めません。"}</p>;
 return result.items.length||result.loading?<RelatedProducts {...result} en={en}/>:null;
}
export function ThemeProductLinks({theme,targets,onOpen}:{theme:ThemeRef;targets:{kind:"entity"|"record";id:string;label:string}[];onOpen:(kind:"entity"|"record",id:string)=>void}){
 const {locale}=useUiLocale(),en=locale==="en",result=useThemeItems(theme,null,true);
 const rows=result.items.flatMap(item=>{
  const target=targets.find(t=>t.kind===item.target.kind&&t.id===item.target.id);
  return target?[{item,target}]:[];
 });
 if(!rows.length&&!result.loading&&!result.error)return null;
 const visible=rows.filter(({item})=>availableInMarket(item,result.market));
 return <ReadingDetailSection className={css.linkedSection} title={en?"Related items":"関連アイテム"} icon="shopping" ariaLabel={en?"Related items in this theme":"テーマに登場する関連アイテム"} action={<StoreRegionSelect {...result} en={en}/>}>
  {result.error?<p className={css.notice}>{en?"Related items are temporarily unavailable.":"関連アイテムを一時的に読み込めません。"}</p>:
   result.loading||!visible.length?<ProductListStatus en={en} loading={result.loading}/>:
   <ul className={css.linkedItems}>{visible.map(({item,target})=><li key={item.product.id+":"+target.kind+":"+target.id}><LinkedProduct item={item} label={target.label} en={en} onOpen={()=>onOpen(target.kind,target.id)}/></li>)}</ul>}
 </ReadingDetailSection>;
}
function LinkedProduct({item,label,en,onOpen}:{item:ProductCardItem;label:string;en:boolean;onOpen:()=>void}){
 const image=item.product.image??item.offer?.image,title=item.product.displayName?.[en?"en":"ja"]||item.product.title;
 return <button className={css.linkedCard} onClick={onOpen}><figure><ProductImage key={image?.url??"missing"} image={image} title="" en={en}/>{item.product.image?.role==="illustration"&&<figcaption>{en?"Illustrative image":"紹介用イメージ"}</figcaption>}{item.product.image?.credit&&<figcaption>{item.product.image.credit}</figcaption>}</figure><span><strong>{title}</strong><small>{label}</small></span><Icon name="arrow"/></button>;
}
function editionLanguage(value: string) {
 const primary=value.trim().toLowerCase().split(/[-_]/,1)[0];
 if(primary==="jpn")return "ja";
 if(primary==="eng")return "en";
 return !primary||["und","mul","zxx"].includes(primary)?null:primary;
}
function availableInMarket({offer}:ProductCardItem,market:string){
 return offer?.status==="ready"&&offer.marketplace===market;
}
function StoreRegionSelect({market,onMarket,en}:{market:string;onMarket:(value:string)=>void;en:boolean}){
 const label=en?"Store region":"購入地域";
 return <label className={css.storeRegion}>{label}<span className={css.regionControl}>
  <select aria-label={label} value={market} onChange={e=>onMarket(e.target.value)}>{productMarketCodes.map(code=><option key={code} value={code}>{en?productMarketLabelsEn[code]:productMarkets[code].label}</option>)}</select>
  <Icon name="chevron"/>
 </span></label>;
}
function ProductListStatus({en,loading}:{en:boolean;loading:boolean}){
 const message=loading?(en?"Loading…":"読み込み中…"):(en?"No purchase links are available for this region.":"この地域の購入リンクはありません。");
 return <p className={css.notice} role="status">{message}</p>;
}
export function RelatedProducts({items,market,onMarket,en,loading=false,showUnavailable=false,geolocated=false}:{items:ProductCardItem[];market:string;onMarket:(value:string)=>void;en:boolean;loading?:boolean;showUnavailable?:boolean;geolocated?:boolean}){
 const visible=showUnavailable?items:items.filter(item=>availableInMarket(item,market));
 return <ReadingDetailSection className={css.section} title={en?"Related items":"関連アイテム"} icon="shopping" action={<div className={css.region}><span className={css.affiliation}>{en?"Amazon affiliate":"Amazonアフィリエイト"}</span><StoreRegionSelect market={market} onMarket={onMarket} en={en}/></div>}>
 {loading||!visible.length?<ProductListStatus en={en} loading={loading}/>:
  <ReadingList key={market} noun={en?"items":"アイテム"} items={visible.map(item=><ProductCard key={item.product.id} item={item} en={en}/>)}/>}
 {visible.some(i=>i.offer?.status==="ready"||i.alternatives.length>0)&&<p className={css.disclosure}>{en?"As an Amazon Associate, Plunode earns from qualifying purchases.":"Amazonのアソシエイトとして、Plunodeは適格販売により収入を得ています。"}</p>}
 {geolocated&&<p className={css.regionCredit}><a href="https://db-ip.com" target="_blank" rel="noopener noreferrer">IP Geolocation by DB-IP</a></p>}
 </ReadingDetailSection>;
}
export function ProductCard({item,en}:{item:ProductCardItem;en:boolean}){
 const {product}=item,own=product.image,offer=item.offer?.status==="ready"?item.offer:null,providerImage=offer?.image;
 const title=product.displayName?.[en?"en":"ja"]||product.title,language=editionLanguage(product.language);
 const category=product.category??(product.id.startsWith("calendar:")?"calendar":"book");
 const labels={book:en?"Book":"書籍",calendar:en?"Calendar":"カレンダー",video:en?"Video":"映像",music:en?"Music":"音楽",other:en?"Item":"アイテム"};
 return <article className={css.card} aria-label={title}><div className={css.main}>
 <figure className={css.figure}><ProductImage key={own?.url??providerImage?.url??"missing"} image={own??providerImage} title={own?.alt[en?"en":"ja"]??title} en={en}/>{(own?.role==="illustration"||own?.credit)&&<figcaption>{own.role==="illustration"&&(en?"Illustrative image":"紹介用イメージ")}{own.credit&&<span>{own.creditUrl?<a href={own.creditUrl} target="_blank" rel="noopener noreferrer">{own.credit}</a>:own.credit}</span>}</figcaption>}</figure>
 <div className={css.copy}><div className={css.identity}><h4>{title}</h4><div className={css.badges}><span>{labels[category]}</span>{product.year&&<span>{en?`${product.year} edition`:`${product.year}年版`}</span>}{language&&<span>{language==="en"?(en?"English":"英語版"):language==="ja"?(en?"Japanese":"日本語版"):language.toUpperCase()}</span>}</div>{product.title!==title&&<details className={css.fullTitle}><summary>{en?"Full product name":"正式な商品名"}<Icon name="chevron"/></summary><p>{product.title}</p></details>}</div><div className={css.description}><p className={css.reason}>{item.reason[en?"en":"ja"]}</p></div></div></div>
 <div className={css.purchase}>{offer?<a className={css.buy} href={offer.affiliateUrl} target="_blank" rel="sponsored noopener noreferrer">{en?"Buy on Amazon":"Amazonで購入する"}<Icon name="external"/></a>:<><p className={css.availability}>{en?"A purchase link for this region is not yet available.":"この地域の購入先はまだ確認できていません。"}</p>{item.alternatives.length>0?<details className={css.alternatives}><summary>{en?"View another store region":"他の地域の購入先を見る"}</summary>{item.alternatives.map(o=><a key={o.marketplace} className={css.buy} href={o.affiliateUrl} target="_blank" rel="sponsored noopener noreferrer">Amazon {en?productMarketLabelsEn[o.marketplace]:productMarkets[o.marketplace].label}<Icon name="external"/></a>)}</details>:<a className={css.infoLink} href={product.metadataSource} target="_blank" rel="noopener noreferrer">{en?"Product details":"商品の詳しい情報"}<Icon name="external"/></a>}</> }</div>
 </article>;
}
function ProductImage({image,title,en}:{image?:{url:string;width:number;height:number};title:string;en:boolean}){
 const [failed,setFailed]=useState(false);
 return <div className={css.imageFrame}>{image&&!failed?<Image unoptimized src={image.url+(image.url.startsWith('/api/knowledge/product-images/')?'?size=small':'')} width={image.width} height={image.height} alt={title} onError={()=>setFailed(true)}/>:<span className={css.noImage}><Icon name="image"/><span>{en?failed?"Image unavailable":"No image":failed?"画像を表示できません":"画像は準備中"}</span></span>}</div>;
}
