import {afterAll,beforeAll,describe,expect,it} from "vitest";
import {createServer,type IncomingMessage,type ServerResponse} from "node:http";
import {Buffer} from "node:buffer";
import {randomUUID} from "node:crypto";
import {Pool} from "pg";
import {migrateMemberDatabase} from "../lib/server/member/migrate";
import {compose,hash,themeXLink,type XMutation,type XProposal} from "../lib/server/theme-x-contract";
import {ThemeXAPI,ThemeXCredentials,type OAuthConfig} from "../lib/server/theme-x-api";
import {ThemeXStore} from "../lib/server/theme-x-store";
import {ThemeXWorker,snapshotMetrics} from "../lib/server/theme-x-worker";
import type {ThemeXVerifier} from "../lib/server/theme-x-publication";
import {publicVideoStates} from "../lib/server/theme-media-youtube";

const dsn=process.env.PLUNODE_X_TEST_DB;
const env="beta";
const account="11693197799442432001",other="11693197799442432002";
const channel="UC"+"a".repeat(22);
const config:OAuthConfig={clientId:"mock-client",clientSecret:"mock-secret",key:Buffer.alloc(32,8),
  callback:"https://graph-beta.isinxnisi.com/api/site-operations/theme-x/callback"};
const date=()=>new Date();
const proposal=(i:number):XProposal=>({
  themeId:"theme:test-"+i,themeRevision:1,title:"テーマ "+i,language:"ja",videoLanguage:"ja",videoId:"abcdefghijk",channelId:channel,
  body:"."+"あいうえおかきくけこ".slice(i,i+2)+" "+String(i),fact:"根拠 "+i,
  evidence:[{recordId:"record:test-"+i,recordRevision:1,sourceId:"source:test-"+i,sourceRevision:1,
    url:"https://example.org/"+i,locator:"第1節",excerpt:"根拠の原文 "+i}],
  linkKind:"theme",generation:{model:"gpt-6.2-sol",effort:"medium",instruction:"theme-x-v1",inputHash:hash("test"),output:"{}",usage:{input_tokens:37}},
});
const cmd=(i:number)=>({action:"enqueue",accountId:account,operationId:randomUUID(),proposal:proposal(i)} as const);
function published(p:XProposal){
  const ref=p.evidence[0];
  return {theme:{id:p.themeId,revision:p.themeRevision},records:[{record:{id:ref.recordId,revision:ref.recordRevision,content:{evidence:[
    {stance:"support",source:{id:ref.sourceId,revision:ref.sourceRevision},locator:ref.locator,excerpt:ref.excerpt}]}},
    sources:[{id:ref.sourceId,revision:ref.sourceRevision,content:{url:ref.url}}]}]} as never;
}
function emit(res:ServerResponse,status:number,value:unknown){
  res.writeHead(status,{"content-type":"application/json"});res.end(JSON.stringify(value));
}

it("uses X weighting for Japanese, emoji sequences, NFC and the fixed link",()=>{
  const link=themeXLink(env,proposal(1),"theme");
  expect(link).toContain("/t/theme%3Atest-1?krev=1");
  expect(compose("あ".repeat(127)+"a",link)).toMatchObject({length:280,valid:true});
  expect(compose("あ".repeat(128),link)).toMatchObject({length:281,valid:false});
  expect(compose("👨‍👩‍👧‍👦",link).length).toBe(27);
  expect(compose("café",link).length).toBe(compose("cafe\u0301",link).length);
  expect(compose("本文 https://example.org",link).valid).toBe(false);
});

