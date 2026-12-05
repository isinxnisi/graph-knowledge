import {randomUUID} from "node:crypto";
import type {Pool,PoolClient} from "pg";
import {issueThemeShareLink} from "./theme-share";
import {postgresTransaction} from "./postgres-transaction";
import {canonical,hash,jstDay,plannedTimes,requireText,similar,themeXLink,XProblem,
  type Evidence,type Target,type XEnvironment,type XMutation,type XSettings} from "./theme-x-contract";
import {verifyEvidence,verifyTarget,type ThemeXVerifier} from "./theme-x-publication";

export type Account={id:string;username:string;mode:"draft"|"auto";paused:boolean;version:number;settings:XSettings;
  buffer_ready?:boolean;buffer_language?:"ja"|"en"|null;reserved?:number;next_post_at?:Date|null;updated_at:Date};
type PostState="draft"|"scheduled"|"checking"|"sending"|"uncertain"|"accepted"|"posted"|"blocked"|"expired"|"cancelled";
export type Post={
  id:string;account_id:string;environment:XEnvironment;state:PostState;version:number;theme_id:string;theme_revision:number;
  title:string;language:"ja"|"en";video_language:"ja"|"en";video_id:string;channel_id:string;body:string;link:string;fact:string;
  evidence:Evidence[];generation:unknown;adopted_at:Date|null;auto_schedule:boolean;
  scheduled_at:Date|null;posted_at:Date|null;x_id:string|null;
  provider:"direct"|"buffer";buffer_id:string|null;buffer_status:string|null;published_url:string|null;
  buffer_actions:string[];buffer_lookup_id:string|null;buffer_cancel_requested:boolean;buffer_cancel_started_at:Date|null;
  reason:string|null;failures:number;lease_id:string|null;reconcile_checks:number;created_at:Date;updated_at:Date;
};
export type Attempt={id:string;post_id:string;revision:number;text:string;content_hash:string;started_at:Date;
  result:string;x_id:string|null;estimated_cents:number;provider:"direct"|"buffer";
  buffer_organization_id:string|null;buffer_channel_id:string|null;buffer_id:string|null};
type DB=Pool|PoolClient;
const editable=["draft","scheduled","checking","blocked"];
const active=["scheduled","checking","sending","uncertain","accepted"];

