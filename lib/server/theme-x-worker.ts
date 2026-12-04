import {randomUUID} from "node:crypto";
import type {Pool} from "pg";
import {postgresTransaction} from "./postgres-transaction";
import {DAY,HOUR,JST,POST_GRACE_MS,X_PRICE_CENTS,XProblem,hash,requireText,type XEnvironment} from "./theme-x-contract";
import {ThemeXAPI,ThemeXCredentials,XRemoteError,type Access,type XRemotePost} from "./theme-x-api";
import {getPost,lockGlobalSend,lockedAccount,excluded,latestAttempt,postTarget,recordPosted,type Post,type Attempt} from "./theme-x-store";
import {verifyEvidence,verifyTarget,type ThemeXVerifier} from "./theme-x-publication";

const retryChecks=[2,10,45,180].map(minutes=>minutes*60_000);
const reconciliationWindow=15*60_000;
const resultReason=(error:unknown)=>error instanceof XProblem?error.code:
  error instanceof XRemoteError?error.reason:"communication";
export function matchingPost(post:Post,attempt:Attempt,remote:XRemotePost){
  if(!/^[0-9]{1,30}$/.test(remote.id)||remote.author_id!==post.account_id||!remote.text)return null;
  const date=Date.parse(remote.created_at??"");
  if(!Number.isFinite(date)||date<+attempt.started_at-5000||date>+attempt.started_at+reconciliationWindow)return null;
  const urls=remote.entities?.urls;
  if(urls?.length!==1||urls[0].expanded_url!==post.link||!urls[0].url)return null;
  const suffix="\n\n"+urls[0].url;
  if(!remote.text.endsWith(suffix))return null;
  const text=remote.text.slice(0,-suffix.length).replace(/&(?:amp|lt|gt);/g,value=>(
    {"&amp;":"&","&lt;":"<","&gt;":">"} as Record<string,string>)[value]);
  if((text.normalize("NFC").trim()+"\n\n"+post.link)!==attempt.text)return null;
  return new Date(date);
}
export function snapshotMetrics(post:XRemotePost){
  const count=(value:unknown)=>typeof value==="number"&&Number.isSafeInteger(value)&&value>=0?value:null;
  return {impressions:count(post.public_metrics?.impression_count),likes:count(post.public_metrics?.like_count),
    reposts:count(post.public_metrics?.retweet_count),replies:count(post.public_metrics?.reply_count),
    urlClicks:count(post.non_public_metrics?.url_link_clicks)};
}
export class ThemeXWorker {
  constructor(private pool:Pool,private env:XEnvironment,private api:ThemeXAPI,private credentials:ThemeXCredentials,
    private verifier:ThemeXVerifier,private now:()=>number=Date.now){}
  async heartbeat(problem:string|null){
    await this.pool.query("INSERT INTO theme_x.worker_status(environment,checked_at,problem) VALUES($1,now(),$2) "+
      "ON CONFLICT(environment) DO UPDATE SET checked_at=EXCLUDED.checked_at,problem=EXCLUDED.problem",[this.env,problem]);
  }
  async expireLeases(){
    await this.pool.query("UPDATE theme_x.posts SET state='uncertain',reason='result_unknown',lease_id=NULL,lease_until=NULL,"+
      "next_check=now(),version=version+1,updated_at=now() WHERE environment=$1 AND state='sending' AND lease_until<now()",[this.env]);
    await this.pool.query("UPDATE theme_x.posts SET state='expired',reason='missed_slot',lease_id=NULL,lease_until=NULL,"+
      "version=version+1,updated_at=now() WHERE environment=$1 AND state IN ('scheduled','checking') AND scheduled_at<$2",
      [this.env,new Date(this.now()-POST_GRACE_MS)]);
  }
  private async claim(){
    const {rows}=await this.pool.query<Post>(
      "WITH candidate AS (SELECT p.id FROM theme_x.posts p JOIN theme_x.accounts a ON a.environment=p.environment AND a.id=p.account_id "+
      "WHERE p.environment=$1 AND NOT EXISTS(SELECT 1 FROM theme_x.control g WHERE g.environment=p.environment AND g.paused) AND NOT a.paused AND a.mode='auto' AND coalesce(a.send_not_before,'-infinity')<=now() AND p.scheduled_at<=now() AND p.scheduled_at>=$2 "+
      "AND (p.next_check IS NULL OR p.next_check<=now()) AND (p.state='scheduled' OR (p.state='checking' AND p.lease_until<now())) "+
      "ORDER BY p.scheduled_at,p.id FOR UPDATE OF p SKIP LOCKED LIMIT 1) "+
      "UPDATE theme_x.posts p SET state='checking',lease_id=$3,lease_until=now()+interval '2 minutes',updated_at=now() FROM candidate WHERE p.id=candidate.id RETURNING p.*",
      [this.env,new Date(this.now()-POST_GRACE_MS),randomUUID()]);
    return rows[0];
  }
  private async beforeSend(post:Post){
    return postgresTransaction(this.pool,async c=>{
      const globalPaused=await lockGlobalSend(c,this.env);
      const account=await lockedAccount(c,this.env,post.account_id);
      const current=await getPost(c,this.env,post.account_id,post.id,true);
      if(current.state!=="checking"||current.lease_id!==post.lease_id||current.version!==post.version)return null;
      const now=this.now(),config=account.settings;
      const count=(await c.query(
        "SELECT count(*) FILTER(WHERE a.started_at>=$3 AND a.result IN ('started','uncertain','posted'))::int AS day,"+
        "count(*) FILTER(WHERE a.result IN ('started','uncertain','posted'))::int AS month,"+
        "coalesce(sum(a.estimated_cents),0)::int AS cents,"+
        "max(a.started_at) FILTER(WHERE a.result IN ('started','uncertain','posted')) AS last "+
        "FROM theme_x.attempts a JOIN theme_x.posts p ON p.id=a.post_id WHERE p.environment=$1 AND p.account_id=$2 AND a.started_at>=$4",
        [this.env,account.id,new Date(new Date(now+JST).toISOString().slice(0,10)+"T00:00:00+09:00"),
          new Date(new Date(now+JST).toISOString().slice(0,7)+"-01T00:00:00+09:00")])).rows[0];
      const recent=(await c.query(
        "SELECT a.started_at,p.theme_id FROM theme_x.attempts a JOIN theme_x.posts p ON p.id=a.post_id "+
        "WHERE p.environment=$1 AND p.account_id=$2 AND a.result IN ('started','uncertain','posted') ORDER BY a.started_at DESC LIMIT 1",
        [this.env,account.id])).rows[0];
      const reason=globalPaused||account.paused||account.mode!=="auto"?"paused":
        !config.languages.includes(current.language)||await excluded(c,this.env,account.id,current.theme_id)?"excluded":
        !current.scheduled_at||+current.scheduled_at<now-POST_GRACE_MS?"missed_slot":
        count.day>=config.daily||count.month>=config.monthly||count.cents+X_PRICE_CENTS>config.budgetCents?"limit":
        recent&&now-+recent.started_at<config.intervalMinutes*60_000?"interval":
        recent?.theme_id===current.theme_id?"consecutive_theme":null;
      if(reason){
        const state=reason==="paused"?"scheduled":reason==="missed_slot"?"expired":"blocked";
        await c.query("UPDATE theme_x.posts SET state=$2,reason=$3,lease_id=NULL,lease_until=NULL,version=version+1,updated_at=now() WHERE id=$1",[post.id,state,reason]);
        return null;
      }
      const {text}=requireText(current.body,current.link), id=randomUUID();
      await c.query("INSERT INTO theme_x.attempts(id,post_id,revision,text,content_hash,estimated_cents,started_at) VALUES($1,$2,$3,$4,$5,$6,$7)",
        [id,current.id,current.version,text,hash(text),X_PRICE_CENTS,new Date(now)]);
      await c.query("UPDATE theme_x.posts SET state='sending',lease_until=now()+interval '90 seconds',updated_at=now() WHERE id=$1",[post.id]);
      return {id,text};
    });
  }
  private async checkFailed(post:Post,error:unknown){
    const reason=resultReason(error);
    const transient=error instanceof XProblem&&error.status>=500||reason==="communication";
    const retry=this.now()+2*60_000;
    const wait=transient&&post.failures<3&&post.scheduled_at&&retry<+post.scheduled_at+POST_GRACE_MS;
    await this.pool.query("UPDATE theme_x.posts SET state=$4,reason=$5,next_check=$6,failures=failures+1,lease_id=NULL,lease_until=NULL,"+
      "version=version+1,updated_at=now() WHERE id=$1 AND lease_id=$2 AND version=$3 AND state='checking'",
      [post.id,post.lease_id,post.version,wait?"scheduled":"blocked",reason,wait?new Date(retry):null]);
  }
  async sendOnce(){
    const post=await this.claim();
    if(!post)return false;
    let access:Access,attempt:{id:string;text:string}|null;
    try{
      access=await this.credentials.access(post.account_id);
      const read=await verifyTarget(this.verifier,postTarget(post),true);
      verifyEvidence(read,post.evidence);
      attempt=await this.beforeSend(post);
    }catch(error){await this.checkFailed(post,error);return true;}
    if(!attempt)return true;
    let id:string;
    try{
      id=await this.api.send(access.token,attempt.text);
    }catch(error){
      await this.sendFailed(post,attempt.id,error);
      if(error instanceof XRemoteError&&error.reason==="auth")await this.credentials.fail(post.account_id,access.ciphertext);
      return true;
    }
    // If persisting this response fails, keep the external-send boundary; the lease sweeper reconciles it.
    await postgresTransaction(this.pool,async c=>{
      const current=await getPost(c,this.env,post.account_id,post.id,true);
      if(current.state==="posted"){
        await c.query("UPDATE theme_x.attempts SET x_id=coalesce(x_id,$2),http_status=201 WHERE id=$1",[attempt!.id,id]);
        return;
      }
      if(!["sending","uncertain"].includes(current.state))throw Error("Unexpected X post state");
      await recordPosted(c,current,attempt!.id,id,new Date(this.now()),201);
    });
    return true;
  }
  private async sendFailed(post:Post,id:string,error:unknown){
    const status=error instanceof XRemoteError?error.status:0,reason=resultReason(error);
    const rejected=["auth","permission","credits","text","rate"].includes(reason);
    const retryAt=error instanceof XRemoteError?error.retryAt:undefined;
    const retry=rejected&&reason==="rate"&&post.failures<2&&retryAt&&post.scheduled_at&&retryAt<=+post.scheduled_at+POST_GRACE_MS;
    await postgresTransaction(this.pool,async c=>{
      await lockedAccount(c,this.env,post.account_id);
      const current=await getPost(c,this.env,post.account_id,post.id,true);
      if(current.state==="posted")return;
      if(reason==="rate"&&retryAt)await c.query(
        "UPDATE theme_x.accounts SET send_not_before=greatest(send_not_before,$3) WHERE environment=$1 AND id=$2",
        [this.env,post.account_id,new Date(retryAt)]);
      if(["credits","permission","auth"].includes(reason))await c.query(
        "UPDATE theme_x.accounts SET paused=true,version=version+1,updated_at=now() WHERE environment=$1 AND id=$2",
        [this.env,post.account_id]);
      await c.query("UPDATE theme_x.attempts SET result=$2,http_status=$3,finished_at=now() WHERE id=$1",[id,rejected?reason:"uncertain",status||null]);
      await c.query("UPDATE theme_x.posts SET state=$2,reason=$3,next_check=$4,lease_id=NULL,lease_until=NULL,failures=failures+1,"+
        "version=version+1,updated_at=now() WHERE id=$1",[post.id,retry?"scheduled":rejected?"blocked":"uncertain",rejected?reason:"result_unknown",
        retry?new Date(retryAt!):rejected?null:new Date(this.now()+retryChecks[0])]);
    });
  }
  private async read<T>(account:string,action:()=>Promise<T>):Promise<T>{
    await this.pool.query("INSERT INTO theme_x.api_reads(environment,account_id,day,requests) VALUES($1,$2,(now() AT TIME ZONE 'Asia/Tokyo')::date,1) "+
      "ON CONFLICT(environment,account_id,day) DO UPDATE SET requests=theme_x.api_reads.requests+1",[this.env,account]);
    const value=await action();
    await this.pool.query("UPDATE theme_x.api_reads SET successful=successful+1 WHERE environment=$1 AND account_id=$2 AND day=(now() AT TIME ZONE 'Asia/Tokyo')::date",[this.env,account]);
    return value;
  }
  async lookup(post:Post,attempt:Attempt,id:string){
    const access=await this.credentials.access(post.account_id);
    const remote=await this.read(post.account_id,()=>this.api.post(access.token,id));
    return remote?matchingPost(post,attempt,remote):null;
  }
  async reconcileOnce(){
    const {rows}=await this.pool.query<Post>(
      "WITH candidate AS (SELECT id FROM theme_x.posts WHERE environment=$1 AND state='uncertain' AND next_check<=now() "+
      "AND (lease_until IS NULL OR lease_until<now()) ORDER BY next_check,id FOR UPDATE SKIP LOCKED LIMIT 1) "+
      "UPDATE theme_x.posts p SET lease_id=$2,lease_until=now()+interval '1 minute' FROM candidate WHERE p.id=candidate.id RETURNING p.*",[this.env,randomUUID()]);
    const post=rows[0];
    if(!post)return false;
    const attempt=await latestAttempt(this.pool,post.id);
    let matches:{id:string;date:Date}[]=[];
    let reason="result_unknown",notBefore=0;
    try{
      if(attempt){
        const access=await this.credentials.access(post.account_id);
        const start=new Date(+attempt.started_at-5000),end=new Date(Math.min(this.now()-1000,+attempt.started_at+reconciliationWindow));
        if(+end>+start){
          const remote=await this.read(post.account_id,()=>this.api.timeline(access.token,post.account_id,start,end));
          matches=remote.flatMap(value=>{const date=matchingPost(post,attempt,value);return date?[{id:value.id,date}]:[];});
        }
      }
    }catch(error){
      reason=resultReason(error);
      if(error instanceof XRemoteError)notBefore=error.retryAt??0;
    }
    await postgresTransaction(this.pool,async c=>{
      const current=await getPost(c,this.env,post.account_id,post.id,true);
      if(current.state!=="uncertain"||current.lease_id!==post.lease_id)return;
      if(attempt&&matches.length===1){await recordPosted(c,current,attempt.id,matches[0].id,matches[0].date);return;}
      const wait=retryChecks[post.reconcile_checks+1];
      const next=wait?Math.max(this.now()+wait,notBefore):0;
      await c.query("UPDATE theme_x.posts SET reason=$2,next_check=$3,reconcile_checks=reconcile_checks+1,lease_id=NULL,lease_until=NULL,updated_at=now() WHERE id=$1",
        [post.id,matches.length>1?"ambiguous_result":reason,next&&next<this.now()+DAY?new Date(next):null]);
    });
    return true;
  }
  async metricsOnce(){
    const claim=randomUUID();
    const {rows}=await this.pool.query<{post_id:string;hours:number;posted_at:Date;x_id:string;account_id:string;attempts:number}>(
      "WITH candidate AS (SELECT o.post_id,o.hours,p.posted_at,p.x_id,p.account_id FROM theme_x.observations o JOIN theme_x.posts p ON p.id=o.post_id "+
      "WHERE p.environment=$1 AND o.status='pending' AND o.next_check<=now() AND (o.claim_until IS NULL OR o.claim_until<now()) "+
      "ORDER BY o.next_check FOR UPDATE OF o SKIP LOCKED LIMIT 1) UPDATE theme_x.observations o SET claim_until=now()+interval '1 minute',claim_id=$2 "+
      "FROM candidate c WHERE o.post_id=c.post_id AND o.hours=c.hours RETURNING c.*,o.attempts",[this.env,claim]);
    const row=rows[0];
    if(!row)return false;
    const deadline=+row.posted_at+(row.hours+(row.hours===24?6:24))*HOUR;
    let status="not_observed",metrics:ReturnType<typeof snapshotMetrics>|null=null,next=this.now();
    if(next<deadline){
      try{
        const access=await this.credentials.access(row.account_id);
        let result:XRemotePost|null=null;
        try{result=await this.read(row.account_id,()=>this.api.post(access.token,row.x_id,true,next-+row.posted_at<30*DAY));}
        catch(error){
          if(!(error instanceof XRemoteError)||error.reason!=="permission")throw error;
          result=await this.read(row.account_id,()=>this.api.post(access.token,row.x_id,true,false));
        }
        if(result){
          metrics=snapshotMetrics(result);
          status=Object.values(metrics).every(value=>value===null)?"unavailable":metrics.urlClicks===null?"partial":"observed";
        }else status="missing";
      }catch(error){
        const reason=resultReason(error);
        status=reason==="missing"?"missing":reason==="permission"||reason==="auth"||reason==="RECONNECT"?"permission":
          reason==="credits"?"credits":"unavailable";
        next=Math.max(this.now()+30*60_000,error instanceof XRemoteError?error.retryAt??0:0);
        if(["communication","rate","REFRESHING"].includes(reason)&&row.attempts<2&&next<deadline)status="pending";
      }
    }
    const at=new Date(this.now());
    await this.pool.query("UPDATE theme_x.observations SET status=$4,metrics=$5,sampled_at=$6,elapsed_seconds=$7,next_check=$8,"+
      "attempts=attempts+1,claim_id=NULL,claim_until=NULL WHERE post_id=$1 AND hours=$2 AND claim_id=$3",
      [row.post_id,row.hours,claim,status,metrics,status==="pending"||status==="not_observed"?null:at,
        status==="pending"||status==="not_observed"?null:Math.floor((+at-+row.posted_at)/1000),new Date(next)]);
    return true;
  }
}
