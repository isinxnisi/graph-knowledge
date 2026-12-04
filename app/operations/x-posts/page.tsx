import {headers} from "next/headers";
import {notFound} from "next/navigation";
import {operatorXContext} from "../../../lib/server/theme-x-http";
import {X_CALLBACK,X_SCOPES} from "../../../lib/server/theme-x-contract";

export const dynamic="force-dynamic";
export const metadata={title:"X投稿の接続と停止 | Plunode",robots:{index:false,follow:false}};
const control="/api/site-operations/theme-x/control";
const notices:Record<string,string>={
  connected:"接続したXアカウントを確認してください。",
  failed:"操作を確認できません。接続設定・ログイン・X側の許可を確認してください。",
  mismatch:"別のXアカウントが選ばれました。以前と同じアカウントで再接続してください。",
  "global-paused":"この環境の全アカウントを停止しました。送信開始済みの投稿は結果を確認します。",
  paused:"自動投稿を停止しました。送信開始済みの投稿は結果を確認します。",
};
export default async function Page({searchParams}:{searchParams:Promise<{result?:string}>}){
  const context=await operatorXContext(await headers()).catch(()=>null);
  if(!context)notFound();
  const {pool,env,config}=context;
  const {result}=await searchParams;
  const paused=(await pool.query("SELECT paused FROM theme_x.control WHERE environment=$1",[env])).rows[0]?.paused;
  const {rows}=await pool.query<{id:string;username:string;paused:boolean;mode:string;inflight:number}>(
    "SELECT a.id,a.username,a.paused,a.mode,(SELECT count(*)::int FROM theme_x.posts p "+
    "WHERE p.environment=a.environment AND p.account_id=a.id AND p.state IN ('sending','uncertain')) AS inflight "+
    "FROM theme_x.accounts a WHERE a.environment=$1 ORDER BY a.username",[env]);
  return <main style={{maxWidth:720,margin:"2rem auto",padding:"0 1rem",overflowWrap:"anywhere"}}>
    <p><a href="/operations">運営管理へ</a></p>
    <h1>X投稿の接続と停止</h1>
    <p>{env==="production"?"正式":"β"}</p>
    {result&&notices[result]&&<p role="status">{notices[result]}</p>}
    <form action={control} method="post">
      <button name="action" value="global-pause" disabled={Boolean(paused)}>全アカウントの自動投稿を停止</button>
    </form>
    {paused&&<p>環境全体を停止中です。再開は制作室から操作します。</p>}
    {rows.map(account=><section key={account.id}>
      <h2>@{account.username}</h2>
      <p>{account.paused?"停止中":account.mode==="auto"?"自動投稿中":"下書きのみ"} · 結果確認中 {account.inflight}件</p>
      <form action={control} method="post">
        <input type="hidden" name="account" value={account.id}/>
        <button name="action" value="pause" disabled={account.paused}>自動投稿を停止</button>{" "}
        <button name="action" value="connect">同じアカウントで再接続</button>
      </form>
    </section>)}
    <h2>X開発者アプリの設定</h2>
    <p>Callback URL <code>{config.origin+X_CALLBACK}</code></p>
    <p>Scope <code>{X_SCOPES.join(" ")}</code></p>
    <form action={control} method="post"><button name="action" value="connect">Xアカウントを接続</button></form>
  </main>;
}
