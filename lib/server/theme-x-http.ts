import {createHash,timingSafeEqual} from "node:crypto";
import {memberRuntime} from "./member/runtime";
import {assertMemberOrigin,memberInput,MemberError} from "./member/http";
import {themeOperator} from "./theme-operator-preview";
import {knowledgeReadGuard} from "./knowledge-read-runtime";
import {compose,themeXLink,xCommand,themeId,xId,X_ORIGINS,X_CALLBACK,X_PRICE_CENTS,X_PRICE_CHECKED,
  X_PRICE_URL,X_SCOPES,XProblem,type XEnvironment} from "./theme-x-contract";
import {ThemeXAPI,ThemeXCredentials,oauthConfig,XRemoteError} from "./theme-x-api";
import {postgresTransaction} from "./postgres-transaction";
import {setGlobalPause,ThemeXStore,type Account,type Post} from "./theme-x-store";
import {ThemeXWorker} from "./theme-x-worker";
import {publicThemeXVerifier} from "./theme-x-publication";
import {MediaProblem,publicVideoStates} from "./theme-media-youtube";

const headers={"Cache-Control":"private, no-store","Vary":"Cookie, Authorization","X-Content-Type-Options":"nosniff",
  "Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, nofollow"};
const json=(value:unknown,status=200)=>Response.json(value,{headers,status});
const digest=(value:string)=>createHash("sha256").update(value).digest();
export function xEnvironment(origin:string){
  if(process.env.SITE_OPERATIONS_ENABLED!=="1"||process.env.PLUNODE_X_ENABLED!=="1")
    throw new XProblem(404,"DISABLED","この環境のX投稿接続が有効になっていません。");
  const env=Object.keys(X_ORIGINS).find(key=>X_ORIGINS[key as XEnvironment]===origin) as XEnvironment|undefined;
  if(!env||env!==process.env.PLUNODE_X_ENVIRONMENT)throw new XProblem(503,"ENVIRONMENT","X投稿の接続環境を確認してください。");
  return env;
}
export function authorizeStudio(headers:Headers,env:XEnvironment){
  const authorization=headers.get("authorization"),key=process.env.PLUNODE_X_STUDIO_TOKEN;
  if(!key||key.length<32||headers.get("x-plunode-x-environment")!==env||!authorization||
    !timingSafeEqual(digest(authorization),digest("Bearer "+key)))throw new XProblem(403,"STUDIO_DENIED","制作室の環境とX投稿専用接続キーを確認してください。");
}
function error(e:unknown){
  if(e instanceof XProblem||e instanceof MediaProblem)return json({error:e.message,code:e.code},e.status);
  if(e instanceof MemberError)return json({error:"認証・送信元・入力内容を確認してください。",code:e.code},e.status);
  if(e instanceof XRemoteError)return json({error:"Xで結果を確認できません。接続と投稿IDを確認してください。",code:e.reason},409);
  if(e&&typeof e==="object"&&"status" in e&&[401,403,404].includes(Number(e.status)))return json({error:"アクセスできません。"},404);
  return json({error:"X投稿の状態を取得できません。サーバーの接続・移行状態を確認してください。",code:"UNAVAILABLE"},503);
}
function status(row:Post){
  return {...row,...compose(row.body,row.link),xUrl:row.x_id?"https://x.com/i/web/status/"+row.x_id:null};
}
export async function operateThemeX(request:Request){
  try{
    knowledgeReadGuard(request);
    const {pool,config}=memberRuntime(),env=xEnvironment(config.origin);
    authorizeStudio(request.headers,env);
    if(request.method==="POST"){
      const cmd=await memberInput(request,xCommand,55_000);
      if(cmd.action==="count")return json(compose(cmd.body,themeXLink(env,cmd,cmd.linkKind)));
      if(cmd.action==="video-check")return json({videos:await publicVideoStates(cmd.videos)});
      if(cmd.action==="settings"&&cmd.mode==="auto")oauthConfig(env);
      const verifier=publicThemeXVerifier(env);
      const store=new ThemeXStore(pool,env,verifier);
      if(cmd.action==="reconcile"){
        const api=new ThemeXAPI(), credentials=new ThemeXCredentials(pool,env,api,oauthConfig(env));
        const worker=new ThemeXWorker(pool,env,api,credentials,verifier);
        return json(await store.mutate(cmd,worker.lookup.bind(worker)));
      }
      return json(await store.mutate(cmd));
    }
    const q=new URL(request.url).searchParams;
    const accountKey=q.get("accountId"),themeKey=q.get("themeId");
    const accountId=accountKey?xId.parse(accountKey):null;
    const theme=themeKey?themeId.parse(themeKey):null;
    if(q.has("history")){
      const {rows}=await pool.query("SELECT state,theme_id,fact,body,evidence FROM theme_x.posts WHERE environment=$1 AND theme_id=$2 "+
        "AND (state IN ('draft','scheduled','checking','sending','uncertain','posted') OR reason='replaced') ORDER BY created_at DESC LIMIT 80",[env,theme]);
      return json({history:rows});
    }
    const {rows:accounts}=await pool.query<Account>("SELECT a.*,CASE WHEN c.refresh_until>now() THEN false ELSE coalesce(c.reconnect,true) END AS reconnect,"+
      "(c.refresh_until>now()) AS refreshing FROM theme_x.accounts a LEFT JOIN theme_x.credentials c ON c.environment=a.environment AND c.account_id=a.id "+
      "WHERE a.environment=$1 ORDER BY a.username,a.id",[env]);
    const account=accounts.find(item=>item.id===accountId)??accounts[0];
    const health=(await pool.query("SELECT checked_at,problem FROM theme_x.worker_status WHERE environment=$1",[env])).rows[0]??null;
    const globalPaused=Boolean((await pool.query("SELECT paused FROM theme_x.control WHERE environment=$1",[env])).rows[0]?.paused);
    const base={environment:env,globalPaused,accounts,account:account??null,health,syncedAt:new Date(),operatorUrl:config.origin+"/operations/x-posts",
      callback:config.origin+X_CALLBACK,scopes:X_SCOPES,pricing:{perPostCents:X_PRICE_CENTS,checkedAt:X_PRICE_CHECKED,url:X_PRICE_URL}};
    if(!account)return json({...base,posts:[],excluded:[],schedule:[],inventory:[],usage:null,cohorts:[],more:false});
    const select=q.get("tab"),conditions=select==="draft"?"state='draft'":select==="posted"?"state='posted'":
      select==="issues"?"state IN ('uncertain','blocked','expired','cancelled')":"state IN ('scheduled','checking','sending')";
    const offset=Math.min(100_000,Math.max(0,Number(q.get("offset"))||0));
    const params=[env,account.id];
    const [list,exclusions,schedule,inventory,usage,readUsage,cohorts]=await Promise.all([
      pool.query<Post>("SELECT * FROM theme_x.posts WHERE environment=$1 AND account_id=$2 AND ($3::text IS NULL OR theme_id=$3) AND "+conditions+
        " ORDER BY CASE WHEN state IN ('scheduled','checking','sending') THEN scheduled_at END,updated_at DESC,id LIMIT 31 OFFSET $4",[...params,theme,Math.trunc(offset)]),
      pool.query("SELECT theme_id FROM theme_x.exclusions WHERE environment=$1 AND account_id=$2",params),
      pool.query<Post>("SELECT * FROM theme_x.posts WHERE environment=$1 AND account_id=$2 AND state IN ('scheduled','checking','sending') "+
        "ORDER BY scheduled_at LIMIT 120",params),
      pool.query("SELECT theme_id,count(*)::int AS count,max(created_at) AS last FROM theme_x.posts WHERE environment=$1 AND account_id=$2 "+
        "AND state IN ('draft','scheduled','checking','sending','posted','uncertain') GROUP BY theme_id",params),
      pool.query("SELECT count(*)::int AS writes,coalesce(sum(estimated_cents),0)::int AS estimated_cents,"+
        "count(*) FILTER(WHERE result='posted')::int AS writes_confirmed FROM theme_x.attempts a JOIN theme_x.posts p ON p.id=a.post_id "+
        "WHERE p.environment=$1 AND p.account_id=$2 AND a.started_at>=date_trunc('month',now(),'Asia/Tokyo')",params),
      pool.query("SELECT coalesce(sum(requests),0)::int AS reads,coalesce(sum(successful),0)::int AS reads_confirmed FROM theme_x.api_reads "+
        "WHERE environment=$1 AND account_id=$2 AND day>=date_trunc('month',now() AT TIME ZONE 'Asia/Tokyo')::date",params),
      pool.query("WITH cohort AS (SELECT (p.posted_at AT TIME ZONE 'Asia/Tokyo')::date AS day,"+
        "(o.metrics->>'impressions')::integer AS impressions,"+
        "CASE WHEN o.metrics->>'likes' IS NOT NULL AND o.metrics->>'reposts' IS NOT NULL AND o.metrics->>'replies' IS NOT NULL "+
        "THEN (o.metrics->>'likes')::integer+(o.metrics->>'reposts')::integer+(o.metrics->>'replies')::integer END AS reactions "+
        "FROM theme_x.posts p LEFT JOIN theme_x.observations o ON o.post_id=p.id AND o.hours=24 "+
        "WHERE p.environment=$1 AND p.account_id=$2 AND p.state='posted' AND p.posted_at>now()-interval '45 days') "+
        "SELECT day::text,count(*)::int AS posts,count(impressions)::int AS observed,sum(impressions) AS impressions,count(reactions)::int AS reaction_samples,"+
        "avg(reactions)::float AS reaction_mean,percentile_cont(0.5) WITHIN GROUP(ORDER BY reactions) AS reaction_median FROM cohort GROUP BY day ORDER BY day DESC",params),
    ]);
    const ids=list.rows.slice(0,30).map(p=>p.id);
    const metrics=ids.length?(await pool.query("SELECT post_id,hours,sampled_at,elapsed_seconds,status,metrics FROM theme_x.observations WHERE post_id=ANY($1::uuid[]) ORDER BY hours",[ids])).rows:[];
    const posts=list.rows.slice(0,30).map(row=>({...status(row),observations:metrics.filter(value=>value.post_id===row.id)}));
    const draftCount=(await pool.query("SELECT count(*)::int AS count FROM theme_x.posts WHERE environment=$1 AND account_id=$2 AND state='draft'",params)).rows[0].count;
    return json({...base,posts,excluded:exclusions.rows.map(r=>r.theme_id),schedule:schedule.rows.map(status),inventory:inventory.rows,
      draftCount,usage:{...usage.rows[0],...readUsage.rows[0]},cohorts:cohorts.rows,more:list.rows.length>30});
  }catch(e){return error(e);}
}

