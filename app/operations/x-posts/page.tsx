import {headers} from "next/headers";
import {notFound} from "next/navigation";
import {operatorXContext} from "../../../lib/server/theme-x-http";
import {bufferConfigs,readTargets,verifiedTarget} from "../../../lib/server/theme-x-api";

export const dynamic="force-dynamic";
export const metadata={title:"X投稿の接続と停止 | Plunode",robots:{index:false,follow:false}};
const control="/api/site-operations/theme-x/control";
const notices:Record<string,string>={
  connected:"Bufferの投稿先を照合しました。制作室で組織とXアカウントを確認してください。",
  failed:"操作を確認できません。最新の状態を読み直してください。",
  BUFFER_CONFIG:"この環境のBuffer個人APIキーと投稿先のVPS設定を確認してください。",
  BUFFER_DESTINATION:"設定された組織・チャンネル・Xアカウントと照合できません。",
  BUFFER_ACCESS:"Bufferキーの権限と有効期限を確認してください。",
  BUFFER_DISCONNECTED:"Bufferでチャンネルの接続・ロック・停止を確認してください。",
  BUFFER_RATE:"BufferのAPI利用枠に達しました。時間をおいて確認してください。",
  "global-paused":"この環境の全アカウントを停止しました。Bufferへ送信開始済みの投稿は結果を確認します。",
  paused:"自動投稿を停止しました。Bufferへ送信開始済みの投稿は結果を確認します。",
};
export default async function Page({searchParams}:{searchParams:Promise<{result?:string}>}){
  const context=await operatorXContext(await headers()).catch(()=>null);
  if(!context)notFound();
  const {pool,env}=context;
  const {result}=await searchParams;
  const paused=(await pool.query("SELECT paused FROM theme_x.control WHERE environment=$1",[env])).rows[0]?.paused;
  const targets=await readTargets(pool,env);
  const configs=(()=>{try{return bufferConfigs(env);}catch{return [];}})();
  const active=targets.filter(item=>configs.some(config=>verifiedTarget(config,item)));
  const {rows}=await pool.query<{id:string;username:string;paused:boolean;mode:string;inflight:number}>(
    "SELECT a.id,a.username,a.paused,a.mode,(SELECT count(*)::int FROM theme_x.posts p "+
    "WHERE p.environment=a.environment AND p.account_id=a.id AND p.state IN ('sending','uncertain','accepted')) AS inflight "+
    "FROM theme_x.accounts a WHERE a.environment=$1 ORDER BY a.username",[env]);
  return <main style={{maxWidth:720,margin:"2rem auto",padding:"0 1rem",overflowWrap:"anywhere"}}>
    <p><a href="/operations">運営管理へ</a></p>
    <h1>X投稿の接続と停止</h1>
    <p>{env==="production"?"正式":"β"}</p>
    {result&&<p role="status">{Object.hasOwn(notices,result)?notices[result]:"Bufferの応答を確認できません。設定と接続を確認してください。"}</p>}
    <form action={control} method="post">
      <button name="action" value="global-pause" disabled={Boolean(paused)}>全アカウントの自動投稿を停止</button>
    </form>
    {paused&&<p>環境全体を停止中です。再開は制作室から操作します。</p>}
    {rows.map(account=><section key={account.id}>
      <h2>@{account.username}</h2>
      <p>{!active.some(item=>item.account_id===account.id)?"履歴を参照可能":account.paused?"停止中":account.mode==="auto"?"自動投稿を設定済み":"下書きのみ"}
        {" · 結果確認中 "+account.inflight+"件"}</p>
      <form action={control} method="post">
        <input type="hidden" name="account" value={account.id}/>
        <button name="action" value="pause" disabled={account.paused}>自動投稿を停止</button>
      </form>
    </section>)}
    <h2>Bufferの投稿先</h2>
    <p>VPSの設定に登録されたチャンネルを言語ごとに照合します。</p>
    {!configs.length&&<p>{notices.BUFFER_CONFIG}</p>}
    {configs.map(item=>{
      const isReady=active.some(saved=>verifiedTarget(item,saved));
      return <form action={control} method="post" key={item.channelId}>
        <input type="hidden" name="destination" value={item.channelId}/>
        <p>{item.language==="ja"?"日本語 · ":item.language==="en"?"英語 · ":""}@{item.handle}
          {" · "+(isReady?"照合済み":"照合待ち")}</p>
        <button name="action" value="connect">@{item.handle} のBuffer投稿先を確認</button>
      </form>;
    })}
  </main>;
}
