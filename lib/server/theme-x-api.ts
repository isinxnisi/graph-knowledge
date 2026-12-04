import type {Pool} from "pg";
import {z} from "zod";
import {postgresTransaction} from "./postgres-transaction";
import {bufferId,DAY,XProblem,type XEnvironment} from "./theme-x-contract";

export const BUFFER_REQUEST_LIMIT=800;
export const BUFFER_FREE_REQUESTS=1000;
export const BUFFER_FREE_QUEUE=10;
export const BUFFER_LIMIT_URL="https://developers.buffer.com/guides/api-limits.html";
const CLOSED="BUFFER_DISCONNECTED";
const RATE="BUFFER_RATE";
const GRAPHQL="BUFFER_GRAPHQL";
export type PostLanguage="ja"|"en";
export type BufferConfig={key:string;organizationId:string;channelId:string;handle:string;language?:PostLanguage};
const destination=z.strictObject({channelId:bufferId,handle:z.string().regex(/^\w{1,15}$/),language:z.enum(["ja","en"])});
const destinations=z.array(destination).min(1).max(2).refine(items=>
  new Set(items.map(item=>item.channelId)).size===items.length&&
  new Set(items.map(item=>item.handle.toLowerCase())).size===items.length&&
  new Set(items.map(item=>item.language)).size===items.length);
export type BufferTarget={environment:XEnvironment;account_id:string;organization_id:string;buffer_channel_id:string;
  handle:string;organization_name:string;language:PostLanguage|null;checked_at:Date};
const id=bufferId;
const date=z.string().refine(value=>Number.isFinite(Date.parse(value)));
const remotePost=z.object({
  id,channelId:id,status:z.enum(["draft","needs_approval","scheduled","sending","sent","error"]),
  text:z.string(),createdAt:date,sentAt:date.nullable(),externalLink:z.string().nullable(),
  shareMode:z.string(),schedulingType:z.string().nullable(),allowedActions:z.array(z.string()),
});
export type BufferPost=z.infer<typeof remotePost>;
const metric=z.object({type:z.string(),name:z.string(),value:z.number().finite(),unit:z.string()});
const metricPost=z.object({id,channelId:id,metrics:z.array(metric).nullable(),metricsUpdatedAt:date.nullable()});
export type BufferMetrics=z.infer<typeof metricPost>;
type GraphError={path?:(string|number)[];extensions?:{code?:string}};
const fields="id channelId status text createdAt sentAt externalLink shareMode schedulingType allowedActions";
const mutationType=(operation:string)=>"mutation Operation($input:"+operation+"Input!){";
const postResult=" { __typename ... on PostActionSuccess { post { "+fields+" } } ... on MutationError { message } } }";