export async function operatorXContext(requestHeaders:Headers){
  const {pool,config}=memberRuntime();
  const env=xEnvironment(config.origin),actor=await themeOperator(requestHeaders);
  return {pool,config,env,actor};
}
const back="/operations/x-posts";
function go(origin:string,result:string){
  return new Response(null,{status:303,headers:{...headers,Location:origin+back+"?result="+result}});
}
export async function operatorXAction(request:Request,callback=false){
  try{
    knowledgeReadGuard(request);
    const {pool,config,env,actor}=await operatorXContext(request.headers);
    if(!callback){
      assertMemberOrigin(request,config.origin);
      const size=Number(request.headers.get("content-length"));
      if(!size||size>4096||request.headers.get("content-type")?.split(";")[0]!=="application/x-www-form-urlencoded")
        throw new XProblem(400,"INPUT","運営画面から操作してください。");
      const form=await request.formData();
      if(form.get("action")==="global-pause"){
        await postgresTransaction(pool,c=>setGlobalPause(c,env,true));
        return go(config.origin,"global-paused");
      }
      if(form.get("action")==="pause"){
        const id=xId.parse(form.get("account"));
        const saved=await pool.query("UPDATE theme_x.accounts SET paused=true,version=version+1,updated_at=now() WHERE environment=$1 AND id=$2",[env,id]);
        return go(config.origin,saved.rowCount?"paused":"failed");
      }
      if(form.get("action")!=="connect")throw new XProblem(400,"INPUT","接続操作を確認してください。");
      const credentials=new ThemeXCredentials(pool,env,new ThemeXAPI(),oauthConfig(env));
      const account=form.get("account");
      return new Response(null,{status:303,headers:{...headers,Location:await credentials.begin(actor,account?xId.parse(account):null)}});
    }
    const q=new URL(request.url).searchParams,state=q.get("state")??"",code=q.get("code")??"";
    if(state.length>128||code.length>2048)return go(config.origin,"failed");
    try{
      const credentials=new ThemeXCredentials(pool,env,new ThemeXAPI(),oauthConfig(env));
      await credentials.finish(actor,state,code);
      return go(config.origin,"connected");
    }catch(e){return go(config.origin,e instanceof XProblem&&e.code==="ACCOUNT_MISMATCH"?"mismatch":"failed");}
  }catch(e){return error(e);}
}
