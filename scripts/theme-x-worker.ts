import {setTimeout as wait} from "node:timers/promises";
import {Pool} from "pg";
import {oauthConfig,ThemeXAPI,ThemeXCredentials} from "../lib/server/theme-x-api";
import {X_ORIGINS,type XEnvironment} from "../lib/server/theme-x-contract";
import {publicThemeXVerifier} from "../lib/server/theme-x-publication";
import {ThemeXWorker} from "../lib/server/theme-x-worker";

async function main(){
  const env=process.env.PLUNODE_X_ENVIRONMENT as XEnvironment;
  const database=process.env.PLUNODE_X_DATABASE_URL;
  if(env!=="production"||process.env.PLUNODE_X_ENABLED!=="1"||process.env.MEMBER_ORIGIN!==X_ORIGINS[env]||!database)
    throw Error("X worker environment is disabled or invalid");
  const pool=new Pool({connectionString:database,max:4,connectionTimeoutMillis:5000,statement_timeout:15000});
  const stop=new AbortController();
  for(const event of ["SIGTERM","SIGINT"] as const)process.once(event,()=>stop.abort());
  try{
    const api=new ThemeXAPI(),credentials=new ThemeXCredentials(pool,env,api,oauthConfig(env));
    const worker=new ThemeXWorker(pool,env,api,credentials,publicThemeXVerifier(env));
    while(!stop.signal.aborted){
      try{
        await worker.expireLeases();
        await worker.heartbeat(null);
        await worker.sendOnce();
        if(!stop.signal.aborted)await worker.reconcileOnce();
        if(!stop.signal.aborted)await worker.metricsOnce();
      }catch{
        // API responses, exception detail and DSNs can contain credentials.
        console.error("X投稿ワーカーの処理に失敗しました。DB接続と稼働台帳を確認してください。");
        await worker.heartbeat("worker_error").catch(()=>{});
      }
      await wait(30_000,null,{signal:stop.signal}).catch(()=>{});
    }
  }finally{await pool.end();}
}
main().catch(()=>{console.error("X投稿ワーカーを起動できません。環境・秘密・DB設定を確認してください。");process.exitCode=1;});