it("distinguishes missing observations from genuine zeroes",()=>{
  expect(snapshotMetrics({id:"1",public_metrics:{like_count:0},non_public_metrics:{}})).toEqual({
    impressions:null,likes:0,reposts:null,replies:null,urlClicks:null,
  });
});
it("accepts only a processed public video in the configured channel",async()=>{
  const old=process.env.PLUNODE_YOUTUBE_CHANNEL_JA;
  process.env.PLUNODE_YOUTUBE_CHANNEL_JA=channel;
  try{
    const first={videoId:"abcdefghijk",channelId:channel,videoLanguage:"ja"} as const;
    const verify=async (privacy:string,status:string,actual=channel)=>
      (await publicVideoStates([first],async()=>new Map([[first.videoId,{id:first.videoId,snippet:{channelId:actual,title:"Video"},
        status:{privacyStatus:privacy,uploadStatus:status,embeddable:false},contentDetails:{duration:"PT60S"}}]])))[0].state;
    expect(await verify("private","processed")).toBe("ineligible");
    expect(await verify("unlisted","processed")).toBe("ineligible");
    expect(await verify("public","uploaded")).toBe("ineligible");
    expect(await verify("public","processed","wrong")).toBe("ineligible");
    expect(await verify("public","")).toBe("unknown");
    expect(await verify("public","processed")).toBe("public");
    expect((await publicVideoStates([first],async()=>new Map()))[0].state).toBe("ineligible");
  }finally{
    if(old===undefined)delete process.env.PLUNODE_YOUTUBE_CHANNEL_JA;
    else process.env.PLUNODE_YOUTUBE_CHANNEL_JA=old;
  }
});

