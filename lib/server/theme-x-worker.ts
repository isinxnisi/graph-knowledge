import {randomUUID} from "node:crypto";
import type {Pool} from "pg";
import {postgresTransaction} from "./postgres-transaction";
import {DAY,JST,POST_GRACE_MS,X_ORIGINS,XProblem,hash,requireText,type XEnvironment} from "./theme-x-contract";
import {BufferError,ThemeBufferAPI,postUrl,readTarget,verifiedTarget,type BufferPost,type BufferTarget} from "./theme-x-api";
import {getPost,lockGlobalSend,lockedAccount,excluded,latestAttempt,postTarget,type Post,type Attempt} from "./theme-x-store";
import {verifyEvidence,verifyTarget,type ThemeXVerifier} from "./theme-x-publication";
import {hasThemeLocale} from "../domain/theme-locale";

const recoveryWait=[2,10,45,180].map(minutes=>minutes*60_000);
const pollWait=[2,10,30,120,360].map(minutes=>minutes*60_000);
const resultReason=(error:unknown)=>error instanceof XProblem?error.code:
  error instanceof BufferError?error.reason:"BUFFER_COMMUNICATION";
const retryAt=(error:unknown)=>error instanceof BufferError?error.retryAt??0:0;
const cancelable=(post:BufferPost)=>["scheduled","draft","needs_approval"].includes(post.status)&&post.allowedActions.includes("deletePost");
type Observation={post_id:string;hours:number;attempts:number;buffer_id:string;posted_at:Date};
export function matchesBufferAttempt(attempt:Attempt,remote:BufferPost){
  const created=Date.parse(remote.createdAt);
  return remote.channelId===attempt.buffer_channel_id&&remote.shareMode==="shareNow"&&remote.schedulingType==="automatic"&&
    remote.text.replace(/\r\n/g,"\n").normalize("NFC")===attempt.text&&
    created>=+attempt.started_at-5000&&created<=+attempt.started_at+15*60_000;
}
export class ThemeXWorker {
  constructor(private pool:Pool,private env:XEnvironment,private api:ThemeBufferAPI,
    private verifier:ThemeXVerifier,private now:()=>number=Date.now){}
  async heartbeat(problem:string|null){
    await this.pool.query("INSERT INTO theme_x.worker_status(environment,checked_at,problem) VALUES($1,now(),$2) "+
      "ON CONFLICT(environment) DO UPDATE SET checked_at=EXCLUDED.checked_at,problem=EXCLUDED.problem",[this.env,problem]);
  }
  async expireLeases(){
    await this.pool.query("UPDATE theme_x.posts SET state='uncertain',reason='result_unknown',lease_id=NULL,lease_until=NULL,"+
      "next_check=now(),version=version+1,updated_at=now() WHERE environment=$1 AND provider='buffer' AND state='sending' AND lease_until<now()",[this.env]);
    await this.pool.query("UPDATE theme_x.posts SET state='expired',reason='missed_slot',lease_id=NULL,lease_until=NULL,"+
      "version=version+1,updated_at=now() WHERE environment=$1 AND provider='buffer' AND state IN ('scheduled','checking') AND scheduled_at<$2",
      [this.env,new Date(this.now()-POST_GRACE_MS)]);
  }
  private async target(){
    const target=await readTarget(this.pool,this.env,this.api.config.channelId);
    return target&&verifiedTarget(this.api.config,target)?target:null;
  }
  private async claim(target:BufferTarget){
    const {rows}=await this.pool.query<Post>(
      "WITH candidate AS (SELECT p.id FROM theme_x.posts p JOIN theme_x.accounts a ON a.environment=p.environment AND a.id=p.account_id "+
      "WHERE p.environment=$1 AND p.account_id=$4 AND p.provider='buffer' AND p.buffer_id IS NULL "+
      "AND NOT EXISTS(SELECT 1 FROM theme_x.control g WHERE g.environment=p.environment AND g.paused) AND NOT a.paused AND a.mode='auto' "+
      "AND p.scheduled_at<=now() AND p.scheduled_at>=$2 AND (p.next_check IS NULL OR p.next_check<=now()) "+
      "AND NOT EXISTS(SELECT 1 FROM theme_x.buffer_gate g WHERE g.environment=p.environment AND g.buffer_channel_id='' AND g.retry_at>now()) "+
      "AND (p.state='scheduled' OR (p.state='checking' AND p.lease_until<now())) "+
      "ORDER BY p.scheduled_at,p.id FOR UPDATE OF p SKIP LOCKED LIMIT 1) "+
      "UPDATE theme_x.posts p SET state='checking',lease_id=$3,lease_until=now()+interval '2 minutes',updated_at=now() FROM candidate WHERE p.id=candidate.id RETURNING p.*",
      [this.env,new Date(this.now()-POST_GRACE_MS),randomUUID(),target.account_id]);
    return rows[0];
  }
  private async beforeSend(post:Post,target:BufferTarget){
    return postgresTransaction(this.pool,async c=>{
      const globalPaused=await lockGlobalSend(c,this.env);
      const account=await lockedAccount(c,this.env,post.account_id);
      const current=await getPost(c,this.env,post.account_id,post.id,true);
      if(current.state!=="checking"||current.lease_id!==post.lease_id||current.version!==post.version)return null;
      const now=this.now(),config=account.settings, day=new Date(now+JST).toISOString().slice(0,10);
      const count=(await c.query(
        "SELECT count(*) FILTER(WHERE a.started_at>=$3)::int AS day,count(*)::int AS month "+
        "FROM theme_x.attempts a JOIN theme_x.posts p ON p.id=a.post_id WHERE p.environment=$1 AND p.account_id=$2 AND a.started_at>=$4 "+
        "AND a.result IN ('started','uncertain','accepted','posted','publish_failed','cancelled')",
        [this.env,account.id,new Date(day+"T00:00:00+09:00"),new Date(day.slice(0,7)+"-01T00:00:00+09:00")])).rows[0];
      const recent=(await c.query(
        "SELECT a.started_at,p.theme_id FROM theme_x.attempts a JOIN theme_x.posts p ON p.id=a.post_id "+
        "WHERE p.environment=$1 AND p.account_id=$2 AND a.result IN ('started','uncertain','accepted','posted','publish_failed','cancelled') "+
        "ORDER BY a.started_at DESC LIMIT 1",[this.env,account.id])).rows[0];
      const reason=globalPaused||account.paused||account.mode!=="auto"?"paused":
        target.language&&(current.language!==target.language||current.video_language!==target.language)?"DESTINATION_LANGUAGE":
        !config.languages.includes(current.language)||await excluded(c,this.env,account.id,current.theme_id)?"excluded":
        !current.scheduled_at||+current.scheduled_at<now-POST_GRACE_MS?"missed_slot":
        count.day>=config.daily||count.month>=config.monthly?"limit":
        recent&&now-+recent.started_at<config.intervalMinutes*60_000?"interval":
        recent?.theme_id===current.theme_id?"consecutive_theme":null;
      if(reason){
        const state=reason==="paused"?"scheduled":reason==="missed_slot"?"expired":"blocked";
        await c.query("UPDATE theme_x.posts SET state=$2,reason=$3,lease_id=NULL,lease_until=NULL,version=version+1,updated_at=now() WHERE id=$1",[post.id,state,reason]);
        return null;
      }
      const {text}=requireText(current.body,current.link), id=randomUUID();
      await c.query("INSERT INTO theme_x.attempts(id,post_id,revision,text,content_hash,estimated_cents,started_at,provider,buffer_organization_id,buffer_channel_id) "+
        "VALUES($1,$2,$3,$4,$5,0,$6,'buffer',$7,$8)",[id,current.id,current.version,text,hash(text),new Date(now),target.organization_id,target.buffer_channel_id]);
      await c.query("UPDATE theme_x.posts SET state='sending',lease_until=now()+interval '90 seconds',updated_at=now() WHERE id=$1",[post.id]);
      return {id,text};
    });
  }
  private async checkFailed(post:Post,error:unknown){
    const reason=resultReason(error);
    const transient=error instanceof XProblem&&error.status>=500||reason==="BUFFER_COMMUNICATION"||reason==="BUFFER_RATE";
    const retry=Math.max(this.now()+2*60_000,retryAt(error));
    const wait=transient&&post.failures<3&&post.scheduled_at&&retry<+post.scheduled_at+POST_GRACE_MS;
    await this.pool.query("UPDATE theme_x.posts SET state=$4,reason=$5,next_check=$6,failures=failures+1,lease_id=NULL,lease_until=NULL,"+
      "version=version+1,updated_at=now() WHERE id=$1 AND lease_id=$2 AND version=$3 AND state='checking'",
      [post.id,post.lease_id,post.version,wait?"scheduled":"blocked",reason,wait?new Date(retry):null]);
    if(reason.startsWith("BUFFER_"))await this.api.noteChannel(reason);
  }
  async sendOnce(){
    const target=await this.target();
    if(!target)return false;
    const post=await this.claim(target);
    if(!post)return false;
    let attempt:{id:string;text:string}|null;
    try{
      const read=await verifyTarget(this.verifier,postTarget(post),true);
      if(post.language!=="ja"&&new URL(post.link).origin===X_ORIGINS[this.env]&&!hasThemeLocale(read,post.language))
        throw new XProblem(409,"THEME_LINK_UNPUBLISHED","リンク先の固定版が投稿と同じ言語で公開されていません。");
      verifyEvidence(read,post.evidence);
      const actual=await this.api.channel();
      if(actual.accountId!==target.account_id)throw new BufferError("BUFFER_DESTINATION",409,true);
      attempt=await this.beforeSend(post,target);
    }catch(error){await this.checkFailed(post,error);return true;}
    if(!attempt)return true;
    let response:Awaited<ReturnType<ThemeBufferAPI["create"]>>;
    try{response=await this.api.create(attempt.text);}
    catch(error){
      const rejected=error instanceof BufferError&&error.definitive;
      const reason=resultReason(error);
      await postgresTransaction(this.pool,async c=>{
        const current=await getPost(c,this.env,post.account_id,post.id,true);
        if(current.buffer_id||!["sending","uncertain"].includes(current.state))return;
        await c.query("UPDATE theme_x.attempts SET result=$2,http_status=$3,finished_at=now() WHERE id=$1",
          [attempt.id,rejected?"rejected":"uncertain",error instanceof BufferError&&error.status||null]);
        await c.query("UPDATE theme_x.posts SET state=$2,reason=$3,next_check=$4,lease_id=NULL,lease_until=NULL,version=version+1,updated_at=now() WHERE id=$1",
          [post.id,rejected?"blocked":"uncertain",reason,rejected?null:new Date(Math.max(this.now()+recoveryWait[0],retryAt(error)))]);
      });
      await this.api.noteChannel(reason);
      return true;
    }
    // A successful mutation supplies Buffer's ID. The status read independently confirms X publication.
    await postgresTransaction(this.pool,async c=>{
      const current=await getPost(c,this.env,post.account_id,post.id,true);
      if(current.buffer_id||!["sending","uncertain"].includes(current.state))return;
      await this.accept(c,current,attempt.id,response.post,response.httpStatus);
    });
    return true;
  }
  private async accept(c:import("pg").PoolClient,post:Post,attempt:string,remote:BufferPost,httpStatus?:number){
    await c.query("UPDATE theme_x.attempts SET result='accepted',buffer_id=$2,http_status=coalesce($3,http_status),finished_at=now() WHERE id=$1",
      [attempt,remote.id,httpStatus??null]);
    await c.query("UPDATE theme_x.posts SET state='accepted',buffer_id=$2,buffer_status=$3,buffer_actions=$4,buffer_lookup_id=NULL,"+
      "reason=NULL,lease_id=NULL,lease_until=NULL,reconcile_checks=0,next_check=$5,version=version+1,updated_at=now() WHERE id=$1",
      [post.id,remote.id,remote.status,remote.allowedActions,new Date(this.now()+pollWait[0])]);
  }
  async reconcileOnce(){
    const target=await this.target();
    if(!target)return false;
    const {rows}=await this.pool.query<Post>(
      "WITH candidate AS (SELECT id FROM theme_x.posts WHERE environment=$1 AND account_id=$3 AND provider='buffer' "+
      "AND state IN ('uncertain','accepted') AND next_check<=now() AND (lease_until IS NULL OR lease_until<now()) "+
      "AND NOT EXISTS(SELECT 1 FROM theme_x.buffer_gate g WHERE g.environment=$1 AND g.buffer_channel_id='' AND g.retry_at>now()) "+
      "ORDER BY buffer_cancel_requested DESC,next_check,id FOR UPDATE SKIP LOCKED LIMIT 1) "+
      "UPDATE theme_x.posts p SET lease_id=$2,lease_until=now()+interval '1 minute' FROM candidate WHERE p.id=candidate.id RETURNING p.*",
      [this.env,randomUUID(),target.account_id]);
    const post=rows[0];
    if(!post)return false;
    const attempt=await latestAttempt(this.pool,post.id);
    let next=0,reason:string|null=null;
    try{
      if(attempt?.provider!=="buffer"||attempt.buffer_channel_id!==target.buffer_channel_id||attempt.buffer_organization_id!==target.organization_id)
        throw new BufferError("BUFFER_DESTINATION",409,true);
      if(post.buffer_id){
        const remote=await this.api.post(post.buffer_id);
        if(post.buffer_cancel_requested&&cancelable(remote)&&!post.buffer_cancel_started_at){
          const started=await this.pool.query("UPDATE theme_x.posts SET buffer_cancel_started_at=now() WHERE id=$1 AND lease_id=$2 "+
            "AND state='accepted' AND version=$3 AND buffer_cancel_requested AND buffer_cancel_started_at IS NULL",
            [post.id,post.lease_id,post.version]);
          if(started.rowCount){
            try{await this.api.cancel(remote);}
            catch(error){
              const rejected=error instanceof BufferError&&error.definitive;
              await this.applyRemote(post,attempt,remote,rejected?"BUFFER_CANCEL_REJECTED":"BUFFER_CANCEL_UNKNOWN",false,rejected, retryAt(error));
              return true;
            }
            await this.applyRemote(post,attempt,remote,null,true,true);
            return true;
          }
        }
        const cancelResult=post.buffer_cancel_requested||post.buffer_cancel_started_at?
          post.buffer_cancel_started_at?"BUFFER_CANCEL_UNKNOWN":"BUFFER_CANCEL_UNAVAILABLE":null;
        await this.applyRemote(post,attempt,remote,cancelResult,false,false);
        return true;
      }
      const start=new Date(+attempt.started_at-5000),end=new Date(Math.min(this.now(),+attempt.started_at+15*60_000));
      const candidates=post.buffer_lookup_id?[await this.api.post(post.buffer_lookup_id)]:
        await this.api.recent(start,end);
      const matches=candidates?.filter(item=>matchesBufferAttempt(attempt,item))??[];
      if(matches.length===1){
        const saved=await postgresTransaction(this.pool,async c=>{
          const current=await getPost(c,this.env,post.account_id,post.id,true);
          if(current.state!=="uncertain"||current.lease_id!==post.lease_id||current.version!==post.version)return true;
          const taken=await c.query("SELECT 1 FROM theme_x.posts WHERE environment=$1 AND buffer_id=$2 AND id<>$3",[this.env,matches[0].id,post.id]);
          if(taken.rowCount)return false;
          await this.accept(c,current,attempt.id,matches[0]);
          return true;
        });
        if(saved)return true;
      }
      reason=!candidates||matches.length>0?"ambiguous_result":"result_unknown";
    }catch(error){
      reason=resultReason(error);
      next=retryAt(error);
      if(post.buffer_cancel_started_at)reason="BUFFER_CANCEL_UNKNOWN";
    }
    const delay=post.buffer_id?pollWait[post.reconcile_checks+1]??DAY:recoveryWait[post.reconcile_checks+1];
    await this.pool.query("UPDATE theme_x.posts SET reason=$4,next_check=$5,reconcile_checks=reconcile_checks+1,lease_id=NULL,lease_until=NULL,updated_at=now() "+
      "WHERE id=$1 AND lease_id=$2 AND version=$3",
      [post.id,post.lease_id,post.version,reason,delay?new Date(Math.max(this.now()+delay,next)):null]);
    return true;
  }
  private async applyRemote(post:Post,attempt:Attempt,remote:BufferPost,reason:string|null,cancelled:boolean,resetCancel:boolean,notBefore=0){
    await postgresTransaction(this.pool,async c=>{
      const current=await getPost(c,this.env,post.account_id,post.id,true);
      // A concurrent manual status request invalidates the read, but cannot discard
      // an acknowledged delete once the cancellation boundary was recorded.
      if(current.lease_id!==post.lease_id||current.state!=="accepted"||
        current.version!==post.version&&!current.buffer_cancel_started_at)return;
      const published=remote.status==="sent"&&remote.sentAt?new Date(remote.sentAt):null;
      const state=cancelled?"cancelled":published?"posted":remote.status==="error"?"blocked":"accepted";
      const next=state==="accepted"?new Date(Math.max(this.now()+(pollWait[post.reconcile_checks+1]??DAY),notBefore)):null;
      const issue=cancelled?"operator":published?null:state==="blocked"?"BUFFER_PUBLISH_FAILED":reason||
        (remote.status==="draft"||remote.status==="needs_approval"?"BUFFER_APPROVAL":null);
      await c.query("UPDATE theme_x.posts SET state=$2,buffer_status=$3,buffer_actions=$4,posted_at=$5,published_url=$6,reason=$7,next_check=$8,"+
        "buffer_cancel_requested=false,buffer_cancel_started_at=CASE WHEN $9 THEN NULL ELSE buffer_cancel_started_at END,"+
        "reconcile_checks=reconcile_checks+1,lease_id=NULL,lease_until=NULL,version=version+1,updated_at=now() WHERE id=$1",
        [post.id,state,cancelled?"deleted":remote.status,cancelled?[]:remote.allowedActions,published,published?postUrl(remote.externalLink):null,issue,next,resetCancel]);
      if(state!=="accepted")await c.query("UPDATE theme_x.attempts SET result=$2 WHERE id=$1",
        [attempt.id,state==="blocked"?"publish_failed":state]);
      if(published&&!cancelled)await c.query("INSERT INTO theme_x.observations(post_id,hours,next_check) "+
        "VALUES($1,24,$2::timestamptz+interval '30 hours'),($1,168,$2::timestamptz+interval '7 days') ON CONFLICT DO NOTHING",[post.id,published]);
    });
  }
  async metricsOnce(){
    const target=await this.target();
    if(!target)return false;
    const claim=randomUUID();
    const {rows}=await this.pool.query<Observation>(
      "WITH candidate AS (SELECT o.post_id,o.hours,p.posted_at,p.buffer_id FROM theme_x.observations o JOIN theme_x.posts p ON p.id=o.post_id "+
      "WHERE p.environment=$1 AND p.account_id=$3 AND p.provider='buffer' AND p.buffer_id IS NOT NULL "+
      "AND o.status='pending' AND o.next_check<=now() AND (o.claim_until IS NULL OR o.claim_until<now()) "+
      "AND NOT EXISTS(SELECT 1 FROM theme_x.buffer_gate g WHERE g.environment=$1 AND g.buffer_channel_id='' AND g.retry_at>now()) "+
      "ORDER BY o.next_check FOR UPDATE OF o SKIP LOCKED LIMIT 10) UPDATE theme_x.observations o SET claim_until=now()+interval '1 minute',claim_id=$2 "+
      "FROM candidate c WHERE o.post_id=c.post_id AND o.hours=c.hours RETURNING c.*,o.attempts",[this.env,claim,target.account_id]);
    if(!rows.length)return false;
    let result:Awaited<ReturnType<ThemeBufferAPI["metrics"]>>|undefined,problem:string|null=null,notBefore=0;
    try{result=await this.api.metrics(rows.map(row=>row.buffer_id));}catch(error){problem=resultReason(error);notBefore=retryAt(error);}
    const at=new Date(this.now());
    for(const row of rows){
      const found=result?.get(row.buffer_id), error=found?.problem??problem;
      const metrics=found?.value?.metrics, updated=found?.value?.metricsUpdatedAt;
      const sample=metrics?.length?metrics.filter(item=>item.name&&item.type&&Number.isFinite(item.value)):null;
      const unavailable=error==="BUFFER_ACCESS"?"permission":error?"unavailable":updated?"unsupported":"not_observed";
      const retry=!sample?.length&&!updated&&unavailable!=="permission"&&row.attempts<2;
      const status=sample?.length?"observed":retry?"pending":unavailable;
      await this.pool.query("UPDATE theme_x.observations SET status=$4,metrics=$5,sampled_at=$6,elapsed_seconds=$7,next_check=$8,provider_updated_at=$9,"+
        "attempts=attempts+1,claim_id=NULL,claim_until=NULL WHERE post_id=$1 AND hours=$2 AND claim_id=$3",
        [row.post_id,row.hours,claim,status,sample?.length?JSON.stringify(sample):null,status==="pending"?null:at,
          status==="pending"?null:Math.floor((+at-+row.posted_at)/1000),new Date(Math.max(+at+DAY,notBefore)),updated??null]);
    }
    return true;
  }
}
