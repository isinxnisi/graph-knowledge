import type {KnowledgeThemeRead} from "../domain/knowledge-theme-reader";
import {publicVideoStates,MediaProblem} from "./theme-media-youtube";
import {X_ORIGINS,XProblem,type XEnvironment,type Target,type Evidence} from "./theme-x-contract";

export type ThemeXVerifier={
  checkVideos:typeof publicVideoStates;
  theme:(target:Target,latest:boolean)=>Promise<KnowledgeThemeRead|null>;
};
export function publicThemeXVerifier(environment:XEnvironment,fetcher:typeof fetch=fetch):ThemeXVerifier{
  return {checkVideos:publicVideoStates,async theme(target,latest){
    try{
      const q=new URLSearchParams({mode:"theme",themeId:target.themeId,language:target.language});
      if(!latest)q.set("revision",String(target.themeRevision));
      const response=await fetcher(X_ORIGINS[environment]+"/api/knowledge/public?"+q,{
        headers:{accept:"application/json"},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10_000),
      });
      if([403,404,410].includes(response.status))return null;
      if(!response.ok)throw Error();
      const read=await response.json() as KnowledgeThemeRead;
      if(read.theme?.id!==target.themeId||!read.records||read.operatorPreview)throw Error();
      if(!latest&&(read.theme.revision!==target.themeRevision||read.localeEdition?.state==="translation-pending"))return null;
      return read;
    }catch{throw new XProblem(503,"THEME_UNKNOWN","公開テーマを照合できません。接続を確認してください。");}
  }};
}
export async function verifyTarget(verifier:ThemeXVerifier,target:Target,fresh:boolean){
  const [video,latest,fixed]=await Promise.all([
    verifier.checkVideos([target],undefined,fresh).catch((e:unknown)=>{
      if(e instanceof MediaProblem)throw new XProblem(503,"VIDEO_UNKNOWN","YouTubeの公開状態を確認できません。");
      throw e;
    }),
    verifier.theme(target,true),verifier.theme(target,false),
  ]);
  if(video[0]?.state==="unknown")throw new XProblem(503,"VIDEO_UNKNOWN","YouTubeの公開状態を確認できません。");
  if(video[0]?.state!=="public")throw new XProblem(409,"VIDEO_INELIGIBLE","動画が管理チャンネルの処理済み公開動画として取得できません。");
  if(!latest||!fixed)throw new XProblem(409,"THEME_UNPUBLISHED","対象テーマと固定版の公開を確認してください。");
  return fixed;
}
export function verifyEvidence(read:KnowledgeThemeRead,evidence:Evidence[]){
  const valid=evidence.every(pin=>{
    const row=read.records.find(row=>row.record.id===pin.recordId&&row.record.revision===pin.recordRevision);
    const source=row?.sources.find(s=>s.id===pin.sourceId&&s.revision===pin.sourceRevision);
    const excerpt=pin.excerpt.normalize("NFC");
    return source?.content.url===pin.url&&row?.record.content.evidence.some(item=>
      item.stance==="support"&&item.source?.id===pin.sourceId&&item.source.revision===pin.sourceRevision&&
      (item.locator??"")===pin.locator&&(item.excerpt??"").normalize("NFC").includes(excerpt));
  });
  if(!valid)throw new XProblem(409,"EVIDENCE","固定公開版に一致する出典・記録・原文抜粋を確認してください。");
}
