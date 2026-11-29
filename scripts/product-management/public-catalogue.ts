import {z} from 'zod';
import {offerSchema,productSchema} from '../../lib/domain/product-contract';

export const officialOrigin='https://plunode.net';

const publicThemesShape=z.object({themes:z.array(z.object({
 id:z.string(),title:z.string(),revision:z.number().int().positive(),firstPublishedAt:z.iso.datetime({offset:true}).nullish(),
}))});
type PublicTheme=z.infer<typeof publicThemesShape>['themes'][number];

const productRows=z.object({products:z.array(z.object({
 product:productSchema,offer:offerSchema.nullable(),alternatives:z.array(offerSchema),
}))});
type PublishedProduct=z.infer<typeof productSchema>&{revision:null;offers:z.infer<typeof offerSchema>[]};

async function readPublic(path:string,query:URLSearchParams,fetchImpl:typeof fetch){
 const response=await fetchImpl(new URL(path+'?'+query,officialOrigin),{
  headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(12_000),
 });
 if(!response.ok)throw new Error('正式サイトの公開情報を取得できません。');
 return response.json();
}

export async function officialThemes(fetchImpl:typeof fetch=fetch){
 const query=new URLSearchParams({mode:'themes',q:'',publicationDates:'1'});
 return publicThemesShape.parse(await readPublic('/api/knowledge/public',query,fetchImpl)).themes;
}

async function themeProducts(theme:PublicTheme,fetchImpl:typeof fetch){
 const direct=new URLSearchParams({themeId:theme.id,revision:String(theme.revision),marketplace:'JP'});
 const linked=new URLSearchParams(direct);
 linked.set('associations','1');
 const responses=await Promise.all([direct,linked].map(query=>readPublic('/api/knowledge/theme-products',query,fetchImpl)));
 const products=new Map<string,PublishedProduct>();
 for(const response of responses){
  for(const {product,offer,alternatives} of productRows.parse(response).products){
   const old=products.get(product.id);
   const byMarket=new Map(old?.offers.map(item=>[item.marketplace,item]));
   for(const item of [...alternatives,...(offer?[offer]:[])]){
    if(item.productId===product.id)byMarket.set(item.marketplace,item);
   }
   products.set(product.id,{...product,revision:null,offers:[...byMarket.values()]});
  }
 }
 return [...products.values()];
}

export async function officialProductRows(themes:PublicTheme[],fetchImpl:typeof fetch=fetch){
 const groups=[];
 // Limit concurrent calls to the public Web. A failed read must never look like zero products.
 for(let index=0;index<themes.length;index+=4){
  const batch=await Promise.all(themes.slice(index,index+4).map(async theme=>{
   const products=await themeProducts(theme,fetchImpl).catch(()=>null);
   return {...theme,firstPublishedAt:theme.firstPublishedAt??null,publishedRevision:theme.revision,
    official:true,canManage:false,productsKnown:products!==null,working:[],published:products??[]};
  }));
  groups.push(...batch);
 }
 return groups;
}
