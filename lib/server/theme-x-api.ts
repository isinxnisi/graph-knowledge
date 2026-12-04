import {createCipheriv,createDecipheriv,randomBytes} from "node:crypto";
import type {Pool} from "pg";
import {z} from "zod";
import {postgresTransaction} from "./postgres-transaction";
import {hash,xId,X_CALLBACK,X_ORIGINS,X_SCOPES,XProblem,type XEnvironment} from "./theme-x-contract";

const tokenResponse=z.object({access_token:z.string().min(1),refresh_token:z.string().min(1),expires_in:z.number().positive().max(31_536_000),scope:z.string()});
const person=z.object({id:xId,username:z.string().regex(/^\w{1,15}$/)});
const fields="id,text,author_id,created_at,entities";
const metricFields="public_metrics,non_public_metrics";
export type Access={token:string;ciphertext:string};
export type XRemotePost={id:string;author_id?:string;text?:string;created_at?:string;
  entities?:{urls?:{url:string;expanded_url?:string}[]};
  public_metrics?:Record<string,unknown>;non_public_metrics?:Record<string,unknown>};
export type XIdentity={id:string;username:string};
const retryDefault=60_000;

export class XRemoteError extends Error {
  constructor(public status:number,public reason:string,public retryAt?:number){super(reason);}
}
export function retryTime(headers:Headers,now:number){
  const raw=headers.get("retry-after"), reset=headers.get("x-rate-limit-reset");
  const wait=raw&&/^\d+$/.test(raw)?now+Number(raw)*1000:Date.parse(raw??"");
  return Math.max(now+30_000,Number.isFinite(wait)?wait:0,reset&&/^\d+$/.test(reset)?Number(reset)*1000:0,
    !raw&&!reset?now+retryDefault:0);
}
export class ThemeXAPI {
  constructor(private fetcher:typeof fetch=fetch,private now:()=>number=Date.now){}
  private async request(path:string,init:RequestInit={}){
    try{
      return await this.fetcher("https://api.x.com/2"+path,{...init,cache:"no-store",redirect:"error",signal:AbortSignal.timeout(12_000)});
    }catch{throw new XRemoteError(0,"communication");}
  }
  private async checked(response:Response,expected:number){
    const data=await response.json().catch(()=>null);
    if(response.status===expected&&data!==null)return data;
    const type=typeof data?.type==="string"?data.type:"";
    const reason=type.endsWith("/usage-capped")||type.endsWith("/credits-depleted")||response.status===402?"credits":
      response.status===429?"rate":response.status===401?"auth":response.status===403?"permission":
      response.status===404?"missing":response.status===400||response.status===422?"text":"communication";
    throw new XRemoteError(response.status,reason,reason==="rate"?retryTime(response.headers,this.now()):undefined);
  }
  async exchange(parameters:Record<string,string>,settings:OAuthConfig){
    const response=await this.request("/oauth2/token",{method:"POST",headers:{
      authorization:"Basic "+Buffer.from(encodeURIComponent(settings.clientId)+":"+encodeURIComponent(settings.clientSecret)).toString("base64"),
      "content-type":"application/x-www-form-urlencoded",
    },body:new URLSearchParams(parameters)});
    const tokens=tokenResponse.safeParse(await this.checked(response,200));
    if(!tokens.success||!X_SCOPES.every(s=>tokens.data.scope.split(/\s+/).includes(s)))throw new XRemoteError(200,"permission");
    return tokens.data;
  }
  async identity(token:string):Promise<XIdentity>{
    const data=await this.checked(await this.request("/users/me",{headers:this.auth(token)}),200);
    return person.parse(data.data);
  }
  private auth(token:string){return {authorization:"Bearer "+token};}
  async send(token:string,text:string){
    const response=await this.request("/tweets",{method:"POST",headers:{...this.auth(token),"content-type":"application/json"},body:JSON.stringify({text})});
    const result=xId.safeParse((await this.checked(response,201))?.data?.id);
    if(!result.success)throw new XRemoteError(201,"communication");
    return result.data;
  }
  async timeline(token:string,account:string,start:Date,end:Date):Promise<XRemotePost[]>{
    const q=new URLSearchParams({"tweet.fields":fields,start_time:start.toISOString(),end_time:end.toISOString(),max_results:"25"});
    const data=await this.checked(await this.request("/users/"+account+"/tweets?"+q,{headers:this.auth(token)}),200);
    // Densely populated windows and partial responses are ambiguous.
    return data.meta?.next_token||data.errors?.length?[]:Array.isArray(data.data)?data.data:[];
  }
  async post(token:string,id:string,metrics=false,privateMetrics=true):Promise<XRemotePost|null>{
    const q=new URLSearchParams({"tweet.fields":metrics?(privateMetrics?metricFields:"public_metrics"):fields});
    const data=await this.checked(await this.request("/tweets/"+id+"?"+q,{headers:this.auth(token)}),200);
    return data.data?.id===id?data.data:null;
  }
}
export type OAuthConfig={clientId:string;clientSecret:string;key:Buffer;callback:string};
export function oauthConfig(env:XEnvironment):OAuthConfig{
  const clientId=process.env.PLUNODE_X_CLIENT_ID,clientSecret=process.env.PLUNODE_X_CLIENT_SECRET;
  const key=Buffer.from(process.env.PLUNODE_X_ENCRYPTION_KEY??"","base64");
  if(!clientId||!clientSecret||key.length!==32||process.env.PLUNODE_X_ENVIRONMENT!==env)
    throw new XProblem(503,"OAUTH_CONFIG","XアプリのVPS設定と接続先を確認してください。");
  return {clientId,clientSecret,key,callback:X_ORIGINS[env]+X_CALLBACK};
}
function seal(value:string,key:Buffer,aad:string){
  const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",key,iv);
  cipher.setAAD(Buffer.from(aad));
  return Buffer.concat([iv,cipher.update(value,"utf8"),cipher.final(),cipher.getAuthTag()]).toString("base64");
}
function unseal(value:string,key:Buffer,aad:string){
  const bytes=Buffer.from(value,"base64");
  const decipher=createDecipheriv("aes-256-gcm",key,bytes.subarray(0,12));
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([decipher.update(bytes.subarray(12,-16)),decipher.final()]).toString("utf8");
}
const reconnect=new XProblem(409,"RECONNECT","Xの接続設定を開き、同じアカウントで再接続してください。");
type Tokens=z.infer<typeof tokenResponse>;
type Credential={ciphertext:string;expires_at:Date;reconnect:boolean;refresh_until:Date|null};
export class ThemeXCredentials {
  constructor(private pool:Pool,private env:XEnvironment,private api:ThemeXAPI,private config:OAuthConfig,
    private now:()=>number=Date.now){}
  async begin(actor:string,account:string|null){
    if(account&&!(await this.pool.query("SELECT 1 FROM theme_x.accounts WHERE environment=$1 AND id=$2",[this.env,account])).rowCount)
      throw new XProblem(404,"ACCOUNT","接続先のXアカウントを選んでください。");
    await this.pool.query("DELETE FROM theme_x.oauth_states WHERE expires_at<=now()");
    const state=randomBytes(32).toString("base64url"),verifier=randomBytes(48).toString("base64url"),digest=hash(state);
    await this.pool.query("INSERT INTO theme_x.oauth_states(digest,environment,actor,account_id,verifier,expires_at) VALUES($1,$2,$3,$4,$5,$6)",
      [digest,this.env,actor,account,seal(verifier,this.config.key,this.env+":"+digest),new Date(this.now()+10*60_000)]);
    const url=new URL("https://x.com/i/oauth2/authorize");
    url.search=new URLSearchParams({client_id:this.config.clientId,response_type:"code",redirect_uri:this.config.callback,
      scope:X_SCOPES.join(" "),state,code_challenge:Buffer.from(hash(verifier),"hex").toString("base64url"),code_challenge_method:"S256"}).toString();
    return url.toString();
  }
  async finish(actor:string,state:string,code:string){
    const digest=hash(state);
    const {rows}=await this.pool.query("DELETE FROM theme_x.oauth_states WHERE digest=$1 AND actor=$2 AND environment=$3 AND expires_at>now() RETURNING account_id,verifier",[digest,actor,this.env]);
    if(!rows.length||!code)throw new XProblem(400,"OAUTH_STATE","接続操作の有効期限または許可結果を確認してください。");
    const tokens=await this.api.exchange({grant_type:"authorization_code",code,redirect_uri:this.config.callback,
      code_verifier:unseal(rows[0].verifier,this.config.key,this.env+":"+digest)},this.config);
    const account=await this.api.identity(tokens.access_token);
    if(rows[0].account_id&&rows[0].account_id!==account.id)
      throw new XProblem(409,"ACCOUNT_MISMATCH","接続したXアカウントが以前のアカウントと異なります。");
    await postgresTransaction(this.pool,async c=>{
      await c.query("INSERT INTO theme_x.accounts(environment,id,username) VALUES($1,$2,$3) ON CONFLICT(environment,id) DO UPDATE SET username=EXCLUDED.username",
        [this.env,account.id,account.username]);
      const [ciphertext,expires]=this.encrypt(account.id,tokens);
      await c.query("INSERT INTO theme_x.credentials(environment,account_id,ciphertext,expires_at) VALUES($1,$2,$3,$4) ON CONFLICT(environment,account_id) DO UPDATE SET ciphertext=$3,expires_at=$4,reconnect=false,refresh_until=NULL",
        [this.env,account.id,ciphertext,expires]);
    });
    return account;
  }
  private encrypt(account:string,tokens:Tokens):[string,Date]{
    return [seal(JSON.stringify({access:tokens.access_token,refresh:tokens.refresh_token}),this.config.key,this.env+":"+account),
      new Date(this.now()+tokens.expires_in*1000)];
  }
  async access(account:string):Promise<Access>{
    const claim=await postgresTransaction(this.pool,async c=>{
      const row=(await c.query<Credential>("SELECT * FROM theme_x.credentials WHERE environment=$1 AND account_id=$2 FOR UPDATE",[this.env,account])).rows[0];
      if(row?.refresh_until&&+row.refresh_until>this.now())throw new XProblem(503,"REFRESHING","Xの接続を更新中です。");
      if(!row||row.reconnect)throw reconnect;
      const tokens=JSON.parse(unseal(row.ciphertext,this.config.key,this.env+":"+account)) as {access:string;refresh:string};
      const refresh=+row.expires_at<=this.now()+60_000;
      if(refresh)await c.query("UPDATE theme_x.credentials SET reconnect=true,refresh_until=now()+interval '30 seconds' WHERE environment=$1 AND account_id=$2",[this.env,account]);
      return {ciphertext:row.ciphertext,tokens,refresh};
    });
    if(!claim.refresh)return {ciphertext:claim.ciphertext,token:claim.tokens.access};
    try{
      const tokens=await this.api.exchange({grant_type:"refresh_token",refresh_token:claim.tokens.refresh},this.config);
      const [ciphertext,expires]=this.encrypt(account,tokens);
      const saved=await this.pool.query("UPDATE theme_x.credentials SET ciphertext=$3,expires_at=$4,reconnect=false,refresh_until=NULL WHERE environment=$1 AND account_id=$2 AND ciphertext=$5",
        [this.env,account,ciphertext,expires,claim.ciphertext]);
      if(saved.rowCount)return {ciphertext,token:tokens.access_token};
      // A new connection was saved while the old token was rotating.
      return await this.access(account);
    }catch{
      await this.fail(account,claim.ciphertext);
      throw reconnect;
    }
  }
  async fail(account:string,ciphertext:string){
    await this.pool.query("UPDATE theme_x.credentials SET reconnect=true,refresh_until=NULL WHERE environment=$1 AND account_id=$2 AND ciphertext=$3",[this.env,account,ciphertext]);
  }
}