export class BufferError extends Error {
  constructor(public reason:string,public status:number,public definitive=false,public retryAt?:number){super(reason);}
}
export function bufferConfigs(env:XEnvironment):BufferConfig[]{
  const key=process.env.PLUNODE_BUFFER_API_KEY;
  const organization=id.safeParse(process.env.PLUNODE_BUFFER_ORGANIZATION_ID);
  const missing=()=>new XProblem(503,"BUFFER_CONFIG","この環境のBuffer個人APIキー・組織・投稿先設定を確認してください。");
  if(process.env.PLUNODE_BUFFER_ENVIRONMENT!==env||!key||!organization.success)throw missing();
  const base={key,organizationId:organization.data};
  const configured=process.env.PLUNODE_BUFFER_DESTINATIONS;
  if(configured!==undefined){
    let input:unknown;
    try{input=JSON.parse(configured);}catch{throw missing();}
    const selected=destinations.safeParse(input);
    if(!selected.success)throw missing();
    return selected.data.map(item=>({...base,...item}));
  }
  const channel=id.safeParse(process.env.PLUNODE_BUFFER_CHANNEL_ID);
  const handle=process.env.PLUNODE_BUFFER_X_HANDLE?.replace(/^@/,"");
  if(!channel.success||!handle||!/^\w{1,15}$/.test(handle))throw missing();
  return [{...base,channelId:channel.data,handle}];
}
function sameDestination(config:BufferConfig,row:BufferTarget){
  return row.organization_id===config.organizationId&&row.buffer_channel_id===config.channelId&&
    row.handle.toLowerCase()===config.handle.toLowerCase();
}
export function verifiedTarget(config:BufferConfig,row:BufferTarget|null|undefined){
  return Boolean(row&&sameDestination(config,row)&&row.language===(config.language??null));
}
export function readTargets(pool:Pool,environment:XEnvironment){
  return pool.query<BufferTarget>("SELECT * FROM theme_x.buffer_targets WHERE environment=$1 ORDER BY language NULLS LAST",
    [environment]).then(result=>result.rows);
}
export function readTarget(pool:Pool,environment:XEnvironment,channelId:string){
  return pool.query<BufferTarget>("SELECT * FROM theme_x.buffer_targets WHERE environment=$1 AND buffer_channel_id=$2",
    [environment,channelId]).then(result=>result.rows[0]??null);
}
export function postUrl(value:string|null){
  if(!value)return null;
  try{
    const url=new URL(value);
    return url.protocol==="https:"&&!url.username&&!url.password&&["x.com","twitter.com","www.x.com","www.twitter.com"].includes(url.hostname)&&
      /^\/(?:\w+\/status|i\/web\/status)\/[0-9]+\/?$/.test(url.pathname)?url.origin+url.pathname:null;
  }catch{return null;}
}
function limits(headers:Headers,now:number){
  const entries=[...(headers.get("ratelimit")??"").matchAll(/;\s*r=(\d+)\s*;\s*t=(\d+)/g)];
  const remaining=entries.length?Math.min(...entries.map(entry=>Number(entry[1]))):null;
  const after=headers.get("retry-after"), seconds=after&&/^\d+$/.test(after)?Number(after):0;
  const blocked=entries.filter(entry=>entry[1]==="0").map(entry=>Number(entry[2]));
  const wait=Math.min(31*86400,Math.max(seconds,...blocked,0));
  return {remaining,retryAt:wait?now+(wait+1)*1000:null};
}
function errorCode(errors:GraphError[]){
  const codes=errors.map(error=>error.extensions?.code?.toUpperCase());
  if(codes.some(code=>code&&/^(UNAUTHENTICATED|UNAUTHORIZED|FORBIDDEN|ACCESS_DENIED|PERMISSION_DENIED|NOT_ENTITLED|PLAN_REQUIRED)$/.test(code)))return "BUFFER_ACCESS";
  if(codes.some(code=>code==="RATE_LIMITED"||code==="TOO_MANY_REQUESTS"))return RATE;
  return GRAPHQL;
}
function mutationFailure(result:{__typename?:string;message?:string},status:number){
  const type=result.__typename??"",message=result.message??"";
  if(/limit|quota|queue.+full/i.test(type+" "+message))return new BufferError("BUFFER_QUEUE_LIMIT",status,true);
  if(/unauthorized|forbidden|permission denied|not entitled/i.test(type+" "+message))return new BufferError("BUFFER_ACCESS",status,true);
  if(/disconnect|reconnect|locked|channel.*(not found|permission)/i.test(type+" "+message))return new BufferError(CLOSED,status,true);
  if(/invalidinput|invalid input|duplicate|not.?deletable|notfound/i.test(type))return new BufferError("BUFFER_REJECTED",status,true);
  // A generic proxy failure does not prove that the mutation did not reach Buffer.
  return new BufferError("BUFFER_MUTATION",status);
}
export class ThemeBufferAPI {
  constructor(private pool:Pool,readonly env:XEnvironment,readonly config:BufferConfig,
    private fetcher:typeof fetch=fetch,private now:()=>number=Date.now){}
  private async reserve(write:boolean){
    const delayed=await postgresTransaction(this.pool,async c=>{
      await c.query("INSERT INTO theme_x.buffer_gate(environment) VALUES($1) ON CONFLICT DO NOTHING",[this.env]);
      const row=(await c.query("SELECT retry_at FROM theme_x.buffer_gate WHERE environment=$1 AND buffer_channel_id='' FOR UPDATE",[this.env])).rows[0];
      if(row.retry_at&&+row.retry_at>this.now())return +row.retry_at;
      const {used}=(await c.query("SELECT coalesce(sum(reads+writes),0)::int AS used FROM theme_x.buffer_usage "+
        "WHERE environment=$1 AND day>=(now() AT TIME ZONE 'Asia/Tokyo')::date-30",[this.env])).rows[0];
      if(used>=BUFFER_REQUEST_LIMIT){
        const next=this.now()+DAY;
        await c.query("UPDATE theme_x.buffer_gate SET retry_at=$2,problem=$3,updated_at=now() WHERE environment=$1 AND buffer_channel_id=''",
          [this.env,new Date(next),RATE]);
        return next;
      }
      await c.query("INSERT INTO theme_x.buffer_usage(environment,day,reads,writes) VALUES($1,(now() AT TIME ZONE 'Asia/Tokyo')::date,$2,$3) "+
        "ON CONFLICT(environment,day) DO UPDATE SET reads=theme_x.buffer_usage.reads+$2,writes=theme_x.buffer_usage.writes+$3",
        [this.env,write?0:1,write?1:0]);
      return null;
    });
    if(delayed)throw new BufferError(RATE,429,true,delayed);
  }
  private async request(query:string,variables:Record<string,unknown>,write=false,partial=false){
    await this.reserve(write);
    let response:Response;
    try{
      response=await this.fetcher("https://api.buffer.com",{method:"POST",redirect:"error",cache:"no-store",
        signal:AbortSignal.timeout(12_000),headers:{Authorization:"Bearer "+this.config.key,"Content-Type":"application/json"},
        body:JSON.stringify({query,variables})});
    }catch{throw new BufferError("BUFFER_COMMUNICATION",0);}
    const body=await response.json().catch(()=>null) as {data?:Record<string,unknown>;errors?:GraphError[]}|null;
    const errors=Array.isArray(body?.errors)?body.errors:[];
    const quota=limits(response.headers,this.now());
    const reason=response.status===429?RATE:response.status===401||response.status===403?"BUFFER_ACCESS":errors.length?errorCode(errors):null;
    const retryAt=quota.retryAt??(reason===RATE?this.now()+60_000:null);
    if(retryAt){
      await this.pool.query("UPDATE theme_x.buffer_gate SET retry_at=greatest(retry_at,$2),problem=$3,updated_at=now() "+
        "WHERE environment=$1 AND buffer_channel_id=''",[this.env,new Date(retryAt),RATE]);
    }
    await this.noteChannel(partial&&response.ok?null:reason,quota.remaining);
    if(!response.ok||!body?.data||errors.length&&!partial){
      const code=reason??(!response.ok?"BUFFER_COMMUNICATION":GRAPHQL);
      const definitive=[401,403,429].includes(response.status)||
        errors.length>0&&errors.every(e=>["GRAPHQL_VALIDATION_FAILED","BAD_USER_INPUT"].includes(e.extensions?.code??""));
      throw new BufferError(code,response.status,definitive,retryAt??undefined);
    }
    return {data:body.data,errors,status:response.status};
  }
  async noteChannel(problem:string|null,remaining?:number|null){
    await this.pool.query("INSERT INTO theme_x.buffer_gate(environment,buffer_channel_id,problem,remaining) VALUES($1,$2,$3,$4) "+
      "ON CONFLICT(environment,buffer_channel_id) DO UPDATE SET problem=$3,"+
      "remaining=CASE WHEN $5 THEN $4 ELSE theme_x.buffer_gate.remaining END,updated_at=now()",
      [this.env,this.config.channelId,problem,remaining??null,remaining!==undefined]);
  }
  async channel(){
    const query="query Destination($input:ChannelsInput!){ account { organizations { id name } } "+
      "channels(input:$input){ id organizationId name service serviceId isDisconnected isLocked isQueuePaused allowedActions } }";
    const {data}=await this.request(query,{input:{organizationId:this.config.organizationId}});
    const shape=z.object({account:z.object({organizations:z.array(z.object({id,name:z.string()}))}),
      channels:z.array(z.object({id,organizationId:id,name:z.string(),service:z.string(),serviceId:z.string(),
        isDisconnected:z.boolean(),isLocked:z.boolean(),isQueuePaused:z.boolean(),allowedActions:z.array(z.string())}))});
    const parsed=shape.safeParse(data);
    if(!parsed.success)throw new BufferError(GRAPHQL,200,true);
    const organization=parsed.data.account.organizations.find(item=>item.id===this.config.organizationId);
    const channel=parsed.data.channels.find(item=>item.id===this.config.channelId);
    if(!organization||!channel||channel.organizationId!==organization.id||channel.service!=="twitter"||
      channel.name.replace(/^@/,"").toLowerCase()!==this.config.handle.toLowerCase()||!/^\d{1,30}$/.test(channel.serviceId)){
      throw new BufferError("BUFFER_DESTINATION",409,true);
    }
    if(channel.isDisconnected||channel.isLocked||channel.isQueuePaused)throw new BufferError(CLOSED,409,true);
    if(!channel.allowedActions.includes("scheduleUpdates"))throw new BufferError("BUFFER_ACCESS",403,true);
    return {accountId:channel.serviceId,organizationName:organization.name,handle:channel.name.replace(/^@/,"")};
  }
  async register(){
    const actual=await this.channel();
    const language=this.config.language??null;
    return postgresTransaction(this.pool,async c=>{
      await c.query("SELECT pg_advisory_xact_lock(hashtext('theme-x-buffer-target'))");
      const current=(await c.query<BufferTarget>("SELECT * FROM theme_x.buffer_targets WHERE buffer_channel_id=$2 OR "+
        "(environment=$1 AND (account_id=$3 OR language=$4))",[this.env,this.config.channelId,actual.accountId,language])).rows;
      if(current.some(row=>row.environment!==this.env||row.account_id!==actual.accountId||!sameDestination(this.config,row)||
        row.language!==null&&row.language!==language)){
        throw new BufferError("BUFFER_DESTINATION",409,true);
      }
      await c.query("INSERT INTO theme_x.accounts(environment,id,username) VALUES($1,$2,$3) "+
        "ON CONFLICT(environment,id) DO UPDATE SET username=EXCLUDED.username",
        [this.env,actual.accountId,actual.handle]);
      if(language){
        await c.query("UPDATE theme_x.accounts SET settings=jsonb_set(settings,'{languages}',$3::jsonb),"+
          "version=version+1,updated_at=now() WHERE environment=$1 AND id=$2 AND settings->'languages' IS DISTINCT FROM $3::jsonb",
          [this.env,actual.accountId,JSON.stringify([language])]);
        await c.query("UPDATE theme_x.posts SET state='blocked',reason='DESTINATION_LANGUAGE',lease_id=NULL,lease_until=NULL,"+
          "version=version+1,updated_at=now() WHERE environment=$1 AND account_id=$2 AND provider='buffer' "+
          "AND state IN ('draft','scheduled','checking') AND (language<>$3 OR video_language<>$3)",
          [this.env,actual.accountId,language]);
      }
      await c.query("INSERT INTO theme_x.buffer_targets(environment,account_id,organization_id,buffer_channel_id,handle,organization_name,language) "+
        "VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(environment,account_id) DO UPDATE SET handle=$5,organization_name=$6,language=$7,checked_at=now()",
        [this.env,actual.accountId,this.config.organizationId,this.config.channelId,actual.handle,actual.organizationName,language]);
      return actual;
    });
  }
  async create(text:string){
    const {data,status}=await this.request(mutationType("CreatePost")+" createPost(input:$input)"+postResult,{
      input:{channelId:this.config.channelId,text,mode:"shareNow",schedulingType:"automatic",assets:[],needsApproval:false,aiAssisted:true},
    },true);
    const result=data.createPost as {__typename?:string;post?:unknown;message?:string}|undefined;
    if(!result)throw new BufferError(GRAPHQL,status);
    if(result.__typename!=="PostActionSuccess")throw mutationFailure(result,status);
    return {post:this.checkPost(result.post),httpStatus:status};
  }
  private checkPost(value:unknown){
    const parsed=remotePost.safeParse(value);
    if(!parsed.success||parsed.data.channelId!==this.config.channelId)throw new BufferError("BUFFER_RESPONSE",200);
    return parsed.data;
  }
  async post(id:string){
    const {data}=await this.request("query Result($input:PostInput!){post(input:$input){"+fields+"}}",{input:{id}});
    const result=this.checkPost(data.post);
    if(result.id!==id)throw new BufferError("BUFFER_RESPONSE",200);
    return result;
  }
  async recent(start:Date,end:Date){
    const {data}=await this.request("query Find($input:PostsInput!){posts(input:$input,first:50){pageInfo{hasNextPage} edges{node{"+fields+"}}}}",{
      input:{organizationId:this.config.organizationId,filter:{channelIds:[this.config.channelId],startDate:start.toISOString(),endDate:end.toISOString()}},
    });
    const listed=z.object({pageInfo:z.object({hasNextPage:z.boolean()}),edges:z.array(z.object({node:z.unknown()}))}).safeParse(data.posts);
    if(!listed.success)throw new BufferError(GRAPHQL,200);
    return listed.data.pageInfo.hasNextPage?null:listed.data.edges.map(edge=>this.checkPost(edge.node));
  }
  async cancel(post:BufferPost){
    if(post.channelId!==this.config.channelId||!["scheduled","draft","needs_approval"].includes(post.status)||!post.allowedActions.includes("deletePost"))
      throw new BufferError("BUFFER_CANCEL_UNAVAILABLE",409,true);
    const {data,status}=await this.request(mutationType("DeletePost")+
      "deletePost(input:$input){__typename ... on DeletePostSuccess{id} ... on MutationError{message}}}",{input:{id:post.id}},true);
    const result=data.deletePost as {__typename?:string;id?:string;message?:string}|undefined;
    if(!result)throw new BufferError(GRAPHQL,status);
    if(result.__typename!=="DeletePostSuccess")throw mutationFailure(result,status);
    if(result.id!==post.id)throw new BufferError("BUFFER_RESPONSE",status);
  }
  async metrics(ids:string[]){
    const selected=[...new Set(ids)].slice(0,10);
    const vars=Object.fromEntries(selected.map((id,i)=>["p"+i,{id}]));
    const query="query Metrics("+selected.map((_,i)=>"$p"+i+":PostInput!").join(",")+"){"+
      selected.map((_,i)=>"p"+i+":post(input:$p"+i+"){id channelId metrics{type name value unit} metricsUpdatedAt}").join(" ")+"}";
    const {data,errors}=await this.request(query,vars,false,true);
    return new Map<string,{problem:string|null;value:BufferMetrics|null}>(selected.map((id,i)=>{
      const error=errors.find(e=>!e.path||e.path[0]==="p"+i);
      const parsed=metricPost.safeParse(data["p"+i]);
      if(error||!parsed.success||parsed.data.id!==id||parsed.data.channelId!==this.config.channelId){
        return [id,{problem:error?errorCode([error]):GRAPHQL,value:null}] as const;
      }
      return [id,{problem:null,value:parsed.data}] as const;
    }));
  }
}
