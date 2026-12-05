import {memberRuntime} from "../../../lib/server/member/runtime";
import {publicThemeRead,hasThemeLocale} from "../../../lib/server/theme-reading-page";
import {themeShareCodePattern} from "../../../lib/domain/theme-share";
import {fixedThemeUrl,themeShareTarget,themeShareEnvironment,shareResponseHeaders} from "../../../lib/server/theme-share";
import {knowledgeReadGuard} from "../../../lib/server/knowledge-read-runtime";
import {X_ORIGINS} from "../../../lib/server/theme-x-contract";

export const dynamic="force-dynamic";
export async function GET(request:Request,{params}:{params:Promise<{code:string}>}){
  const reply=(status:number)=>new Response(null,{status,headers:shareResponseHeaders});
  try{
    const {code}=await params;
    const env=themeShareEnvironment(request.headers.get("host"));
    if(!env||!themeShareCodePattern.test(code))return reply(404);
    knowledgeReadGuard(request);
    const {config,pool}=memberRuntime();
    if(config.origin!==X_ORIGINS[env])return reply(404);
    const target=await themeShareTarget(pool,env,code);
    if(!target)return reply(404);
    const read=await publicThemeRead(target.themeId,target.language,target.themeRevision);
    if(read.theme.revision!==target.themeRevision||!hasThemeLocale(read,target.language))return reply(404);
    return new Response(null,{status:302,headers:{...shareResponseHeaders,Location:fixedThemeUrl(env,target,code)}});
  }catch(error){
    return reply(error&&typeof error==="object"&&"status" in error&&[403,404,410].includes(Number(error.status))?404:503);
  }
}
export const HEAD=GET;
