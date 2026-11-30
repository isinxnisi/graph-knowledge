import {parse,type DefaultTreeAdapterMap} from 'parse5';
import {productMarkets,type ManagedMarket} from '../../lib/domain/product-management';

type AmazonListing = {title:string};
type PageProblem = 'not-html'|'too-large'|'not-a-product'|'asin-mismatch'|'unreadable';
export type AmazonLookup =
 | {status:number;listing?:undefined;problem?:PageProblem}
 | {status:number;listing:AmazonListing;problem?:undefined}
 | {error:'timeout'|'connection';listing?:undefined};

const locales:Record<ManagedMarket,string>={JP:'ja-JP,ja',US:'en-US,en',UK:'en-GB,en',AU:'en-AU,en'};
const maxPageBytes=4*1024*1024;
const normalizeTitle=(text:string)=>text.replace(/\s+/gu,' ').trim();
type Node=DefaultTreeAdapterMap['node'];

function titleText(element:DefaultTreeAdapterMap['element']){
 const nodes:Node[]=[element];
 let title='';
 for(let node=nodes.pop();node;node=nodes.pop()){
  if('value' in node)title+=node.value;
  if('childNodes' in node)for(let i=node.childNodes.length-1;i>=0;i--)nodes.push(node.childNodes[i]);
 }
 return normalizeTitle(title);
}

function extractListing(html:string,url:URL,asin:string):{listing:AmazonListing}|{problem:PageProblem}{
 const nodes:Node[]=[parse(html,{scriptingEnabled:false})];
 const foundAsins=new Set<string>();
 let visibleTitle='',documentTitle='',otherMarket=false;
 for(let node=nodes.pop();node;node=nodes.pop()){
  if('childNodes' in node)for(const child of node.childNodes)nodes.push(child);
  if(!('attrs' in node))continue;
  const attr=(name:string)=>node.attrs.find(item=>item.name===name)?.value;
  if(node.tagName==='title'&&node.parentNode&&'tagName' in node.parentNode&&node.parentNode.tagName==='head')documentTitle=titleText(node);
  if(attr('id')==='productTitle')visibleTitle=titleText(node);
  if(node.tagName==='input'&&attr('id')==='ASIN'){
   const value=attr('value')?.trim();
   if(value)foundAsins.add(value.toUpperCase());
  }
  if(node.tagName==='link'&&attr('rel')?.toLowerCase()==='canonical'){
   const href=attr('href');
   const canonical=href?URL.parse(href,url):null;
   const canonicalAsin=canonical?.pathname.match(/\/(?:dp|gp\/product)\/([a-z0-9]{10})(?:\/|$)/iu)?.[1];
   if(canonicalAsin&&canonical){
    foundAsins.add(canonicalAsin.toUpperCase());
    if(canonical.origin!==url.origin)otherMarket=true;
   }
  }
 }
 if(otherMarket||[...foundAsins].some(value=>value!==asin))return {problem:'asin-mismatch'};
 if(!visibleTitle||!foundAsins.has(asin))return {problem:'not-a-product'};
 const suffix=documentTitle.toLowerCase().indexOf(': '+url.hostname.replace(/^www\./u,'')+':');
 const fullTitle=suffix>0?documentTitle.slice(0,suffix).trim():documentTitle;
 const title=fullTitle.length<=240&&fullTitle.toLowerCase().startsWith(visibleTitle.toLowerCase())?fullTitle:visibleTitle;
 return title.length<=240?{listing:{title}}:{problem:'not-a-product'};
}

export async function readAmazonListing(market:ManagedMarket,asin:string,request=fetch):Promise<AmazonLookup>{
 const url=new URL('https://'+productMarkets[market].host+'/dp/'+asin);
 const signal=AbortSignal.timeout(8000);
 let response:Response;
 try{
  response=await request(url,{signal,redirect:'manual',headers:{Accept:'text/html','Accept-Language':locales[market]}});
 }catch{
  return {error:signal.aborted?'timeout':'connection'};
 }
 const {status}=response;
 if(!response.ok||!response.headers.get('content-type')?.match(/^text\/html\b/iu)||!response.body){
  void response.body?.cancel().catch(()=>{});
  return response.ok?{status,problem:'not-html'}:{status};
 }
 const reader=response.body.getReader();
 const decoder=new TextDecoder();
 const fragments:string[]=[];
 let count=0;
 try{
  for(let result=await reader.read();!result.done;result=await reader.read()){
   count+=result.value.byteLength;
   if(count>maxPageBytes){
    void reader.cancel().catch(()=>{});
    return {status,problem:'too-large'};
   }
   fragments.push(decoder.decode(result.value,{stream:true}));
  }
  fragments.push(decoder.decode());
  return {status,...extractListing(fragments.join(''),url,asin)};
 }catch{
  return {status,problem:'unreadable'};
 }finally{
  reader.releaseLock();
 }
}
