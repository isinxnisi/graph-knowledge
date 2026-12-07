import {createHash,timingSafeEqual} from "node:crypto";
import {memberRuntime} from "./member/runtime";
import {assertMemberOrigin,memberInput,MemberError} from "./member/http";
import {themeOperator} from "./theme-operator-preview";
import {knowledgeReadGuard} from "./knowledge-read-runtime";
import {compose,themeXLink,xCommand,themeId,xId,X_ORIGINS,XProblem,type XEnvironment} from "./theme-x-contract";
import {BUFFER_FREE_QUEUE,BUFFER_FREE_REQUESTS,BUFFER_REQUEST_LIMIT,BUFFER_LIMIT_URL,BufferError,ThemeBufferAPI,
  bufferConfigs,readTargets,verifiedTarget} from "./theme-x-api";
import {postgresTransaction} from "./postgres-transaction";
import {setGlobalPause,ThemeXStore,type Account,type Post} from "./theme-x-store";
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
  if(e instanceof MemberError){
    const message=e.code==="INVALID_ARGUMENT"?"VPSがX投稿の入力形式を受け付けませんでした。制作室とVPSの対応版を確認してください。":
      e.code==="BODY_TOO_LARGE"?"X投稿の入力がVPSの容量上限を超えました。":
      "VPSがX投稿の操作を受け付けませんでした。";
    return json({error:message,code:e.code},e.status);
  }
  if(e instanceof BufferError)return json({error:"Bufferの認証、投稿先または利用枠を確認してください。",code:e.reason},409);
  if(e&&typeof e==="object"&&"status" in e&&[401,403,404].includes(Number(e.status)))return json({error:"アクセスできません。"},404);
  return json({error:"X投稿の状態を取得できません。サーバーの接続・移行状態を確認してください。",code:"UNAVAILABLE"},503);
}
function status(row:Post){
  const candidate=new URL(row.link);
  const shareCode=candidate.origin===X_ORIGINS[row.environment]&&/^\/s\/[A-Za-z0-9_-]{12}$/.test(candidate.pathname)?candidate.pathname.slice(3):null;
  return {...row,...compose(row.body,row.link),shareCode,themeUrl:shareCode?themeXLink(row.environment,{themeId:row.theme_id,themeRevision:row.theme_revision,language:row.language,videoId:row.video_id},"theme"):null,xUrl:row.published_url??(row.x_id?"https://x.com/i/web/status/"+row.x_id:null)};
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
      const store=new ThemeXStore(pool,env,publicThemeXVerifier(env));
      if(cmd.action==="preview-adopted-schedule")return json(await store.previewAdoptedSchedule(cmd.accountId));
      return json(await store.mutate(cmd,async()=>{
        const enabling=cmd.action==="settings"&&cmd.mode==="auto"||cmd.action==="pause"&&!cmd.paused;
        if((enabling||cmd.action==="enqueue"||cmd.action==="schedule-adopted"||cmd.action==="schedule"&&cmd.scheduledAt)&&"accountId" in cmd){
          const target=(await readTargets(pool,env)).find(item=>item.account_id===cmd.accountId);
          if(!bufferConfigs(env).some(destination=>verifiedTarget(destination,target)))
            throw new XProblem(409,"BUFFER_CONFIG","運営画面でこのアカウントのBuffer投稿先を確認してください。");
        }
      }));
    }
    const q=new URL(request.url).searchParams;
    const accountKey=q.get("accountId"),themeKey=q.get("themeId");
    const accountId=accountKey?xId.parse(accountKey):null;
    const theme=themeKey?themeId.parse(themeKey):null;
    const revisionPost=q.get("postVersions");
    if(revisionPost!==null){
      const before=q.get("beforeVersion")||"2147483648";
      if(!accountId||!(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(revisionPost))||
        !/^\d{1,10}$/.test(before)||Number(before)<1||Number(before)>2147483648)
        throw new XProblem(400,"INPUT","版履歴の対象を確認してください。");
      const {rows}=await pool.query<{version:number;body:string;saved_at:Date}>(
        "SELECT r.version,r.body,r.saved_at FROM theme_x.text_revisions r JOIN theme_x.posts p ON p.id=r.post_id "+
        "WHERE p.environment=$1 AND p.account_id=$2 AND p.id=$3 AND r.version<$4::bigint ORDER BY r.version DESC LIMIT 21",
        [env,accountId,revisionPost,before]);
      const versions=rows.slice(0,20);
      return json({versions,beforeVersion:rows.length>20?versions.at(-1)?.version:null});
    }
    if(q.has("history")){
      const language=q.get("language");
      if(language!==null&&language!=="ja"&&language!=="en")throw new XProblem(400,"INPUT","投稿言語を確認してください。");
      const {rows}=await pool.query("SELECT state,theme_id,language,fact,body,evidence FROM theme_x.posts WHERE environment=$1 AND theme_id=$2 "+
        "AND ($3::text IS NULL OR language=$3) AND "+
        "(state IN ('draft','scheduled','checking','sending','uncertain','accepted','posted') OR buffer_id IS NOT NULL OR reason='replaced') "+
        "ORDER BY created_at DESC LIMIT 80",[env,theme,language]);
      return json({history:rows});
    }
    const targets=await readTargets(pool,env);
    const configs=(()=>{try{return bufferConfigs(env);}catch{return [];}})();
    const destinations=configs.map(item=>{
      const saved=targets.find(target=>verifiedTarget(item,target));
      return {channelId:item.channelId,handle:item.handle,language:item.language??null,accountId:saved?.account_id??null};
    });
    const {rows:accounts}=await pool.query<Account>("SELECT a.*,q.reserved,q.next_post_at FROM theme_x.accounts a "+
      "CROSS JOIN LATERAL (SELECT count(*)::int AS reserved,min(scheduled_at) AS next_post_at FROM theme_x.posts "+
      "WHERE environment=a.environment AND account_id=a.id AND state IN ('scheduled','checking') AND scheduled_at>now()) q "+
      "WHERE a.environment=$1 ORDER BY a.username,a.id",[env]);
    for(const item of accounts){
      item.buffer_ready=destinations.some(destination=>destination.accountId===item.id);
      item.buffer_language=targets.find(target=>target.account_id===item.id)?.language??null;
    }
    const account=accounts.find(item=>item.id===accountId)??accounts.find(item=>item.buffer_ready&&item.buffer_language==="ja")??
      accounts.find(item=>item.buffer_ready)??accounts[0];
    const target=targets.find(item=>item.account_id===account?.id)??null;
    const ready=Boolean(account?.buffer_ready);
    const health=(await pool.query("SELECT checked_at,problem FROM theme_x.worker_status WHERE environment=$1",[env])).rows[0]??null;
    const globalPaused=Boolean((await pool.query("SELECT paused FROM theme_x.control WHERE environment=$1",[env])).rows[0]?.paused);
    const {rows:gates}=await pool.query("SELECT buffer_channel_id,problem,retry_at,remaining,updated_at "+
      "FROM theme_x.buffer_gate WHERE environment=$1 AND buffer_channel_id IN ('',$2)",[env,target?.buffer_channel_id??""]);
    const shared=gates.find(gate=>!gate.buffer_channel_id&&gate.retry_at&&+gate.retry_at>Date.now());
    const gate=shared??gates.find(item=>item.buffer_channel_id)??null;
    const usage=(await pool.query("SELECT coalesce(sum(reads),0)::int AS reads,coalesce(sum(writes),0)::int AS writes "+
      "FROM theme_x.buffer_usage WHERE environment=$1 AND day>=(now() AT TIME ZONE 'Asia/Tokyo')::date-30",[env])).rows[0];
    const base={environment:env,adoptionEnabled:true,adoptedScheduleEnabled:true,postVersionsEnabled:true,globalPaused,accounts,account:account??null,health,syncedAt:new Date(),operatorUrl:config.origin+"/operations/x-posts",
      buffer:{target,destinations,ready,gate,usage,requestLimit:BUFFER_REQUEST_LIMIT,freeRequests:BUFFER_FREE_REQUESTS,
        freeQueue:BUFFER_FREE_QUEUE,url:BUFFER_LIMIT_URL}};
    if(!account)return json({...base,posts:[],excluded:[],schedule:[],inventory:[],more:false});
    const select=q.get("tab"),conditions=select==="draft"?"state='draft' AND adopted_at IS NULL":
      select==="adopted"?"state='draft' AND adopted_at IS NOT NULL":select==="posted"?"state='posted'":
      select==="issues"?"state IN ('uncertain','blocked','expired','cancelled') OR (state='accepted' AND reason IS NOT NULL)":
        "state IN ('scheduled','checking','sending','accepted')";
    const offset=Math.min(100_000,Math.max(0,Number(q.get("offset"))||0));
    const params=[env,account.id];
    const [list,exclusions,schedule,inventory,history,drafts]=await Promise.all([
      pool.query<Post>("SELECT * FROM theme_x.posts WHERE environment=$1 AND account_id=$2 AND ($3::text IS NULL OR theme_id=$3) AND ("+conditions+
        ") ORDER BY CASE WHEN state IN ('scheduled','checking','sending','accepted') THEN scheduled_at END,updated_at DESC,id LIMIT 31 OFFSET $4",[...params,theme,Math.trunc(offset)]),
      pool.query("SELECT theme_id FROM theme_x.exclusions WHERE environment=$1 AND account_id=$2",params),
      pool.query<Post>("SELECT * FROM theme_x.posts WHERE environment=$1 AND account_id=$2 AND state IN ('scheduled','checking','sending','accepted') "+
        "ORDER BY scheduled_at LIMIT 120",params),
      pool.query("SELECT theme_id,count(*)::int AS count,max(created_at) AS last FROM theme_x.posts WHERE environment=$1 AND account_id=$2 "+
        "AND (state IN ('draft','scheduled','checking','sending','accepted','posted','uncertain') OR buffer_id IS NOT NULL) GROUP BY theme_id",params),
      pool.query("SELECT count(*)::int AS direct_attempts,coalesce(sum(a.estimated_cents),0)::int AS direct_estimated_cents "+
        "FROM theme_x.attempts a JOIN theme_x.posts p ON p.id=a.post_id WHERE p.environment=$1 AND p.account_id=$2 AND a.provider='direct'",params),
      pool.query("SELECT count(*) FILTER (WHERE adopted_at IS NULL)::int AS count,"+
        "count(*) FILTER (WHERE adopted_at IS NOT NULL)::int AS adopted,"+
        "count(*) FILTER (WHERE auto_schedule)::int AS automatic FROM theme_x.posts WHERE environment=$1 AND account_id=$2 AND state='draft'",params),
    ]);
    const ids=list.rows.slice(0,30).map(p=>p.id);
    const metrics=ids.length?(await pool.query("SELECT post_id,hours,sampled_at,elapsed_seconds,status,metrics,provider_updated_at "+
      "FROM theme_x.observations WHERE post_id=ANY($1::uuid[]) ORDER BY hours",[ids])).rows:[];
    const posts=list.rows.slice(0,30).map(row=>({...status(row),observations:metrics.filter(value=>value.post_id===row.id)}));
    return json({...base,posts,excluded:exclusions.rows.map(r=>r.theme_id),schedule:schedule.rows.map(status),inventory:inventory.rows,
      draftCount:drafts.rows[0].count,adoptedCount:drafts.rows[0].adopted,autoDraftCount:drafts.rows[0].automatic,legacyUsage:history.rows[0],more:list.rows.length>30});
  }catch(e){return error(e);}
}

export async function operatorXContext(requestHeaders:Headers){
  const {pool,config}=memberRuntime();
  const env=xEnvironment(config.origin);
  await themeOperator(requestHeaders);
  return {pool,config,env};
}
function go(origin:string,result:string){
  return new Response(null,{status:303,headers:{...headers,Location:origin+"/operations/x-posts?result="+result}});
}
export async function operatorXAction(request:Request){
  try{
    knowledgeReadGuard(request);
    const {pool,config,env}=await operatorXContext(request.headers);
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
    try{
      const configs=bufferConfigs(env);
      const selected=form.get("destination");
      const destination=configs.find(item=>item.channelId===selected)??(selected===null&&configs.length===1?configs[0]:undefined);
      if(!destination)return go(config.origin,"BUFFER_DESTINATION");
      await new ThemeBufferAPI(pool,env,destination).register();
      return go(config.origin,"connected");
    }catch(e){
      const reason=e instanceof BufferError?e.reason:"BUFFER_CONFIG";
      return go(config.origin,reason);
    }
  }catch(e){return error(e);}
}