describe.skipIf(!dsn)("X posting with isolated PostgreSQL and mock X over HTTP",()=>{
  const pool=new Pool({connectionString:dsn});
  let sendCalls=0,refreshCalls=0,accessId=account,failRefresh=false,loseResponse=false;
  let remote:Record<string,unknown>|null=null,verifierState:"public"|"ineligible"|"unknown"="public",allowTheme=true;
  let inCheck:(()=>Promise<void>)|null=null;
  async function handle(req:IncomingMessage,res:ServerResponse){
    const url=new URL(req.url!,"http://localhost");
    const parts=[];
    for await(const chunk of req)parts.push(chunk);
    const raw=Buffer.concat(parts).toString();
    if(url.pathname==="/2/oauth2/token"){
      expect(req.headers.authorization?.startsWith("Basic ")).toBe(true);
      if(new URLSearchParams(raw).get("grant_type")==="refresh_token"){
        refreshCalls++;
        await new Promise(resolve=>setTimeout(resolve,80));
        if(failRefresh){req.socket.destroy();return;}
      }
      return emit(res,200,{access_token:"mock-access",refresh_token:"mock-refresh-"+refreshCalls,
        scope:"tweet.read tweet.write users.read offline.access",expires_in:3600});
    }
    if(url.pathname==="/2/users/me")return emit(res,200,{data:{id:accessId,username:"mock_plunode"}});
    expect(req.headers.authorization).toBe("Bearer mock-access");
    if(req.method==="POST"&&url.pathname==="/2/tweets"){
      sendCalls++;
      const final=JSON.parse(raw).text as string;
      expect(Object.keys(JSON.parse(raw))).toEqual(["text"]);
      const link=final.split("\n\n").at(-1)!;
      const id="1900488197789000000"+sendCalls;
      remote={id,author_id:account,text:final.replace(link,"https://t.co/mock"),created_at:date().toISOString(),
        entities:{urls:[{url:"https://t.co/mock",expanded_url:link}]}};
      if(loseResponse){req.socket.destroy();return;}
      return emit(res,201,{data:{id}});
    }
    if(url.pathname.endsWith("/tweets"))return emit(res,200,{data:remote?[remote]:[],meta:{result_count:remote?1:0}});
    return emit(res,200,{data:{...remote,public_metrics:{impression_count:0,like_count:0,retweet_count:0,reply_count:0}}});
  }
  const server=createServer((req,res)=>{void handle(req,res).catch(()=>res.destroy());});
  const api=new ThemeXAPI((url,init)=>{
    const path=new URL(String(url));
    const port=(server.address() as {port:number}).port;
    expect(path.origin).toBe("https://api.x.com");
    return fetch("http://127.0.0.1:"+port+path.pathname+path.search,init);
  });
  const credentials=new ThemeXCredentials(pool,env,api,config);
  const verifier:ThemeXVerifier={async checkVideos(items,read,fresh){
    if(fresh&&inCheck){const hook=inCheck;inCheck=null;await hook();}
    return items.map(item=>({...item,state:verifierState}));
  },async theme(target){return allowTheme?published(proposal(Number(target.themeId.split("-").at(-1)))):null;}};
  const store=new ThemeXStore(pool,env,verifier), worker=new ThemeXWorker(pool,env,api,credentials,verifier);
  beforeAll(async()=>{
    if(!(await pool.query("SELECT current_database() AS db")).rows[0].db.startsWith("plunode_x_test_"))
      throw Error("An isolated plunode_x_test_ database is required");
    const stages=Array(40).fill(false);stages[0]=true;stages[1]=true;stages[39]=true;
    await migrateMemberDatabase(pool,...stages);
    await migrateMemberDatabase(pool,...stages);
    await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
  });
  afterAll(async()=>{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));await pool.end();});

  async function connect(id:string|null=null){
    const url=new URL(await credentials.begin("operator",id));
    expect(url.origin).toBe("https://x.com");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    const state=url.searchParams.get("state")!;
    await expect(credentials.finish("someone-else",state,"test")).rejects.toMatchObject({code:"OAUTH_STATE"});
    return {state,finish:()=>credentials.finish("operator",state,"test")};
  }
  async function mutate(command:Omit<XMutation,"operationId"> & Record<string,unknown>){
    return store.mutate({operationId:randomUUID(),...command} as XMutation);
  }
  const state=async(id:string)=>(await pool.query("SELECT * FROM theme_x.posts WHERE id=$1",[id])).rows[0];
  const setDue=(id:string)=>pool.query("UPDATE theme_x.posts SET scheduled_at=now()-interval '10 seconds',state='scheduled' WHERE id=$1",[id]);
  const pause=(paused:boolean)=>mutate({action:"pause",accountId:account,paused});
  const queued=async(i:number)=>{
    const result=await store.mutate(cmd(i));
    await setDue(result.postId);
    return result.postId as string;
  };

  it("connects with one-use state, preserves identity on reconnect and rotates tokens once",async()=>{
    const initial=await connect();
    await expect(initial.finish()).resolves.toMatchObject({id:account});
    await expect(initial.finish()).rejects.toMatchObject({code:"OAUTH_STATE"});
    accessId=other;
    await expect((await connect(account)).finish()).rejects.toMatchObject({code:"ACCOUNT_MISMATCH"});
    accessId=account;
    await pool.query("UPDATE theme_x.credentials SET expires_at=now()");
    const access=await Promise.allSettled([credentials.access(account),credentials.access(account)]);
    expect(access.filter(r=>r.status==="fulfilled")).toHaveLength(1);
    expect(refreshCalls).toBe(1);
    expect((await pool.query("SELECT ciphertext FROM theme_x.credentials")).rows[0].ciphertext).not.toContain("mock-refresh");
    await pool.query("UPDATE theme_x.credentials SET expires_at=now()");
    failRefresh=true;
    await expect(credentials.access(account)).rejects.toMatchObject({code:"RECONNECT"});
    await expect(credentials.access(account)).rejects.toMatchObject({code:"RECONNECT"});
    expect(refreshCalls).toBe(2);
    failRefresh=false;
    await (await connect(account)).finish();
    await pool.query("UPDATE theme_x.accounts SET mode='auto',paused=false,settings=settings||'{\"intervalMinutes\":30,\"daily\":8,\"budgetCents\":5000}'");
  });

  it("replays a lost receipt, rejects conflicting content and sends once with the PC absent",async()=>{
    const request=cmd(1);
    const [first,replay]=await Promise.all([store.mutate(request),store.mutate(request)]);
    expect(first).toEqual(replay);
    expect(first.state).toBe("scheduled");
    await expect(store.mutate({...request,proposal:{...request.proposal,body:"別の本文"}})).rejects.toMatchObject({code:"OPERATION_CONFLICT"});
    await setDue(first.postId);
    await Promise.all([worker.sendOnce(),new ThemeXWorker(pool,env,api,credentials,verifier).sendOnce()]);
    const saved=await state(first.postId);
    expect(saved.state).toBe("posted");
    expect(saved.x_id).toBe("19004881977890000001");
    expect((await pool.query("SELECT http_status FROM theme_x.attempts WHERE post_id=$1",[first.postId])).rows[0].http_status).toBe(201);
    expect(sendCalls).toBe(1);
    await expect(store.mutate({...cmd(9),proposal:{...proposal(1),themeRevision:2}})).rejects.toMatchObject({code:"DUPLICATE"});
    await pool.query("UPDATE theme_x.observations SET next_check=now() WHERE post_id=$1 AND hours=24",[first.postId]);
    await worker.metricsOnce();
    expect((await pool.query("SELECT status,metrics FROM theme_x.observations WHERE post_id=$1 AND hours=24",[first.postId])).rows[0])
      .toMatchObject({status:"partial",metrics:{impressions:0,urlClicks:null}});
    await pool.query("UPDATE theme_x.attempts SET started_at=now()-interval '40 minutes'");
  });

  it("rechecks publication and serialized edits, cancellation and pause before sending",async()=>{
    const invalid=await queued(2);
    verifierState="ineligible";
    await worker.sendOnce();
    expect(await state(invalid)).toMatchObject({state:"blocked",reason:"VIDEO_INELIGIBLE"});
    verifierState="public";
    const takenDown=await queued(3);
    allowTheme=false;
    await worker.sendOnce();
    expect(await state(takenDown)).toMatchObject({state:"blocked",reason:"THEME_UNPUBLISHED"});
    allowTheme=true;
    const changing=await queued(4);
    inCheck=async()=>{
      const {version}=await state(changing);
      await mutate({action:"edit",accountId:account,postId:changing,version,body:"本文の新しい版"});
    };
    await worker.sendOnce();
    expect(await state(changing)).toMatchObject({body:"本文の新しい版"});
    await setDue(changing);
    inCheck=async()=>{
      const {version}=await state(changing);
      await mutate({action:"cancel",accountId:account,postId:changing,version});
    };
    await worker.sendOnce();
    expect(await state(changing)).toMatchObject({state:"cancelled"});
    const pausing=await queued(5);
    inCheck=async()=>{await pause(true);};
    await worker.sendOnce();
    expect(await state(pausing)).toMatchObject({state:"scheduled",reason:"paused"});
    expect(sendCalls).toBe(1);
    await pause(false);
    expect(await state(pausing)).toMatchObject({state:"expired"});
  });

  it("reconciles a lost X response and a sending lease without a new POST",async()=>{
    const pending=await queued(6);
    loseResponse=true;
    await worker.sendOnce();
    loseResponse=false;
    expect(await state(pending)).toMatchObject({state:"uncertain"});
    await pool.query("UPDATE theme_x.posts SET state='sending',lease_until=now()-interval '5 minutes' WHERE id=$1",[pending]);
    await worker.expireLeases();
    expect((await state(pending)).state).toBe("uncertain");
    await worker.sendOnce();
    expect(sendCalls).toBe(2);
    await pool.query("UPDATE theme_x.attempts SET started_at=now()-interval '15 seconds' WHERE post_id=$1",[pending]);
    // Move the mock timeline timestamp inside the elapsed query interval.
    remote!.created_at=new Date(Date.now()-5000).toISOString();
    await worker.reconcileOnce();
    expect(await state(pending)).toMatchObject({state:"posted",x_id:"19004881977890000002"});
    expect((await pool.query("SELECT http_status FROM theme_x.attempts WHERE post_id=$1",[pending])).rows[0].http_status).toBeNull();
    expect(sendCalls).toBe(2);
  });

  it("applies the environment-wide stop before sending and preserves per-account stops",async()=>{
    const pending=await queued(9);
    await pool.query("INSERT INTO theme_x.accounts(environment,id,username) VALUES($1,$2,'isolated_second')",[env,other]);
    inCheck=async()=>{await store.mutate({action:"global-pause",operationId:randomUUID(),paused:true});};
    await worker.sendOnce();
    expect(await state(pending)).toMatchObject({state:"scheduled",reason:"paused"});
    expect(await worker.sendOnce()).toBe(false);
    await store.mutate({action:"global-pause",operationId:randomUUID(),paused:false});
    expect(await state(pending)).toMatchObject({state:"expired"});
    const accounts=(await pool.query("SELECT id,paused FROM theme_x.accounts ORDER BY id")).rows;
    expect(accounts).toEqual([{id:account,paused:false},{id:other,paused:true}]);
    expect(sendCalls).toBe(2);
  });

  it("expires past slots and enforces the account budget before any additional X request",async()=>{
    const budget=await queued(7);
    await pool.query("UPDATE theme_x.accounts SET settings=settings||'{\"budgetCents\":20}'");
    await worker.sendOnce();
    expect(await state(budget)).toMatchObject({state:"blocked",reason:"limit"});
    const past=await queued(8);
    await pool.query("UPDATE theme_x.posts SET scheduled_at=now()-interval '3 hours' WHERE id=$1",[past]);
    await worker.expireLeases();
    expect(await state(past)).toMatchObject({state:"expired"});
    expect(sendCalls).toBe(2);
  });
});