// All operations which can authorize a send take the account row before the job row.
export async function lockedAccount(c:PoolClient,env:XEnvironment,id:string){
  const account=(await c.query<Account>("SELECT a.*,t.language AS buffer_language FROM theme_x.accounts a LEFT JOIN theme_x.buffer_targets t "+
    "ON t.environment=a.environment AND t.account_id=a.id WHERE a.environment=$1 AND a.id=$2 FOR UPDATE OF a",[env,id])).rows[0];
  if(!account)throw new XProblem(404,"ACCOUNT","接続先のXアカウントを選んでください。");
  return account;
}
export async function lockGlobalSend(c:PoolClient,env:XEnvironment){
  await c.query("SELECT pg_advisory_xact_lock_shared(hashtext($1),hashtext($2))",["theme-x-global",env]);
  return Boolean((await c.query("SELECT paused FROM theme_x.control WHERE environment=$1",[env])).rows[0]?.paused);
}
export async function setGlobalPause(c:PoolClient,env:XEnvironment,paused:boolean){
  await c.query("SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))",["theme-x-global",env]);
  await c.query("INSERT INTO theme_x.control(environment,paused) VALUES($1,$2) ON CONFLICT(environment) DO UPDATE SET paused=$2,updated_at=now()",[env,paused]);
  if(!paused)await c.query("UPDATE theme_x.posts SET state='expired',reason='missed_slot',lease_id=NULL,lease_until=NULL,version=version+1,updated_at=now() "+
    "WHERE environment=$1 AND state IN ('scheduled','checking') AND scheduled_at<=now()",[env]);
  const {count}=(await c.query("SELECT count(*)::int AS count FROM theme_x.posts WHERE environment=$1 AND state IN ('sending','uncertain','accepted')",[env])).rows[0];
  return {ok:true,paused,inFlight:count};
}
export async function getPost(db:DB,env:XEnvironment,account:string,id:string,lock=false){
  const row=(await db.query<Post>("SELECT * FROM theme_x.posts WHERE environment=$1 AND account_id=$2 AND id=$3"+
    (lock?" FOR UPDATE":""),[env,account,id])).rows[0];
  if(!row)throw new XProblem(404,"POST","X投稿を読み直してください。");
  return row;
}
export const postTarget=(row:Post):Target=>({
  themeId:row.theme_id,themeRevision:row.theme_revision,videoId:row.video_id,channelId:row.channel_id,
  language:row.language,videoLanguage:row.video_language,
});
export async function excluded(db:DB,env:XEnvironment,account:string,theme:string){
  return Boolean((await db.query("SELECT 1 FROM theme_x.exclusions WHERE environment=$1 AND account_id=$2 AND theme_id=$3",[env,account,theme])).rowCount);
}
function duplicate(row:Post,body:string,fact:string,pins:Evidence[],theme:string){
  return similar(row.body,body)||similar(row.fact,fact)||(row.theme_id===theme&&pins.some(pin=>row.evidence.some(previous=>
    previous.recordId===pin.recordId&&previous.sourceId===pin.sourceId&&similar(previous.excerpt,pin.excerpt))));
}
async function rejectDuplicate(c:PoolClient,env:XEnvironment,id:string|null,item:{body:string;fact:string;evidence:Evidence[];themeId:string;language:Post["language"]}){
  const history=(await c.query<Post>("SELECT body,fact,evidence,theme_id FROM theme_x.posts WHERE environment=$1 AND ($2::uuid IS NULL OR id<>$2) AND language=$3 "+
    "AND (state IN ('draft','scheduled','checking','sending','uncertain','accepted','posted') OR buffer_id IS NOT NULL OR reason='replaced')",[env,id,item.language])).rows;
  if(history.some(row=>duplicate(row,item.body,item.fact,item.evidence,item.themeId)))
    throw new XProblem(409,"DUPLICATE","同じ見どころ・本文が履歴にあります。別の根拠から切り口を選んでください。");
}
function compatible(config:XSettings,when:number,rows:{scheduled_at:Date|null;posted_at:Date|null}[]){
  const day=jstDay(when),month=day.slice(0,7);
  const dates=rows.flatMap(row=>{const date=row.posted_at??row.scheduled_at;return date?[+date]:[];});
  return dates.filter(date=>jstDay(date)===day).length<config.daily&&
    dates.filter(date=>jstDay(date).startsWith(month)).length<config.monthly&&
    dates.every(date=>Math.abs(date-when)>=config.intervalMinutes*60_000);
}
export async function fillSchedule(c:PoolClient,env:XEnvironment,account:Account,now:number){
  if(account.mode!=="auto"||account.paused)return;
  const params=[env,account.id];
  const timeline=(await c.query<Post>(
    "SELECT * FROM theme_x.posts WHERE environment=$1 AND account_id=$2 AND "+
    "(state=ANY($3::text[]) OR (state='posted' AND posted_at>$4)) ORDER BY coalesce(posted_at,scheduled_at)",
    [...params,active,new Date(now-32*86_400_000)])).rows;
  const drafts=(await c.query<Post>("SELECT p.* FROM theme_x.posts p WHERE environment=$1 AND account_id=$2 AND "+
     "state='draft' AND auto_schedule AND adopted_at IS NULL AND provider='buffer' AND language=ANY($3::text[]) AND ($4::text IS NULL OR language=$4 AND video_language=$4) "+
    "AND NOT EXISTS (SELECT 1 FROM theme_x.exclusions e WHERE "+
    "e.environment=p.environment AND e.account_id=p.account_id AND e.theme_id=p.theme_id) ORDER BY created_at,id LIMIT 120",
    [...params,account.settings.languages,account.buffer_language??null])).rows;
  for(const time of plannedTimes(account.settings,now)){
    if(!compatible(account.settings,time,timeline))continue;
    const all=timeline.filter(row=>row.scheduled_at||row.posted_at).sort((a,b)=>+(a.posted_at??a.scheduled_at!)-+(b.posted_at??b.scheduled_at!));
    const before=all.findLast(row=>+(row.posted_at??row.scheduled_at!)<time);
    const after=all.find(row=>+(row.posted_at??row.scheduled_at!)>time);
    const index=drafts.findIndex(row=>row.theme_id!==before?.theme_id&&row.theme_id!==after?.theme_id);
    if(index<0)continue;
    const [row]=drafts.splice(index,1);
    row.scheduled_at=new Date(time);
    await c.query("UPDATE theme_x.posts SET state='scheduled',scheduled_at=$2,next_check=NULL,reason=NULL,version=version+1,updated_at=now() WHERE id=$1",[row.id,row.scheduled_at]);
    timeline.push(row);
  }
}
function noLongerEditable(row:Post){
  if(row.buffer_id||["sending","uncertain","accepted"].includes(row.state))
    throw new XProblem(409,"SENDING","外部送信の結果を確認中です。履歴から結果を確認してください。");
  if(row.provider==="direct"||!editable.includes(row.state))throw new XProblem(409,"POST_STATE","投稿の状態が変わりました。読み直してください。");
}
export function latestAttempt(db:DB,id:string){
  return db.query<Attempt>("SELECT * FROM theme_x.attempts WHERE post_id=$1 ORDER BY started_at DESC,id DESC LIMIT 1",[id]).then(r=>r.rows[0]);
}

