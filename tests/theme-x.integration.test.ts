import {vi,afterAll,beforeAll,describe,expect,it} from "vitest";
import {createServer,type IncomingMessage,type ServerResponse} from "node:http";
import {Buffer} from "node:buffer";
import {randomUUID} from "node:crypto";
import {readFile} from "node:fs/promises";
import {Pool} from "pg";
import {migrateMemberDatabase} from "../lib/server/member/migrate";
import {canonical,compose,hash,themeXLink,xCommand,type XMutation,type XProposal} from "../lib/server/theme-x-contract";
import {bufferConfigs,ThemeBufferAPI,type BufferConfig,type BufferPost} from "../lib/server/theme-x-api";
import {fixedThemeUrl,themeShareTarget} from "../lib/server/theme-share";
import {saveThemeOgpSetting} from "../lib/server/theme-ogp-settings";
import {ThemeXStore} from "../lib/server/theme-x-store";
import {ThemeXWorker} from "../lib/server/theme-x-worker";
import type {ThemeXVerifier} from "../lib/server/theme-x-publication";
import {publicVideoStates} from "../lib/server/theme-media-youtube";
import {operateThemeX} from "../lib/server/theme-x-http";
import {memberRuntime} from "../lib/server/member/runtime";

vi.mock("server-only",()=>({}));
vi.mock("../lib/server/member/runtime",()=>({memberRuntime:vi.fn()}));
vi.mock("../lib/server/knowledge-read-runtime",()=>({knowledgeReadGuard:vi.fn()}));
const dsn=process.env.PLUNODE_X_TEST_DB;
const env="beta";
const account="11693197799442432001",other="11693197799442432002";
const channel="UC"+"a".repeat(22);
const config:BufferConfig={key:"isolated-buffer-key",organizationId:"mock-org",channelId:"mock-channel",handle:"Plunode"};
const english:BufferConfig={...config,channelId:"mock-english",handle:"PlunodeOffical",language:"en"};
const proposal=(i:number):XProposal=>({
  themeId:"theme:test-"+i,themeRevision:1,title:"テーマ "+i,language:"ja",videoLanguage:"ja",videoId:"abcdefghijk",channelId:channel,
  body:"."+"あいうえおかきくけこ".slice(i,i+2)+" "+String(i),fact:"根拠 "+i,
  evidence:[{recordId:"record:test-"+i,recordRevision:1,sourceId:"source:test-"+i,sourceRevision:1,
    url:"https://example.org/"+i,locator:"第1節",excerpt:"根拠の原文 "+i}],
  linkKind:"theme",generation:{model:"gpt-6.2-sol",effort:"medium",instruction:"theme-x-v1",inputHash:hash("test"),output:"{}",usage:{input_tokens:37}},
});
const variantTheme="theme:editorial-variants";
const variants=[
  {...proposal(21),themeId:variantTheme,title:"道具が変えた暮らし",body:"街の改札は、磁気の帯を読み取るようになった。",fact:"改札の磁気読み取り"},
  {...proposal(22),themeId:variantTheme,title:"道具が変えた暮らし",body:"紙の海図を広げなくても、船の位置が見える。",fact:"海図と測位"},
  {...proposal(23),themeId:variantTheme,title:"道具が変えた暮らし",body:"夜空の流星を離れた場所から同じ時刻に記録した。",fact:"流星の同時観測"},
];
const cmd=(i:number)=>({action:"enqueue",accountId:account,operationId:randomUUID(),proposal:proposal(i)} as const);
function published(p:XProposal){
  const ref=p.evidence[0];
  return {theme:{id:p.themeId,revision:p.themeRevision},records:[{record:{id:ref.recordId,revision:ref.recordRevision,content:{evidence:[
    {stance:"support",source:{id:ref.sourceId,revision:ref.sourceRevision},locator:ref.locator,excerpt:ref.excerpt}]}},
    sources:[{id:ref.sourceId,revision:ref.sourceRevision,content:{url:ref.url}}]}]};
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

it("accepts historical and current generation records with the supported models and effort",()=>{
  const previous=cmd(1);
  expect(xCommand.parse(previous)).toEqual(previous);
  const claude={...previous,proposal:{...previous.proposal,generation:{
    ...previous.proposal.generation,model:"claude-sonnet-5-5",instruction:"theme-x-v4",effort:"high"}}};
  expect(xCommand.parse(claude)).toEqual(claude);
  expect(xCommand.safeParse({...claude,proposal:{...claude.proposal,generation:{
    ...claude.proposal.generation,model:"claude-opus-4-8"}}}).success).toBe(false);
  for(const model of ["gpt-6.2-sol","gpt-6.2-astra"]){
    for(const effort of ["low","medium","high","xhigh","max","ultra"]){
      for(const instruction of ["theme-x-v2","theme-x-v3"]){
        const request={...previous,proposal:{...previous.proposal,generation:{
          ...previous.proposal.generation,model,effort,instruction,
        }}};
        expect(xCommand.parse(request)).toEqual(request);
      }
    }
  }
  for(const generation of [
    {...previous.proposal.generation,effort:"high"},
    {...previous.proposal.generation,instruction:"theme-x-v2",model:"other-model"},
    {...previous.proposal.generation,instruction:"theme-x-v3",effort:"unknown"},
    {...previous.proposal.generation,instruction:"theme-x-v4"},
  ]){
    expect(xCommand.safeParse({...previous,proposal:{...previous.proposal,generation}}).success).toBe(false);
  }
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


describe.skipIf(!dsn)("Buffer delivery with isolated PostgreSQL",()=>{
  const pool=new Pool({connectionString:dsn});
  const posts=new Map<string,BufferPost>();
  let writes=0,deletes=0,disconnected=false,serviceId=account;
  let sendError:"lost"|"graphql"|"rejected"|"rate"|null=null,metricsMode:"zero"|"empty"|"permission"="zero";
  let deleteLost=false;
  let verifierState:"public"|"ineligible"|"unknown"="public",allowTheme=true;
  let inCheck:(()=>Promise<void>)|null=null,englishDescriptionAvailable=true;
  const legacy=cmd(31);
  const legacyReceipt={ok:true,postId:randomUUID(),state:"scheduled",scheduledAt:null};
  const directUnknown=randomUUID(),directPosted=randomUUID(),directSending=randomUUID();
  async function handle(req:IncomingMessage,res:ServerResponse){
    const chunks=[];
    for await(const chunk of req)chunks.push(chunk);
    const {query,variables}=JSON.parse(Buffer.concat(chunks).toString());
    expect(req.url).toBe("/");
    expect(req.headers.authorization).toBe("Bearer "+config.key);
    if(query.startsWith("query Destination")){
      return emit(res,200,{data:{account:{organizations:[{id:config.organizationId,name:"Mock"}]},
        channels:[{id:config.channelId,organizationId:config.organizationId,name:"Plunode",service:"twitter",serviceId,
          allowedActions:["scheduleUpdates"],isDisconnected:disconnected,isLocked:false,isQueuePaused:false},
          {id:english.channelId,organizationId:english.organizationId,name:english.handle,service:"twitter",serviceId:other,
            allowedActions:["scheduleUpdates"],isDisconnected:false,isLocked:false,isQueuePaused:false}]}});
    }
    if(query.includes("createPost(")){
      expect([config.channelId,english.channelId]).toContain(variables.input.channelId);
      expect(variables.input).toMatchObject({mode:"shareNow",schedulingType:"automatic",assets:[],needsApproval:false});
      expect(variables.input.dueAt).toBeUndefined();
      writes++;
      if(sendError==="rate"){
        res.setHeader("Retry-After","120");
        return emit(res,429,{errors:[{extensions:{code:"RATE_LIMITED"}}]});
      }
      if(sendError==="rejected")return emit(res,200,{data:{createPost:{__typename:"LimitReachedError",message:"Queue limit"}}});
      if(sendError==="graphql")return emit(res,200,{errors:[{extensions:{code:"INTERNAL_SERVER_ERROR"}}]});
      const id="buffer-post-"+writes;
      const post:BufferPost={id,channelId:variables.input.channelId,status:"scheduled",text:variables.input.text,
        createdAt:new Date().toISOString(),sentAt:null,externalLink:null,shareMode:"shareNow",schedulingType:"automatic",allowedActions:["deletePost"]};
      posts.set(id,post);
      if(sendError==="lost"){req.socket.destroy();return;}
      return emit(res,200,{data:{createPost:{__typename:"PostActionSuccess",post}}});
    }
    if(query.includes("deletePost(")){
      deletes++;
      const id=variables.input.id;
      expect(posts.get(id)?.allowedActions).toContain("deletePost");
      posts.delete(id);
      if(deleteLost){req.socket.destroy();return;}
      return emit(res,200,{data:{deletePost:{__typename:"DeletePostSuccess",id}}});
    }
    if(query.startsWith("query Find")){
      expect(variables.input.organizationId).toBe(config.organizationId);
      const channels=variables.input.filter.channelIds;
      expect(channels).toHaveLength(1);
      return emit(res,200,{data:{posts:{pageInfo:{hasNextPage:false},edges:[...posts.values()]
        .filter(node=>channels.includes(node.channelId)).map(node=>({node}))}}});
    }
    if(query.startsWith("query Metrics")){
      const data=Object.fromEntries(Object.entries(variables as Record<string,{id:string}>).map(([alias,{id}])=>[alias,{
        id,channelId:config.channelId,metrics:metricsMode==="zero"?[{type:"impressions",name:"Impressions",value:0,unit:"count"}]:[],
        metricsUpdatedAt:new Date().toISOString(),
      }]));
      if(metricsMode==="permission")return emit(res,200,{data:null,errors:[{path:["p0","metrics"],extensions:{code:"FORBIDDEN"}}]});
      return emit(res,200,{data});
    }
    if(query.startsWith("query Result")){
      const post=posts.get(variables.input.id);
      return emit(res,200,post?{data:{post}}:{errors:[{extensions:{code:"NOT_FOUND"}}]});
    }
    throw Error("Unexpected operation");
  }
  const server=createServer((req,res)=>{void handle(req,res).catch(()=>res.destroy());});
  const fetcher:typeof fetch=(url,init)=>{
    expect(String(url)).toBe("https://api.buffer.com");
    const port=(server.address() as {port:number}).port;
    return fetch("http://127.0.0.1:"+port,init);
  };
  const api=new ThemeBufferAPI(pool,env,config,fetcher);
  const verifier:ThemeXVerifier={async checkVideos(items,read,fresh){
    if(fresh&&inCheck){const hook=inCheck;inCheck=null;await hook();}
    return items.map(item=>({...item,state:verifierState}));
  },async theme(target){
    if(!allowTheme)return null;
    if(target.themeId===variantTheme){
      return {...published(variants[0]),records:variants.flatMap(item=>published(item).records)} as never;
    }
    const read=published(proposal(Number(target.themeId.split("-").at(-1))));
    if(target.language==="ja")return read as never;
    const languageTag={tag:englishDescriptionAvailable?"en":"ja"};
    return {...read,theme:{...read.theme,content:{
      title:"A published title",description:"A theme introduction",textLanguages:{title:{tag:"en"},description:languageTag},
    }},snapshot:{records:[]}} as never;
  }};
  const store=new ThemeXStore(pool,env,verifier),worker=new ThemeXWorker(pool,env,api,verifier);
  const stage=Array(41).fill(false);stage[0]=true;stage[1]=true;
  beforeAll(async()=>{
    if(!(await pool.query("SELECT current_database() AS db")).rows[0].db.startsWith("plunode_x_test_"))
      throw Error("An isolated plunode_x_test_ database is required");
    await migrateMemberDatabase(pool,...stage);
    for(const name of ["054-theme-x-posts.sql","055-theme-x-global-control.sql"]){
      const sql=await readFile(new URL("../db/member/"+name,import.meta.url),"utf8");
      await pool.query(sql);
      await pool.query("INSERT INTO member_migration(name,checksum) VALUES($1,$2)",[name,hash(sql)]);
    }
    await pool.query("INSERT INTO theme_x.accounts(environment,id,username) VALUES($1,$2,'Plunode')",[env,account]);
    for(const [id,state,xid,when] of [
      [legacyReceipt.postId,"scheduled",null,"2 days"],[directUnknown,"uncertain",null,"-2 days"],
      [directPosted,"posted","1357924680","-3 days"],[directSending,"sending",null,"-4 days"],
    ]){
      await pool.query("INSERT INTO theme_x.posts(id,environment,account_id,state,theme_id,theme_revision,title,language,video_language,video_id,channel_id,"+
        "body,link,fact,evidence,generation,x_id,scheduled_at,posted_at,lease_until) "+
        "VALUES($1,$2,$3,$4,'theme:legacy',1,'旧予約','ja','ja','abcdefghijk',$5,'既存の本文','https://example.org','既存の事実','[]','{}',$6,"+
        "now()+$7::interval,CASE WHEN $6::text IS NOT NULL THEN now()+$7::interval END,now()-interval '1 minute')",
        [id,env,account,state,channel,xid,when]);
      if(state!=="scheduled")await pool.query("INSERT INTO theme_x.attempts(id,post_id,revision,text,content_hash,estimated_cents,result,x_id,started_at) "+
        "VALUES($1,$2,1,'legacy','legacy',20,$3,$4,now()-interval '3 days')",[randomUUID(),id,state==="sending"?"started":state,xid]);
    }
    await pool.query("INSERT INTO theme_x.operations(environment,operation_id,content_hash,response) VALUES($1,$2,$3,$4)",
      [env,legacy.operationId,hash(canonical(xCommand.parse(legacy))),legacyReceipt]);
    const current=await readFile(new URL("../db/member/056-theme-x-buffer.sql",import.meta.url),"utf8");
    await pool.query(current);
    await pool.query("INSERT INTO member_migration(name,checksum) VALUES('056-theme-x-buffer.sql',$1)",[hash(current)]);
    await pool.query("INSERT INTO theme_x.buffer_targets(environment,account_id,organization_id,buffer_channel_id,handle,organization_name) "+
      "VALUES($1,$2,$3,$4,$5,'Mock')",[env,account,config.organizationId,config.channelId,config.handle]);
    stage[39]=stage[40]=true;
    await migrateMemberDatabase(pool,...stage);
    await migrateMemberDatabase(pool,...stage);
    await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
  },30_000);
  afterAll(async()=>{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));await pool.end();});

  async function mutate(command:Omit<XMutation,"operationId"> & Record<string,unknown>){
    return store.mutate({operationId:randomUUID(),...command} as XMutation);
  }
  const state=async(id:string)=>(await pool.query("SELECT * FROM theme_x.posts WHERE id=$1",[id])).rows[0];
  const setDue=(id:string)=>pool.query("UPDATE theme_x.posts SET scheduled_at=now()-interval '10 seconds',state='scheduled' WHERE id=$1",[id]);
  const synchronize=async(id:string)=>{
    await pool.query("UPDATE theme_x.posts SET next_check=now() WHERE id=$1",[id]);
    await worker.reconcileOnce();
  };
  const queue=async(i:number)=>{
    const result=await store.mutate(cmd(i));
    await setDue(result.postId);
    return result.postId as string;
  };
  const age=()=>pool.query("UPDATE theme_x.attempts SET started_at=now()-interval '40 minutes' WHERE provider='buffer'");

  it("migrates a scheduled delivery in place and fences the old sender",async()=>{
    expect(await store.mutate(legacy)).toEqual(legacyReceipt);
    expect(await state(legacyReceipt.postId)).toMatchObject({state:"scheduled",provider:"buffer",body:"既存の本文",link:"https://example.org"});
    expect(await state(directPosted)).toMatchObject({state:"posted",provider:"direct",x_id:"1357924680"});
    expect(await state(directUnknown)).toMatchObject({state:"uncertain",provider:"direct"});
    await worker.expireLeases();
    expect(await state(directSending)).toMatchObject({state:"sending",provider:"direct"});
    await expect(pool.query("INSERT INTO theme_x.attempts(id,post_id,revision,text,content_hash,estimated_cents) VALUES($1,$2,1,'legacy','legacy',20)",
      [randomUUID(),legacyReceipt.postId])).rejects.toThrow("direct X delivery route");
    expect((await pool.query("SELECT estimated_cents FROM theme_x.attempts WHERE post_id=$1",[directPosted])).rows[0].estimated_cents).toBe(20);
    expect(writes).toBe(0);
  });

  it("binds the configured Buffer channel to the X service ID and one environment",async()=>{
    await expect(new ThemeBufferAPI(pool,env,{...config,organizationId:"other-org"},fetcher).register()).rejects.toMatchObject({reason:"BUFFER_DESTINATION"});
    await expect(new ThemeBufferAPI(pool,env,{...config,channelId:"other-channel"},fetcher).register()).rejects.toMatchObject({reason:"BUFFER_DESTINATION"});
    expect(await api.register()).toMatchObject({accountId:account});
    serviceId=other;
    await expect(api.register()).rejects.toMatchObject({reason:"BUFFER_DESTINATION"});
    serviceId=account;
    await expect(new ThemeBufferAPI(pool,"production",config,fetcher).register()).rejects.toMatchObject({reason:"BUFFER_DESTINATION"});
    await pool.query("UPDATE theme_x.accounts SET mode='auto',paused=false,settings=settings||'{\"intervalMinutes\":30,\"daily\":8,\"budgetCents\":20}'");
  });

  it("records acceptance first, confirms delivery by Buffer ID, and preserves actual zero metrics",async()=>{
    const request=cmd(1);
    request.proposal.generation={...request.proposal.generation,instruction:"theme-x-v3",effort:"high"};
    const [first,replay]=await Promise.all([store.mutate(request),store.mutate(request)]);
    expect(first).toEqual(replay);
    await expect(store.mutate({...request,proposal:{...request.proposal,body:"別の本文"}})).rejects.toMatchObject({code:"OPERATION_CONFLICT"});
    await setDue(first.postId);
    await Promise.all([worker.sendOnce(),new ThemeXWorker(pool,env,api,verifier).sendOnce()]);
    expect(await state(first.postId)).toMatchObject({state:"accepted",buffer_id:"buffer-post-1",buffer_status:"scheduled",x_id:null,posted_at:null});
    const remote=posts.get("buffer-post-1")!;
    remote.status="sending";remote.allowedActions=[];
    await synchronize(first.postId);
    expect(await state(first.postId)).toMatchObject({state:"accepted",buffer_status:"sending"});
    remote.status="sent";remote.sentAt=new Date().toISOString();remote.externalLink="https://x.com/Plunode/status/123456";
    await synchronize(first.postId);
    expect(await state(first.postId)).toMatchObject({state:"posted",buffer_id:"buffer-post-1",x_id:null,published_url:remote.externalLink});
    expect(writes).toBe(1);
    await pool.query("UPDATE theme_x.observations SET next_check=now() WHERE post_id=$1 AND hours=24",[first.postId]);
    await worker.metricsOnce();
    const metric=(await pool.query("SELECT * FROM theme_x.observations WHERE post_id=$1 AND hours=24",[first.postId])).rows[0];
    expect(metric).toMatchObject({status:"observed",metrics:[{type:"impressions",value:0}]});
    expect(metric.provider_updated_at).toBeInstanceOf(Date);
    metricsMode="permission";
    await pool.query("UPDATE theme_x.observations SET next_check=now() WHERE post_id=$1 AND hours=168",[first.postId]);
    await worker.metricsOnce();
    expect((await pool.query("SELECT status,metrics FROM theme_x.observations WHERE post_id=$1 AND hours=168",[first.postId])).rows[0])
      .toMatchObject({status:"permission",metrics:null});
    metricsMode="empty";
    await pool.query("UPDATE theme_x.observations SET status='pending',next_check=now() WHERE post_id=$1 AND hours=168",[first.postId]);
    await worker.metricsOnce();
    expect((await pool.query("SELECT status,metrics FROM theme_x.observations WHERE post_id=$1 AND hours=168",[first.postId])).rows[0])
      .toMatchObject({status:"unsupported",metrics:null});
    await age();
  });

  it("rechecks publication, destination, edits, cancellation and stop before sending",async()=>{
    const invalid=await queue(2);
    verifierState="ineligible";await worker.sendOnce();verifierState="public";
    expect(await state(invalid)).toMatchObject({state:"blocked",reason:"VIDEO_INELIGIBLE"});
    const takenDown=await queue(3);
    allowTheme=false;await worker.sendOnce();allowTheme=true;
    expect(await state(takenDown)).toMatchObject({state:"blocked",reason:"THEME_UNPUBLISHED"});
    const unlinked=await queue(4);
    disconnected=true;await worker.sendOnce();disconnected=false;
    expect(await state(unlinked)).toMatchObject({state:"blocked",reason:"BUFFER_DISCONNECTED"});
    const changing=await queue(5);
    inCheck=async()=>{await mutate({action:"edit",accountId:account,postId:changing,version:(await state(changing)).version,body:"本文の新版を保存"});};
    await worker.sendOnce();
    expect(await state(changing)).toMatchObject({body:"本文の新版を保存"});
    await setDue(changing);
    inCheck=async()=>{await mutate({action:"cancel",accountId:account,postId:changing,version:(await state(changing)).version});};
    await worker.sendOnce();
    expect(await state(changing)).toMatchObject({state:"cancelled"});
    const stopping=await queue(6);
    inCheck=async()=>{await store.mutate({action:"global-pause",operationId:randomUUID(),paused:true});};
    await worker.sendOnce();
    expect(await state(stopping)).toMatchObject({state:"scheduled",reason:"paused"});
    expect(await worker.sendOnce()).toBe(false);
    await store.mutate({action:"global-pause",operationId:randomUUID(),paused:false});
    expect(await state(stopping)).toMatchObject({state:"expired"});
    expect(writes).toBe(1);
  });

  it("recovers an accepted mutation after losing the response, even across a lease loss",async()=>{
    const pending=await queue(7);
    sendError="lost";await worker.sendOnce();sendError=null;
    expect(await state(pending)).toMatchObject({state:"uncertain",buffer_id:null});
    await pool.query("UPDATE theme_x.posts SET state='sending',lease_until=now()-interval '1 minute' WHERE id=$1",[pending]);
    await worker.expireLeases();
    expect(await state(pending)).toMatchObject({state:"uncertain"});
    await new ThemeXWorker(pool,env,api,verifier).reconcileOnce();
    expect(await state(pending)).toMatchObject({state:"accepted",buffer_id:"buffer-post-2"});
    expect((await pool.query("SELECT http_status FROM theme_x.attempts WHERE post_id=$1",[pending])).rows[0].http_status).toBeNull();
    expect(writes).toBe(2);
    await mutate({action:"cancel",accountId:account,postId:pending,version:(await state(pending)).version});
    expect(await state(pending)).toMatchObject({state:"accepted",buffer_cancel_requested:true});
    await synchronize(pending);
    expect(await state(pending)).toMatchObject({state:"cancelled",buffer_status:"deleted"});
    expect(deletes).toBe(1);
    await age();
  });

  it("keeps an ambiguous external cancellation open without deleting again",async()=>{
    const pending=await queue(8);
    await worker.sendOnce();
    await mutate({action:"cancel",accountId:account,postId:pending,version:(await state(pending)).version});
    deleteLost=true;await synchronize(pending);deleteLost=false;
    expect(await state(pending)).toMatchObject({state:"accepted",reason:"BUFFER_CANCEL_UNKNOWN"});
    await synchronize(pending);
    expect(await state(pending)).toMatchObject({state:"accepted",reason:"BUFFER_CANCEL_UNKNOWN"});
    expect(deletes).toBe(2);
    await age();
  });

  it("separates GraphQL errors, confirmed queue rejection and shared rate limiting",async()=>{
    const rejected=await queue(9);
    sendError="rejected";await worker.sendOnce();
    expect(await state(rejected)).toMatchObject({state:"blocked",reason:"BUFFER_QUEUE_LIMIT"});
    const graphql=await queue(10);
    sendError="graphql";await worker.sendOnce();
    expect(await state(graphql)).toMatchObject({state:"uncertain",reason:"BUFFER_GRAPHQL"});
    await age();
    const limited=await queue(11);
    sendError="rate";await worker.sendOnce();sendError=null;
    expect(await state(limited)).toMatchObject({state:"blocked",reason:"BUFFER_RATE"});
    await expect(api.channel()).rejects.toMatchObject({reason:"BUFFER_RATE"});
    const blocked=await queue(12);
    expect(await worker.sendOnce()).toBe(false);
    expect(await state(blocked)).toMatchObject({state:"scheduled"});
    expect(writes).toBe(6);
  });
  it("keeps reservations, rates and results tied to the registered Japanese and English destinations",async()=>{
    await pool.query("UPDATE theme_x.buffer_gate SET retry_at=NULL WHERE environment=$1",[env]);
    await age();
    await pool.query("UPDATE theme_x.posts SET state='cancelled' WHERE environment=$1 AND state IN ('scheduled','draft')",[env]);
    const japanese=new ThemeBufferAPI(pool,env,{...config,language:"ja"},fetcher);
    const englishApi=new ThemeBufferAPI(pool,env,english,fetcher);
    const jpWorker=new ThemeXWorker(pool,env,japanese,verifier);
    const enWorker=new ThemeXWorker(pool,env,englishApi,verifier);
    await expect(japanese.register()).resolves.toMatchObject({accountId:account});
    await expect(englishApi.register()).resolves.toMatchObject({accountId:other});
    await expect(new ThemeBufferAPI(pool,env,{...english,language:"ja"},fetcher).register())
      .rejects.toMatchObject({reason:"BUFFER_DESTINATION"});
    const settings=(await pool.query("SELECT id,version,settings FROM theme_x.accounts WHERE environment=$1 ORDER BY id",[env])).rows;
    expect(settings.map(row=>row.settings.languages)).toEqual([["ja"],["en"]]);
    await expect(mutate({action:"settings",accountId:other,version:settings[1].version,mode:"auto",
      settings:{...settings[1].settings,languages:["ja"]}})).rejects.toMatchObject({code:"DESTINATION_LANGUAGE"});
    await mutate({action:"settings",accountId:other,version:settings[1].version,mode:"auto",settings:settings[1].settings});
    await expect(store.mutate({...cmd(14),accountId:other,proposal:{...proposal(14),language:"en"}}))
      .rejects.toMatchObject({code:"DESTINATION_LANGUAGE"});
    const en={...proposal(14),language:"en" as const,videoLanguage:"en" as const,body:"Different conditions changed the result."};
    const enRequest={...cmd(14),accountId:other,proposal:en};
    const jpPost=await store.mutate(cmd(14));
    const enPost=await store.mutate(enRequest);
    expect(enPost.postId).not.toBe(jpPost.postId);
    await expect(store.mutate({...enRequest,operationId:randomUUID()})).rejects.toMatchObject({code:"DUPLICATE"});
    await expect(store.mutate(enRequest)).resolves.toEqual(enPost);
    await setDue(jpPost.postId);
    await setDue(enPost.postId);
    expect(await enWorker.sendOnce()).toBe(false);
    expect(await state(enPost.postId)).toMatchObject({state:"scheduled",buffer_id:null});
    await mutate({action:"pause",accountId:other,paused:false});
    await setDue(enPost.postId);
    const before=writes;
    englishDescriptionAvailable=false;
    await enWorker.sendOnce();
    expect(await state(enPost.postId)).toMatchObject({state:"blocked",reason:"THEME_LINK_UNPUBLISHED",buffer_id:null});
    expect(writes).toBe(before);
    englishDescriptionAvailable=true;
    await setDue(enPost.postId);
    await Promise.all([jpWorker.sendOnce(),enWorker.sendOnce()]);
    expect(writes).toBe(before+2);
    for(const [id,destination] of [[jpPost.postId,config],[enPost.postId,english]] as const){
      const row=await state(id);
      expect(row.state).toBe("accepted");
      expect(posts.get(row.buffer_id)?.channelId).toBe(destination.channelId);
      const attempts=(await pool.query("SELECT buffer_channel_id FROM theme_x.attempts WHERE post_id=$1",[id])).rows;
      expect(attempts).toEqual([{buffer_channel_id:destination.channelId}]);
    }
    for (const [post,item] of [[jpPost,proposal(14)],[enPost,en]] as const) {
      const row=await state(post.postId);
      const code=new URL(row.link).pathname.split("/").at(-1)!;
      expect(row.link).toMatch(/^https:\/\/graph-beta\.isinxnisi\.com\/s\/[A-Za-z0-9_-]{12}$/);
      expect(posts.get(row.buffer_id)?.text).toBe(compose(row.body,row.link).text);
      const target=await themeShareTarget(pool,env,code);
      expect(target).toMatchObject({themeId:item.themeId,themeRevision:item.themeRevision,language:item.language});
      expect(await themeShareTarget(pool,"production",code)).toBeNull();
      const destination=new URL(fixedThemeUrl(env,target!,code));
      expect(destination.pathname).toContain(item.language==="en"?"/en/t/":"/t/");
      expect(Object.fromEntries(destination.searchParams)).toEqual({krev:"1",utm_source:"x",utm_medium:"social",utm_campaign:"theme_share",utm_content:code});
      expect((await pool.query("SELECT count(*)::int AS count FROM site_theme_share_link WHERE post_id=$1",[post.postId])).rows[0].count).toBe(1);
    }
    await expect(pool.query("INSERT INTO theme_x.attempts(id,post_id,revision,text,content_hash,estimated_cents,provider,"+
      "buffer_organization_id,buffer_channel_id) VALUES($1,$2,1,'wrong','wrong',0,'buffer',$3,$4)",
      [randomUUID(),enPost.postId,config.organizationId,config.channelId])).rejects.toThrow("registered Buffer destination");
  });

  it("appends only theme OGP revisions, replays a receipt and rejects stale settings",async()=>{
    const change={themeId:"theme:settings-a",palette:"dark" as const,expectedGeneration:0,requestId:randomUUID()};
    const reauthorize=vi.fn(async()=>{});
    await expect(saveThemeOgpSetting(pool,"studio:beta",change,reauthorize)).resolves.toEqual({generation:1,palette:"dark",replayed:false});
    await expect(saveThemeOgpSetting(pool,"studio:beta",change,reauthorize)).resolves.toEqual({generation:1,palette:"dark",replayed:true});
    await expect(saveThemeOgpSetting(pool,"studio:beta",{...change,palette:"light"},reauthorize)).rejects.toMatchObject({code:"REQUEST_REUSED"});
    await expect(saveThemeOgpSetting(pool,"studio:beta",{...change,requestId:randomUUID()},reauthorize)).rejects.toMatchObject({code:"OGP_CHANGED"});
    expect(reauthorize).toHaveBeenCalledTimes(1);
    await saveThemeOgpSetting(pool,"studio:beta",{...change,expectedGeneration:1,palette:"light",requestId:randomUUID()},reauthorize);
    const {rows}=await pool.query("SELECT generation,palette FROM site_theme_ogp_revision WHERE theme_id=$1 ORDER BY generation",[change.themeId]);
    expect(rows).toEqual([{generation:1,palette:"dark"},{generation:2,palette:"light"}]);
    expect((await pool.query("SELECT generation FROM site_theme_ogp_revision WHERE theme_id='theme:settings-b'")).rows).toEqual([]);
  });

  it("adds multiple distinct drafts for one theme and replaces only the selected draft on success",async()=>{
    const current=(await pool.query("SELECT version,settings FROM theme_x.accounts WHERE environment=$1 AND id=$2",[env,account])).rows[0];
    await mutate({action:"settings",accountId:account,version:current.version,mode:"draft",settings:current.settings});
    const request={action:"enqueue",accountId:account,operationId:randomUUID(),proposal:variants[0]} as const;
    const first=await store.mutate(request);
    const second=await mutate({action:"enqueue",accountId:account,proposal:variants[1]});
    expect(first.postId).not.toBe(second.postId);
    expect(await store.mutate(request)).toEqual(first);
    expect(await state(first.postId)).toMatchObject({state:"draft",theme_id:variantTheme});
    expect(await state(second.postId)).toMatchObject({state:"draft",theme_id:variantTheme});
    const replace={postId:first.postId,version:(await state(first.postId)).version};
    await expect(mutate({action:"enqueue",accountId:account,proposal:variants[1],replace})).rejects.toMatchObject({code:"DUPLICATE"});
    expect(await state(first.postId)).toMatchObject({state:"draft"});
    const third=await mutate({action:"enqueue",accountId:account,proposal:variants[2],replace});
    expect(await state(first.postId)).toMatchObject({state:"cancelled",reason:"replaced"});
    expect(await state(second.postId)).toMatchObject({state:"draft"});
    expect(await state(third.postId)).toMatchObject({state:"draft",adopted_at:null});
  });

  it("reads saved text versions only for the authorized environment and posting account",async()=>{
    const original={...proposal(26),body:"砂時計を使って航海の時間を測った。",fact:"航海の砂時計"};
    const {postId}=await mutate({action:"enqueue",accountId:account,proposal:original});
    const edited="航海の時間を測った道具は、砂時計だった。";
    await mutate({action:"edit",accountId:account,postId,version:1,body:edited});
    const origin="https://graph-beta.isinxnisi.com";
    const token="isolated-studio-token-for-revision-history";
    vi.stubEnv("SITE_OPERATIONS_ENABLED","1");
    vi.stubEnv("PLUNODE_X_ENABLED","1");
    vi.stubEnv("PLUNODE_X_ENVIRONMENT",env);
    vi.stubEnv("PLUNODE_X_STUDIO_TOKEN",token);
    vi.mocked(memberRuntime).mockReturnValue({pool,config:{origin}} as ReturnType<typeof memberRuntime>);
    const list=(accountId:string,beforeVersion="",environment:string=env,key=token)=>{
      const query=new URLSearchParams({accountId,postVersions:postId,beforeVersion});
      return operateThemeX(new Request(origin+"/api/site-operations/theme-x?"+query,{
        headers:{Authorization:"Bearer "+key,"X-Plunode-X-Environment":environment},
      }));
    };
    try{
      const originalVersion={version:1,body:original.body};
      const current=await list(account);
      expect(current.status).toBe(200);
      expect(await current.json()).toMatchObject({versions:[{version:2,body:edited},originalVersion],beforeVersion:null});
      expect(await (await list(account,"2")).json()).toMatchObject({versions:[originalVersion]});
      expect(await (await list(other)).json()).toMatchObject({versions:[]});
      expect((await list(account,"","production")).status).toBe(403);
      expect((await list(account,"",env,"wrong-token")).status).toBe(403);
    }finally{
      vi.unstubAllEnvs();
      vi.mocked(memberRuntime).mockReset();
    }
  });

  it("plans only adopted drafts and lets the operator undo a reservation or adoption",async()=>{
    const candidate={...proposal(24),body:"木版の文字が港の案内板に使われた。",fact:"港の木版案内"};
    const queued=await mutate({action:"enqueue",accountId:account,proposal:candidate});
    const postId=queued.postId as string;
    const postCommand=async()=>({postId,accountId:account,version:(await state(postId)).version});
    const scheduledAt=new Date(Date.now()+28*3600_000).toISOString();
    await expect(mutate({action:"schedule",...await postCommand(),scheduledAt})).rejects.toMatchObject({code:"ADOPTION_REQUIRED"});
    await mutate({action:"adopt",...await postCommand(),adopted:true});
    expect(await state(postId)).toMatchObject({state:"draft",adopted_at:expect.any(Date),scheduled_at:null});
    await mutate({action:"schedule",...await postCommand(),scheduledAt});
    expect(await state(postId)).toMatchObject({state:"scheduled",scheduled_at:new Date(scheduledAt),auto_schedule:false});
    const current=(await pool.query("SELECT version,settings FROM theme_x.accounts WHERE environment=$1 AND id=$2",[env,account])).rows[0];
    await mutate({action:"settings",accountId:account,version:current.version,mode:"auto",settings:current.settings});
    expect(await state(postId)).toMatchObject({state:"scheduled",scheduled_at:new Date(scheduledAt)});
    await mutate({action:"schedule",...await postCommand(),scheduledAt:null});
    expect(await state(postId)).toMatchObject({state:"draft",adopted_at:expect.any(Date),scheduled_at:null});
    await mutate({action:"adopt",...await postCommand(),adopted:false});
    expect(await state(postId)).toMatchObject({state:"draft",adopted_at:null,scheduled_at:null});
    const automatic={...proposal(25),body:"投球の計測から縫い目の役割がわかった。",fact:"投球回転と縫い目"};
    const auto=await mutate({action:"enqueue",accountId:account,proposal:automatic,autoSchedule:true});
    expect(await state(auto.postId)).toMatchObject({state:"scheduled",auto_schedule:true});
    expect(await state(postId)).toMatchObject({state:"draft",scheduled_at:null});
  });

  it("previews and reserves only the selected account's adopted drafts without moving existing reservations",async()=>{
    const primary="22100000000000001", secondary="22100000000000002";
    const settings={languages:["ja"],times:["09:00","20:00"],daily:2,monthly:3,horizon:2,intervalMinutes:180};
    await pool.query("INSERT INTO theme_x.accounts(environment,id,username,settings) VALUES($1,$2,'BatchJa',$4),($1,$3,'BatchOther',$4)",
      [env,primary,secondary,settings]);
    const now=Date.parse("2030-06-01T08:00:00+09:00");
    const firstSlot="2030-06-01T00:00:00.000Z";
    const batch=new ThemeXStore(pool,env,verifier,()=>now);
    async function add(id:string,theme:string,adoptedAt:string|null,scheduledAt:string|null=null){
      const post=randomUUID();
      await pool.query("INSERT INTO theme_x.posts(id,environment,account_id,state,theme_id,theme_revision,title,language,video_language,video_id,channel_id,"+
        "body,link,fact,evidence,generation,adopted_at,scheduled_at) "+
        "VALUES($1,$2,$3,$4,$5,1,$5,'ja','ja','abcdefghijk',$6,'本文','https://example.org','事実','[]','{}',$7,$8)",
        [post,env,id,scheduledAt?"scheduled":"draft",theme,channel,adoptedAt,scheduledAt]);
      return post;
    }
    const existing=await add(primary,"theme:batch-one",null,firstSlot);
    const first=await add(primary,"theme:batch-one","2030-05-31T01:00:00Z");
    const second=await add(primary,"theme:batch-two","2030-05-31T02:00:00Z");
    const remaining=await add(primary,"theme:batch-one","2030-05-31T03:00:00Z");
    const unadopted=await add(primary,"theme:batch-three",null);
    const otherAccount=await add(secondary,"theme:batch-other","2030-05-31T04:00:00Z");
    const plan=await batch.previewAdoptedSchedule(primary);
    expect(plan.slots.map(slot=>[slot.postId,slot.scheduledAt])).toEqual([
      [second,"2030-06-01T11:00:00.000Z"],[first,"2030-06-02T00:00:00.000Z"],
    ]);
    expect(plan.remaining).toBe(1);
    expect(await state(first)).toMatchObject({state:"draft",scheduled_at:null});
    expect(await batch.previewAdoptedSchedule(secondary)).toMatchObject({slots:[{postId:otherAccount}],remaining:0});

    const command={action:"schedule-adopted",accountId:primary,operationId:randomUUID(),confirmation:plan.confirmation} as const;
    await pool.query("UPDATE theme_x.posts SET version=version+1 WHERE id=$1",[first]);
    await expect(batch.mutate(command)).rejects.toMatchObject({code:"SCHEDULE_CHANGED"});
    expect(await state(second)).toMatchObject({state:"draft",scheduled_at:null});
    const revised=await batch.previewAdoptedSchedule(primary);
    const confirmed={...command,confirmation:revised.confirmation};
    const beforeWrites=writes;
    const receipt=await batch.mutate(confirmed);
    expect(receipt).toMatchObject({scheduled:2,remaining:1});
    expect(await batch.mutate(confirmed)).toEqual(receipt);
    for(const slot of revised.slots){
      expect(await state(slot.postId)).toMatchObject({state:"scheduled",scheduled_at:new Date(slot.scheduledAt),auto_schedule:false});
    }
    expect(await state(existing)).toMatchObject({state:"scheduled",scheduled_at:new Date(firstSlot),version:1});
    for(const id of [remaining,unadopted,otherAccount])expect(await state(id)).toMatchObject({state:"draft",scheduled_at:null});
    expect(writes).toBe(beforeWrites);
  });
});


it("requires separate pinned destinations and retains the legacy single channel configuration",()=>{
  const entry={channelId:config.channelId,handle:config.handle,language:"ja"};
  const second={channelId:english.channelId,handle:english.handle,language:"en"};
  const setProcess={
    PLUNODE_BUFFER_API_KEY:config.key,PLUNODE_BUFFER_ENVIRONMENT:env,PLUNODE_BUFFER_ORGANIZATION_ID:config.organizationId,
    PLUNODE_BUFFER_CHANNEL_ID:config.channelId,PLUNODE_BUFFER_X_HANDLE:config.handle,PLUNODE_BUFFER_DESTINATIONS:undefined,
  };
  const saved=Object.fromEntries(Object.keys(setProcess).map(key=>[key,process.env[key]]));
  try{
    for(const [key,value] of Object.entries(setProcess)) if(value===undefined)delete process.env[key];else process.env[key]=value;
    expect(bufferConfigs(env)).toEqual([config]);
    process.env.PLUNODE_BUFFER_DESTINATIONS=JSON.stringify([entry,second]);
    expect(bufferConfigs(env).map(item=>[item.channelId,item.language])).toEqual([[config.channelId,"ja"],[english.channelId,"en"]]);
    expect(()=>bufferConfigs("production")).toThrow();
    process.env.PLUNODE_BUFFER_DESTINATIONS=JSON.stringify([entry,{...second,channelId:entry.channelId}]);
    expect(()=>bufferConfigs(env)).toThrow();
  }finally{
    for(const [key,value] of Object.entries(saved)) if(value===undefined)delete process.env[key];else process.env[key]=value;
  }
});
