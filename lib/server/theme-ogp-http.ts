import {z} from "zod";
import {memberRuntime} from "./member/runtime";
import {memberInput,MemberError,assertMemberOrigin} from "./member/http";
import {themeOperator} from "./theme-operator-preview";
import {knowledgeReadGuard} from "./knowledge-read-runtime";
import {scopedActor} from "./theme-media";
import {MediaProblem} from "./theme-media-youtube";
import {knowledgeIdSchema,knowledgeRevisionSchema} from "../domain/knowledge-ids";
import {publicThemeRead,hasThemeLocale} from "./theme-reading-page";
import {renderThemeOgp} from "./theme-reading-image";
import {themeOgpContent,themeOgpPath,themeOgpHeaders} from "./theme-ogp-content";
import {saveThemeOgpSetting,themeOgpSetting} from "./theme-ogp-settings";

const paletteSchema=z.enum(["light","dark"]);
const changeSchema=z.strictObject({themeId:knowledgeIdSchema,palette:paletteSchema,
  expectedGeneration:z.number().int().min(0).max(2147483646),requestId:z.uuid()});
const headers={...themeOgpHeaders,"Cache-Control":"private, no-store","Vary":"Cookie, Authorization","X-Content-Type-Options":"nosniff"};
const json=(value:unknown,status=200)=>Response.json(value,{status,headers});

export async function operateThemeOgp(request:Request){
  try{
    knowledgeReadGuard(request);
    if(process.env.SITE_OPERATIONS_ENABLED!=="1")return json({error:"OGP管理を利用できません。"},404);
    const {config,pool}=memberRuntime();
    const authorize=async()=>{
      const scoped=scopedActor(request.headers,config.origin);
      if(scoped)return scoped;
      if(request.method==="POST")assertMemberOrigin(request,config.origin);
      return "operator:"+await themeOperator(request.headers);
    };
    const actor=await authorize();
    if(request.method==="POST"){
      const change=await memberInput(request,changeSchema,4096);
      const result=await saveThemeOgpSetting(pool,actor,change,async()=>{
        if(await authorize()!==actor)throw new MediaProblem(403,"DENIED","OGPの管理権限を確認してください。");
        await publicThemeRead(change.themeId,"ja");
      });
      return json(result);
    }
    const query=new URL(request.url).searchParams;
    const id=knowledgeIdSchema.parse(query.get("themeId"));
    const locale=z.enum(["ja","en"]).parse(query.get("locale")??"ja");
    const revision=query.has("revision")?knowledgeRevisionSchema.parse(Number(query.get("revision"))):undefined;
    const read=await publicThemeRead(id,locale,revision);
    if(!hasThemeLocale(read,locale))return json({error:"この言語の公開版を確認できません。"},404);
    if(query.has("preview")){
      const preview=await renderThemeOgp(themeOgpContent(read,locale),paletteSchema.parse(query.get("preview")),locale);
      return new Response(preview.body,{headers:{...headers,"Content-Type":"image/png"}});
    }
    const setting=(await themeOgpSetting(id))!;
    return json({...setting,revision:read.theme.revision,publicImage:config.origin+themeOgpPath(read,locale,setting.generation)});
  }catch(error){
    if(error instanceof z.ZodError)return json({error:"テーマ、公開版、言語、配色を確認してください。"},400);
    if(error instanceof MediaProblem)return json({error:error.message,code:error.code},error.status);
    if(error instanceof MemberError)return json({error:"認証・送信元または入力内容を確認してください。",code:error.code},error.status);
    const status=error&&typeof error==="object"&&"status" in error?Number(error.status):503;
    if([401,403,404,410].includes(status))return json({error:"テーマまたは管理権限を確認してください。"},status);
    return json({error:"OGP設定を取得できません。接続と移行状態を確認してください。"},503);
  }
}
