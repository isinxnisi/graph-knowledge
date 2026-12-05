import {randomBytes} from "node:crypto";
import type {Pool,PoolClient} from "pg";
import {themePath,themeShareCodePattern,themeShareTags,type ThemeLocale} from "../domain/theme-share";
import {X_ORIGINS,type XEnvironment} from "./theme-x-contract";

type ThemeTarget = {themeId:string; themeRevision:number; language:ThemeLocale};
export const shareResponseHeaders = {"Cache-Control":"no-store","X-Robots-Tag":"noindex"};
export function themeShareEnvironment(host:string|null):XEnvironment|undefined {
  if (process.env.GRAPH_DEPLOYMENT==="production" && (host==="plunode.net"||host==="plunode.net:443")) return "production";
  if (process.env.GRAPH_DEPLOYMENT!=="production" && (host==="graph-beta.isinxnisi.com"||host==="localhost:3200"||host==="127.0.0.1:3200")) return "beta";
}

export function fixedThemeUrl(env:XEnvironment,target:ThemeTarget,code?:string) {
  const url=new URL(themePath(target.themeId,target.language),X_ORIGINS[env]);
  url.searchParams.set("krev",String(target.themeRevision));
  if(code) {
    for(const [key,value] of Object.entries(themeShareTags))url.searchParams.set(key,value);
    url.searchParams.set("utm_content",code);
  }
  return url.toString();
}

// Called inside the same transaction that inserts the post and its operation receipt.
export async function issueThemeShareLink(db:PoolClient,env:XEnvironment,postId:string,target:ThemeTarget) {
  for(let attempt=0;attempt<3;attempt++) {
    const code=randomBytes(9).toString("base64url");
    const result=await db.query("INSERT INTO site_theme_share_link(environment,code,post_id,theme_id,theme_revision,language) "+
      "VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT (environment,code) DO NOTHING",
      [env,code,postId,target.themeId,target.themeRevision,target.language]);
    if(result.rowCount)return {code,url:X_ORIGINS[env]+"/s/"+code};
  }
  throw new Error("Could not allocate a theme share code");
}
export async function themeShareTarget(db:Pick<Pool,"query">,env:XEnvironment,code:string):Promise<ThemeTarget|null> {
  if(!themeShareCodePattern.test(code))return null;
  const row=(await db.query("SELECT theme_id,theme_revision,language FROM site_theme_share_link WHERE environment=$1 AND code=$2",[env,code])).rows[0];
  return row?{themeId:row.theme_id,themeRevision:Number(row.theme_revision),language:row.language}:null;
}
