import type {Pool} from "pg";
import {memberRuntime} from "./member/runtime";
import {MemberUnavailable} from "./member/config";
import {memberTransaction} from "./member/operations";
import {MediaProblem} from "./theme-media-youtube";

export type ThemeOgpPalette = "light" | "dark";
export type ThemeOgpSetting = {generation:number; palette:ThemeOgpPalette};
type SettingChange = {themeId:string; expectedGeneration:number; requestId:string; palette:ThemeOgpPalette};
const initial:ThemeOgpSetting={generation:0,palette:"light"};

export async function themeOgpSetting(themeId:string,generation?:number):Promise<ThemeOgpSetting|null> {
  if(generation===0)return initial;
  try{
    const {pool}=memberRuntime();
    const row=(await pool.query<ThemeOgpSetting>(
      "SELECT generation,palette FROM site_theme_ogp_revision WHERE theme_id=$1 AND ($2::int IS NULL OR generation=$2) ORDER BY generation DESC LIMIT 1",
      [themeId,generation??null])).rows[0];
    return row??(generation===undefined?initial:null);
  }catch(error){
    // Public reading also works on installations without member storage.
    if(error instanceof MemberUnavailable&&generation===undefined)return initial;
    throw error;
  }
}

export async function saveThemeOgpSetting(pool:Pool,actor:string,change:SettingChange,reauthorize:()=>Promise<void>){
  return memberTransaction(pool,async db=>{
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",["theme-ogp-request:"+change.requestId]);
    const {rows:[replay]}=await db.query("SELECT theme_id,generation,palette,actor FROM site_theme_ogp_revision WHERE request_id=$1",[change.requestId]);
    if(replay){
      if(replay.theme_id!==change.themeId||replay.actor!==actor||replay.palette!==change.palette||replay.generation!==change.expectedGeneration+1)
        throw new MediaProblem(409,"REQUEST_REUSED","同じ操作IDに異なる変更が送信されました。");
      return {generation:replay.generation,palette:replay.palette,replayed:true};
    }
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",["theme-ogp:"+change.themeId]);
    const {rows:[latest]}=await db.query("SELECT generation FROM site_theme_ogp_revision WHERE theme_id=$1 ORDER BY generation DESC LIMIT 1",[change.themeId]);
    if((latest?.generation??0)!==change.expectedGeneration)
      throw new MediaProblem(409,"OGP_CHANGED","ほかの変更が保存されています。読み直してから保存してください。");
    await reauthorize();
    const generation=change.expectedGeneration+1;
    await db.query("INSERT INTO site_theme_ogp_revision(theme_id,generation,palette,request_id,actor) VALUES($1,$2,$3,$4,$5)",
      [change.themeId,generation,change.palette,change.requestId,actor]);
    return {generation,palette:change.palette,replayed:false};
  });
}
