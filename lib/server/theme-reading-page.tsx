import "server-only";
import {cache} from "react";
import {headers} from "next/headers";
import {notFound} from "next/navigation";
import type {Metadata} from "next";
import {knowledgeReadGuard} from "./knowledge-read-runtime";
import {knowledgePublicationPreview} from "./knowledge-publication-preview";
import {ExplorationPage} from "./exploration-page";
import {explorationMetadata} from "./publication";
import {knowledgeDisplayText} from "../domain/knowledge-display";
import {themeReadingPresentation} from "./theme-reading-presentation";
import {withPublishedThemeMedia} from "./published-theme-media";
import {knowledgeIdSchema} from "../domain/knowledge-ids";
import {PUBLIC_ORIGIN,publicSiteEnabled} from "../domain/publication";
import {themePath,themeCampaignCode,type ThemeAnalyticsEntry,type ThemeSearchParams} from "../domain/theme-share";
import {themeOgpPath} from "./theme-ogp-content";
import {themeOgpSetting} from "./theme-ogp-settings";
import {themeShareTarget} from "./theme-share";
import {memberRuntime} from "./member/runtime";
export {hasThemeLocale} from "../domain/theme-locale";
import {hasThemeLocale} from "../domain/theme-locale";
export {themePath} from "../domain/theme-share";
/** All public entry points share the publication service's current authorization. No durable body cache. */
export const publicThemeRead=cache(async(id:string,locale:string,revision?:number)=>{
 const parsed=knowledgeIdSchema.safeParse(decodeURIComponent(id));if(!parsed.success)notFound();id=parsed.data;
 const h=await headers();knowledgeReadGuard(new Request("http://localhost/",{headers:{host:h.get("host")??""}}));
 const service=await knowledgePublicationPreview();return service.theme({themeId:id,language:locale,...(revision?{revision}:{})},{localeEdition:true});
});
export async function themeMetadata(id:string,locale:"ja"|"en",revision?:number,stateful=false):Promise<Metadata>{
 let value;try{value=await publicThemeRead(id,locale,revision);}catch{return {title:locale==="en"?"Theme unavailable":"テーマを閲覧できません",robots:{index:false,follow:false}};}
 if(!hasThemeLocale(value,locale))return {robots:{index:false,follow:false}};
 id=value.theme.id;const t=value.theme,p=themeReadingPresentation(t,locale,value.snapshot),text=(field:"title"|"description")=>knowledgeDisplayText(value.displayTranslations,{kind:"theme",id:t.id,revision:t.revision,field},locale,t.content[field]);
 const path=themePath(id,locale);
 const [setting,requestHeaders]=await Promise.all([themeOgpSetting(id).catch(()=>null),headers()]);
 const imageOrigin=requestHeaders.get("host")==="graph-beta.isinxnisi.com"?"https://graph-beta.isinxnisi.com":PUBLIC_ORIGIN;
 const metadata=await explorationMetadata(path,!!revision||stateful,text("title")+" — Plunode",p?.lead||text("description"),true,
   {locale,image:setting?themeOgpPath(value,locale,setting.generation):undefined,imageOrigin});
 if(metadata.openGraph&&revision)metadata.openGraph.url=imageOrigin+path+"?krev="+t.revision;
 const english=locale==="en"?value:await publicThemeRead(id,"en",revision);
 return {...metadata,alternates:{canonical:PUBLIC_ORIGIN+path,languages:{ja:PUBLIC_ORIGIN+themePath(id),...(hasThemeLocale(english,"en")?{en:PUBLIC_ORIGIN+themePath(id,"en")}:{}),"x-default":PUBLIC_ORIGIN+themePath(id)}}};
}
async function themeAnalyticsEntry(value:Awaited<ReturnType<typeof publicThemeRead>>,locale:"ja"|"en",revision:number|undefined,query:ThemeSearchParams):Promise<ThemeAnalyticsEntry>{
 const entry={path:themePath(value.theme.id,locale),revision:value.theme.revision};
 const code=themeCampaignCode(query);
 if(!code||revision!==value.theme.revision||!publicSiteEnabled((await headers()).get("host")))return entry;
 const target=await Promise.resolve().then(()=>themeShareTarget(memberRuntime().pool,"production",code)).catch(()=>null);
 return target?.themeId===value.theme.id&&target.themeRevision===revision&&target.language===locale?{...entry,campaignCode:code}:entry;
}
export async function ThemeReadingPage({id,locale,revision,query={}}:{id:string;locale:"ja"|"en";revision?:number;query?:ThemeSearchParams}){
 let value;try{value=await publicThemeRead(id,locale,revision);}catch(error){if(error&&typeof error==="object"&&"status" in error&&[403,404,410].includes(Number(error.status)))notFound();throw error;}
 if(!hasThemeLocale(value,locale))notFound();
 const [theme,analyticsEntry]=await Promise.all([withPublishedThemeMedia(value,locale),themeAnalyticsEntry(value,locale,revision,query)]);
 return <div style={{display:"contents"}} data-theme-publication-id={theme.theme.id} data-theme-publication-revision={theme.theme.revision} data-theme-publication-language={locale}><ExplorationPage locale={locale} initialKnowledgeTheme={theme} analyticsEntry={analyticsEntry}/></div>;
}