export class ThemeXStore {
  constructor(private pool:Pool,private env:XEnvironment,private verifier:ThemeXVerifier,private now:()=>number=Date.now){}
  private async receipt(db:DB,id:string,digest:string){
    const row=(await db.query("SELECT content_hash,response FROM theme_x.operations WHERE environment=$1 AND operation_id=$2",[this.env,id])).rows[0];
    if(row&&row.content_hash!==digest)throw new XProblem(409,"OPERATION_CONFLICT","同じ操作IDの内容が異なります。最新の投稿を確認してください。");
    return row?.response;
  }
  async mutate(command:XMutation,authorize?:()=>Promise<void>){
    const env=this.env,{operationId}=command,digest=hash(canonical(command));
    const replay=await this.receipt(this.pool,operationId,digest);
    if(replay)return replay;
    const read=command.action==="enqueue"?await verifyTarget(this.verifier,command.proposal,false):null;
    if(read&&command.action==="enqueue")verifyEvidence(read,command.proposal.evidence);
    if(authorize)await authorize();
    return postgresTransaction(this.pool,async c=>{
      // Serialize duplicate checks across accounts in the same language.
      await c.query("SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))",["theme-x-operations",env]);
      const existing=await this.receipt(c,operationId,digest);
      if(existing)return existing;
      const response=command.action==="global-pause"?await setGlobalPause(c,env,command.paused):
        await this.apply(c,await lockedAccount(c,env,command.accountId),command);
      await c.query("INSERT INTO theme_x.operations(environment,operation_id,content_hash,response) VALUES($1,$2,$3,$4)",
        [env,operationId,digest,response]);
      return response;
    });
  }
  private async apply(c:PoolClient,account:Account,cmd:Exclude<XMutation,{action:"global-pause"}>){
    const now=this.now(), scope=[this.env,account.id];
    if(cmd.action==="pause"||cmd.action==="settings"){
      if(cmd.action==="settings"){
        const language=account.buffer_language;
        if(language&&(cmd.settings.languages.length!==1||cmd.settings.languages[0]!==language))
          throw new XProblem(409,"DESTINATION_LANGUAGE","投稿言語は登録したXアカウントの言語に固定されています。");
        if(account.version!==cmd.version)throw new XProblem(409,"VERSION","設定が更新されています。読み直してください。");
        await c.query("UPDATE theme_x.accounts SET mode=$3,settings=$4,version=version+1,updated_at=now() WHERE environment=$1 AND id=$2",
          [...scope,cmd.mode,cmd.settings]);
        await c.query("UPDATE theme_x.posts SET state=CASE WHEN scheduled_at>now() THEN 'draft' ELSE 'expired' END,reason=CASE WHEN scheduled_at>now() THEN NULL ELSE 'missed_slot' END,"+
          "scheduled_at=NULL,lease_id=NULL,lease_until=NULL,next_check=NULL,version=version+1,updated_at=now() "+
          "WHERE environment=$1 AND account_id=$2 AND auto_schedule AND state IN ('scheduled','checking')",scope);
        account.mode=cmd.mode; account.settings=cmd.settings;
      }else{
        account.paused=cmd.paused;
        await c.query("UPDATE theme_x.accounts SET paused=$3,version=version+1,updated_at=now() WHERE environment=$1 AND id=$2",[...scope,cmd.paused]);
        if(!cmd.paused)await c.query("UPDATE theme_x.posts SET state='expired',reason='missed_slot',lease_id=NULL,lease_until=NULL,version=version+1,updated_at=now() "+
          "WHERE environment=$1 AND account_id=$2 AND state IN ('scheduled','checking') AND scheduled_at<=now()",scope);
      }
      await fillSchedule(c,this.env,account,now);
      const pending=(await c.query("SELECT count(*)::int AS count FROM theme_x.posts WHERE environment=$1 AND account_id=$2 AND state IN ('sending','uncertain','accepted')",scope)).rows[0].count;
      return {ok:true,paused:account.paused,inFlight:pending};
    }
    if(cmd.action==="exclude"){
      if(cmd.excluded){
        await c.query("INSERT INTO theme_x.exclusions VALUES($1,$2,$3) ON CONFLICT DO NOTHING",[...scope,cmd.themeId]);
        await c.query("UPDATE theme_x.posts SET state='cancelled',reason='excluded',lease_id=NULL,lease_until=NULL,version=version+1,updated_at=now() "+
          "WHERE environment=$1 AND account_id=$2 AND theme_id=$3 AND state=ANY($4::text[])",[...scope,cmd.themeId,editable]);
      }else await c.query("DELETE FROM theme_x.exclusions WHERE environment=$1 AND account_id=$2 AND theme_id=$3",[...scope,cmd.themeId]);
      await fillSchedule(c,this.env,account,now);
      return {ok:true};
    }
    if(cmd.action==="enqueue"){
      const item=cmd.proposal;
      if(account.buffer_language&&(item.language!==account.buffer_language||item.videoLanguage!==account.buffer_language))
        throw new XProblem(409,"DESTINATION_LANGUAGE","投稿先と同じ言語の公開動画を選んでください。");
      if(!account.settings.languages.includes(item.language)||await excluded(c,this.env,account.id,item.themeId))
        throw new XProblem(409,"TARGET_EXCLUDED","このアカウントの言語とテーマの対象設定を確認してください。");
      const old=cmd.replace?await getPost(c,this.env,account.id,cmd.replace.postId,true):null;
      if(old){
        if(old.version!==cmd.replace!.version||old.theme_id!==item.themeId)throw new XProblem(409,"VERSION","投稿を読み直してください。");
        noLongerEditable(old);
      }
      const id=randomUUID();
      const share=item.linkKind==="theme"?await issueThemeShareLink(c,this.env,id,item):null;
      const link=share?.url??themeXLink(this.env,item,item.linkKind),{body}=requireText(item.body,link);
      // A replacement still has to differ from the previous angle.
      await rejectDuplicate(c,this.env,null,{...item,body});
      if(old)await c.query("UPDATE theme_x.posts SET state='cancelled',reason='replaced',lease_id=NULL,lease_until=NULL,version=version+1,updated_at=now() WHERE id=$1",[old.id]);
      await c.query("INSERT INTO theme_x.posts(id,environment,account_id,state,theme_id,theme_revision,title,language,video_language,video_id,channel_id,body,link,fact,evidence,generation,auto_schedule) "+
        "VALUES($1,$2,$3,'draft',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)",
        [id,...scope,item.themeId,item.themeRevision,item.title,item.language,item.videoLanguage,item.videoId,item.channelId,body,link,item.fact,JSON.stringify(item.evidence),item.generation,cmd.autoSchedule===true&&!old]);
      await c.query("INSERT INTO theme_x.text_revisions(post_id,version,body) VALUES($1,1,$2)",[id,body]);
      await fillSchedule(c,this.env,account,now);
      const saved=await getPost(c,this.env,account.id,id);
      return {ok:true,postId:id,link:saved.link,shareCode:share?.code??null,state:saved.state,scheduledAt:saved.scheduled_at?.toISOString()??null};
    }
    const row=await getPost(c,this.env,account.id,cmd.postId,true);
    if(row.version!==cmd.version)throw new XProblem(409,"VERSION","投稿が更新されています。読み直してください。");
    if(cmd.action==="reconcile"){
      if(row.provider==="direct")throw new XProblem(409,"DIRECT_UNCERTAIN","旧X直接送信の記録です。X上の結果を運営者が確認してください。");
      if(!["uncertain","accepted"].includes(row.state)||!row.buffer_id&&!cmd.bufferId||
        row.buffer_id&&cmd.bufferId&&row.buffer_id!==cmd.bufferId)
        throw new XProblem(409,"POST_STATE","確認中の投稿とBuffer投稿IDを読み直してください。");
      if(row.buffer_cancel_requested||row.buffer_cancel_started_at&&row.lease_id)
        throw new XProblem(409,"BUFFER_CANCEL_PENDING","Bufferの取消結果を確認中です。");
      await c.query("UPDATE theme_x.posts SET buffer_lookup_id=$2,reconcile_checks=0,next_check=now(),lease_id=NULL,lease_until=NULL,"+
        "version=version+1,updated_at=now() WHERE id=$1",[row.id,row.buffer_id?null:cmd.bufferId]);
      return {ok:true,state:row.state};
    }
    if(cmd.action==="cancel"&&row.state==="accepted"){
      if(row.buffer_cancel_requested||row.buffer_cancel_started_at||!row.buffer_actions.includes("deletePost")||
        !["scheduled","draft","needs_approval"].includes(row.buffer_status??""))
        throw new XProblem(409,"BUFFER_CANCEL_UNAVAILABLE","Bufferの公開段階では取消を確定できません。");
      await c.query("UPDATE theme_x.posts SET buffer_cancel_requested=true,next_check=now(),lease_id=NULL,lease_until=NULL,"+
        "version=version+1,updated_at=now() WHERE id=$1",[row.id]);
      return {ok:true,state:"accepted"};
    }
    noLongerEditable(row);
    if(cmd.action==="cancel"){
      await c.query("UPDATE theme_x.posts SET state='cancelled',reason='operator',lease_id=NULL,lease_until=NULL,version=version+1,updated_at=now() WHERE id=$1",[row.id]);
    }else if(cmd.action==="adopt"){
      if(row.state!=="draft")throw new XProblem(409,"POST_STATE","下書きまたは日時未定の採用案を開いてください。");
      await c.query("UPDATE theme_x.posts SET adopted_at=CASE WHEN $2 THEN coalesce(adopted_at,now()) ELSE NULL END,"+
        "auto_schedule=false,version=version+1,updated_at=now() WHERE id=$1",[row.id,cmd.adopted]);
    }else if(cmd.action==="edit"||cmd.action==="schedule"){
      const scheduling=cmd.action==="schedule"||cmd.scheduledAt!==undefined;
      if(scheduling&&!row.adopted_at&&!row.scheduled_at)
        throw new XProblem(409,"ADOPTION_REQUIRED","下書きを採用してから投稿日時を指定してください。");
      const when=cmd.scheduledAt?Date.parse(cmd.scheduledAt):null;
      if(when){
        if(account.buffer_language&&(row.language!==account.buffer_language||row.video_language!==account.buffer_language))
          throw new XProblem(409,"DESTINATION_LANGUAGE","投稿先と同じ言語の公開動画から案を作成してください。");
        const timeline=(await c.query<Post>("SELECT scheduled_at,posted_at,theme_id FROM theme_x.posts WHERE environment=$1 AND account_id=$2 AND id<>$3 "+
          "AND (state=ANY($4::text[]) OR (state='posted' AND posted_at>now()-interval '32 days'))", [...scope,row.id,active])).rows;
        const adjacent=timeline.filter(post=>post.posted_at||post.scheduled_at)
          .map(post=>({theme:post.theme_id,time:+(post.posted_at??post.scheduled_at!)})).sort((a,b)=>a.time-b.time);
        const before=adjacent.findLast(post=>post.time<when), after=adjacent.find(post=>post.time>when);
        if(when<=now+60_000||when>now+account.settings.horizon*86_400_000||!compatible(account.settings,when,timeline)||
          before?.theme===row.theme_id||after?.theme===row.theme_id||
          !account.settings.languages.includes(row.language)||await excluded(c,this.env,account.id,row.theme_id))
          throw new XProblem(409,"SCHEDULE","予約期間、件数、投稿間隔、直前・直後のテーマと対象設定を確認してください。");
      }
      let body=row.body;
      if(cmd.action==="edit"){
        body=requireText(cmd.body,row.link).body;
        await rejectDuplicate(c,this.env,row.id,{body,fact:row.fact,evidence:row.evidence,themeId:row.theme_id,language:row.language});
        await c.query("INSERT INTO theme_x.text_revisions(post_id,version,body) VALUES($1,$2,$3)",[row.id,row.version+1,body]);
      }
      const slot=scheduling?(when?new Date(when):null):row.scheduled_at;
      const nextState=scheduling?(when?"scheduled":"draft"):row.state==="checking"?"scheduled":row.state;
      await c.query("UPDATE theme_x.posts SET body=$2,state=$3,scheduled_at=$4,lease_id=NULL,lease_until=NULL,next_check=NULL,"+
        "adopted_at=CASE WHEN $5 THEN coalesce(adopted_at,now()) ELSE adopted_at END,auto_schedule=auto_schedule AND NOT $5,"+
        "reason=NULL,failures=0,version=version+1,updated_at=now() WHERE id=$1",
        [row.id,body,nextState,slot,scheduling]);
    }else throw new XProblem(409,"POST_STATE","確認中の投稿を読み直してください。");
    await fillSchedule(c,this.env,account,now);
    return {ok:true,state:(await getPost(c,this.env,account.id,row.id)).state};
  }
}
