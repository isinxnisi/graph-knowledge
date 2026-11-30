import {createServer,type IncomingMessage,type ServerResponse} from 'node:http';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,readdir,rename,stat,writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {z} from 'zod';
import {KG_ADMIN_ORIGIN,PRODUCT_MANAGER_CODEX_FRAME,PRODUCT_MANAGER_FRAME,PRODUCT_MANAGER_PORT,PRODUCT_MANAGER_READY} from '../../lib/domain/kg-admin-products';
import {productAsin,productDetailCommand,productManualEdit,productMarkets,productPublishCommand,productRegistrationInput,productRegistrationRequest,type ManagedMarket,type ProductManagementBridgeCommand} from '../../lib/domain/product-management';
import {conversationPrompt} from '../../lib/domain/product-management-prompt';
import {prepareWithCodex} from './codex';
import {officialOrigin,officialProductRows,officialThemes} from '../../lib/server/product-management-public';

const port=z.coerce.number().int().min(1024).max(65535).parse(process.env.PLUNODE_PRODUCT_MANAGEMENT_PORT??PRODUCT_MANAGER_PORT);
const localOrigin=`http://127.0.0.1:${port}`;
const configPath=process.env.PLUNODE_PRODUCT_MANAGEMENT_CONFIG??join(homedir(),'.config','plunode','product-management.json');
const storage=process.env.PLUNODE_PRODUCT_MANAGEMENT_DATA??join(homedir(),'.local','share','plunode','product-management');
const settingsSchema=z.strictObject({origin:z.enum(['https://graph-beta.isinxnisi.com','https://plunode.net','http://127.0.0.1:3200']),token:z.string().min(32),
 transport:z.literal('http://127.0.0.1:3200').optional()}).refine(value=>!value.transport||value.origin==='https://graph-beta.isinxnisi.com');
const uuid=z.uuidv4();
const formalRegistrationInput=productRegistrationInput.extend({
 product:productRegistrationInput.shape.product.unwrap().pick({id:true}).optional(),
});
const workflowCheck=z.strictObject({
 themeId:productRegistrationInput.shape.themeId,step:z.union([z.literal(1),z.literal(2),z.literal(3)]),checked:z.boolean(),
});
const draftSchema=z.strictObject({id:uuid.optional(),jobId:uuid.optional(),themeId:z.string().min(1).max(200),themeRevision:z.number().int().positive(),
 product:productRegistrationInput.shape.product,market:productRegistrationInput.shape.market,
 link:z.string().max(2048),asin:z.string().max(10),productNote:productRegistrationInput.shape.productNote,image:z.strictObject({base64:z.string().min(8).max(11200000),
  provenance:z.strictObject({id:z.string().max(121),kind:z.enum(['','original','generated','licensed']),terms:z.string().max(2000)})}).optional(),
});
type SavedDraft=z.infer<typeof draftSchema>&{id:string;updatedAt:string;origin:string};
type ManualEdit=z.infer<typeof productManualEdit>;
type JobDiagnostics={
 stage:'link'|'theme'|'identification'|'save';
 themeId?:string;market?:ManagedMarket;asin?:string;
 amazon?:{status:number}|{error:'timeout'|'connection'};
};
type Job={id:string;origin:string;state:'preparing'|'submitting'|'submitted'|'saved'|'needs-input'|'failed';message:string;
 command?:z.infer<typeof productRegistrationRequest>|ManualEdit;diagnostics?:JobDiagnostics};
type Settings=z.infer<typeof settingsSchema>;

const productMatch=z.object({id:z.string(),revision:z.number().int().positive(),product:z.object({title:z.string()})});
const contextShape=z.object({id:z.string(),revision:z.number(),title:z.string(),nodes:z.array(z.object({kind:z.string(),id:z.string(),label:z.string()})),products:z.array(productMatch.passthrough())});
const resolveShape=z.object({asin:productAsin,metadataSource:z.string(),matches:z.array(productMatch)});
const statusShape=z.object({state:z.string(),reason:z.string().nullable().optional()});
const catalogueShape=z.object({items:z.array(z.object({
 id:z.string(),title:z.string(),revision:z.number().int().positive(),publishedRevision:z.number().int().positive().nullable(),
 working:z.array(z.unknown()),published:z.array(z.unknown()),
})),markets:z.record(z.string(),z.object({label:z.string(),host:z.string()}))});
class BridgeError extends Error{constructor(message:string,readonly code:string,readonly status:number){super(message);}}

async function settings(){
 try{return settingsSchema.parse(JSON.parse(await readFile(configPath,'utf8')));}
 catch{throw new BridgeError('Plunodeの商品管理接続を設定してください。','CONNECTION_REQUIRED',503);}
}
async function plunode(config:Settings,command:ProductManagementBridgeCommand){
 const response=await fetch((config.transport??config.origin)+'/api/site-operations/product-management',{method:'POST',redirect:'error',
  headers:{Authorization:'Bearer '+config.token,'Content-Type':'application/json'},body:JSON.stringify(command),signal:AbortSignal.timeout(40_000)});
 const value:unknown=await response.json().catch(()=>null);
 if(!response.ok||value&&typeof value==='object'&&'ok' in value&&value.ok===false){
  const message=z.object({message:z.string().max(1000),code:z.string()}).safeParse(value);
  throw new BridgeError(message.success?message.data.message:'Plunodeの商品管理APIに接続できません。',message.success?message.data.code:'API_UNAVAILABLE',response.ok?409:response.status);
 }
 return value;
}

async function storeLocal(name:string,data:unknown){
 await mkdir(storage,{recursive:true,mode:0o700});
 const file=join(storage,name),temporary=`${file}.${randomUUID()}.tmp`;
 await writeFile(temporary,JSON.stringify(data),{mode:0o600});
 await rename(temporary,file);
}
function store(kind:'draft'|'job',id:string,data:SavedDraft|Job){
 return storeLocal(`${kind}-${id}.json`,data);
}

async function catalogue(config:Settings|null,officialOnly:boolean){
 const bridge=officialOnly&&config?.origin!==officialOrigin?null:config;
 const [productData,official]=await Promise.all([
  bridge?plunode(bridge,{action:'list'}).then(value=>catalogueShape.parse(value)).catch(()=>null):null,
  officialThemes().catch(()=>null),
 ]);
 if(officialOnly&&!productData){
  const items=official?await officialProductRows(official):[];
  return {origin:officialOrigin,readOnly:true,productAvailable:items.every(item=>item.productsKnown),
   officialAvailable:official!==null,data:{markets:productMarkets,items}};
 }
 const entries=new Map(productData?.items.map(item=>[item.id,{...item,canManage:true,official:false,firstPublishedAt:null as string|null}]));
 if(official){
  for(const theme of official){
   const local=entries.get(theme.id);
   entries.set(theme.id,{
    ...local??{id:theme.id,revision:0,publishedRevision:null,working:[],published:[],canManage:false},
    title:theme.title,official:true,firstPublishedAt:theme.firstPublishedAt??null,
   });
  }
 }
 return {
  origin:bridge?.origin??null,readOnly:false,productAvailable:productData!==null,officialAvailable:official!==null,
  data:{markets:productData?.markets??productMarkets,items:[...entries.values()].filter(item=>!officialOnly||item.official)},
 };
}

async function workflow(){
 const files=await readdir(storage).catch((error:NodeJS.ErrnoException)=>{if(error.code==='ENOENT')return [];throw error;});
 const checks=await Promise.all(files.filter(name=>/^workflow-[a-f0-9]{64}-[123]\.json$/.test(name)).map(async name=>
  workflowCheck.parse(JSON.parse(await readFile(join(storage,name),'utf8')))));
 return checks.filter(item=>item.checked);
}
async function load<T>(kind:'draft'|'job',id:string){
 const raw=await readFile(join(storage,`${kind}-${uuid.parse(id)}.json`),'utf8').catch(error=>{
  if((error as NodeJS.ErrnoException).code==='ENOENT')return null;
  throw error;
 });
 return raw===null?null:JSON.parse(raw) as T;
}
const publicJob=({id,origin,state,message,command,diagnostics}:Job)=>({id,origin,state,message,diagnostics,manual:command?.action==='edit'});

async function jobHistory(origin:string){
 const entries=await readdir(storage,{withFileTypes:true}).catch((error:NodeJS.ErrnoException)=>{
  if(error.code==='ENOENT')return [];
  throw error;
 });
 const files=await Promise.all(entries.flatMap(entry=>{
  const match=/^job-([a-f0-9-]{36})\.json$/.exec(entry.name);
  if(!entry.isFile()||!match||!uuid.safeParse(match[1]).success)return [];
  return [stat(join(storage,entry.name)).then(info=>({id:match[1],modified:info.mtimeMs})).catch((error:NodeJS.ErrnoException)=>{
   if(error.code==='ENOENT')return null;
   throw error;
  })];
 }));
 const items=[];
 for(const file of files.filter(file=>file!==null).sort((a,b)=>b.modified-a.modified)){
  const job=await load<Job>('job',file.id).catch(error=>{if(error instanceof SyntaxError)return null;throw error;});
  if(job?.id!==file.id||job.origin!==origin)continue;
  const {id,state,message,diagnostics}=job;
  items.push({id,state,message,diagnostics,updatedAt:new Date(file.modified).toISOString()});
  if(items.length===20)break;
 }
 return items;
}

async function checkAmazonPage(market:ManagedMarket,asin:string):Promise<NonNullable<JobDiagnostics['amazon']>>{
 const signal=AbortSignal.timeout(4500);
 try{
  const response=await fetch('https://'+productMarkets[market].host+'/dp/'+asin,{signal,redirect:'manual'});
  void response.body?.cancel().catch(()=>{});
  return {status:response.status};
 }catch{
  return {error:signal.aborted?'timeout':'connection'};
 }
}

let running:string|null=null;

async function runJob(config:Settings,job:Job,input?:z.infer<typeof productRegistrationInput>){
 try{
  if(!job.command){
   if(!input)throw new Error('保存する商品情報を取得できませんでした。');
   const [contextResult,linkResult]=await Promise.allSettled([
    plunode(config,{action:'context',themeId:input.themeId}).then(value=>contextShape.parse(value)),
    plunode(config,{action:'resolve',link:input.link,market:input.market,asin:input.asin}).then(value=>resolveShape.parse(value)),
   ]);
   if(linkResult.status==='rejected')throw linkResult.reason;
   const link=linkResult.value;
   const diagnostics:JobDiagnostics={stage:'theme',themeId:input.themeId,market:input.market,asin:link.asin};
   job.diagnostics=diagnostics;
   if(contextResult.status==='rejected')throw contextResult.reason;
   const context=contextResult.value;
   const existing=input.product?context.products.find(p=>p.id===input.product?.id&&p.revision===input.product.revision):null;
   if(input.product&&!existing)throw new Error('対象商品の版が変わりました。最新の一覧を読み直してください。');
   if(link.matches.length>1||existing&&link.matches.some(match=>match.id!==existing.id))throw new Error('同じ販売地域・ASINで別の商品が登録されています。既存商品を確認してください。');
   const reused=!input.product?link.matches[0]:undefined;
   if(reused&&input.image)throw new Error('同じ商品・版が登録済みです。画像を外して再利用するか、既存商品の画像をご確認ください。');
   const {productNote,...registration}=input;
   if(!reused){
    diagnostics.stage='identification';
    await store('job',job.id,job);
   }
   const candidate=reused?null:await prepareWithCodex({theme:context.title,nodes:existing?[]:context.nodes,existing,
    market:input.market,source:link.metadataSource,asin:link.asin,productNote});
   if(candidate?.decision==='needs-input'||candidate&&!input.product&&!candidate.info){
    diagnostics.amazon=await checkAmazonPage(input.market,link.asin);
    job.state='needs-input';
    job.message=candidate.decision==='needs-input'&&candidate.message
     ?candidate.message:'商品名や版を特定する情報を取得できません。';
    return;
   }
   job.command={...registration,action:'apply',requestId:job.id,checkedAt:new Date().toISOString(),asin:link.asin,
    product:reused?{id:reused.id,revision:reused.revision}:input.product,info:input.product||reused?undefined:candidate?.info??undefined};
  }
  if(job.diagnostics)job.diagnostics.stage='save';
  job.state='submitting';job.message='Plunodeへ保存しています。';
  await store('job',job.id,job);
  const result=await plunode(config,job.command);
  if(job.command.action==='edit'&&z.object({unchanged:z.literal(true)}).safeParse(result).success){
   job.state='saved';job.message='登録済みのリンクと同じ内容です。';return;
  }
  if(statusShape.safeParse(result).data?.state==='staged'){
   job.state='saved';job.message='商品変更を保存しました。一覧の「公開待ち」から確認できます。';return;
  }
  job.state='submitted';job.message='Plunodeが受け付けました。商品変更の反映を確認しています。';
 }catch(error){
  job.state='failed';job.message=error instanceof Error?error.message:'商品登録が中断しました。';
 }finally{try{await store('job',job.id,job);}finally{running=null;}}
}

async function refreshJob(config:Settings,job:Job){
 if(job.origin!==config.origin)throw new BridgeError('この依頼を作った接続先に切り替えてください。','ORIGIN_CHANGED',409);
 if(job.command&&(job.state==='submitted'||running!==job.id&&['failed','submitting'].includes(job.state))){
  let result:ReturnType<typeof statusShape.parse>;
  try{result=statusShape.parse(await plunode(config,{action:'status',requestId:job.id}));}
  catch(error){if(error instanceof BridgeError&&error.code==='NOT_FOUND')return job;throw error;}
  job.state=['staged','published','published-with-issues'].includes(result.state)?'saved':
   ['needs-changes','cancelled'].includes(result.state)?'needs-input':'submitted';
  job.message=job.state==='saved'?'商品変更を保存しました。一覧から公開状態を確認できます。':result.reason??'Plunodeで確認中です。';
  await store('job',job.id,job);
 }
 if(job.state==='preparing'&&running!==job.id){
  job.state='failed';job.message='ローカルの処理が中断しました。下書きから再実行できます。';
  await store('job',job.id,job);
 }
 return job;
}

async function beginJob(config:Settings,id:string,input?:z.infer<typeof productRegistrationInput>,manual?:ManualEdit){
 const prior=await load<Job>('job',id);
 if(prior){
  if(manual&&JSON.stringify(prior.command)!==JSON.stringify(manual))throw new BridgeError('同じ受付IDに別の変更は送れません。','REQUEST_CHANGED',409);
  const current=await refreshJob(config,prior);
  const canRecheck=current.state==='needs-input'&&input&&!current.command;
  if(running===id||!canRecheck&&['submitted','saved','needs-input'].includes(current.state))return current;
 }
 if(running)throw new BridgeError('別の商品を処理中です。結果が出てから実行してください。','CODEX_BUSY',409);
 running=id;
 const command=prior?.command??manual;
 const diagnostics:JobDiagnostics=command
  ?{...prior?.diagnostics,stage:'save',themeId:command.themeId}
  :{stage:'link',themeId:input?.themeId,market:input?.market};
 const job:Job={id,origin:config.origin,state:'preparing',message:manual?'商品情報の変更を保存しています。':'ローカルのCodexで商品と掲載先を確認しています。',command,diagnostics};
 try{await store('job',id,job);}catch(error){running=null;throw error;}
 void runJob(config,job,input).catch(()=>{running=null;});
 return job;
}

async function json(request:IncomingMessage){
 if(!/^application\/json(?:;|$)/i.test(request.headers['content-type']??''))throw new BridgeError('JSONで送信してください。','INVALID_REQUEST',400);
 const chunks:Buffer[]=[];let bytes=0;
 for await(const chunk of request){bytes+=chunk.length;if(bytes>11_300_000)throw new BridgeError('画像は8MiBまでです。','IMAGE_TOO_LARGE',413);chunks.push(chunk);}
 return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
}
function response(res:ServerResponse,status:number,body:unknown){
 res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'}).end(JSON.stringify(body));
}

const htmlPath=new URL('./index.html',import.meta.url);
createServer(async(req,res)=>{
 const frameNavigation=req.method==='GET'&&(req.url===PRODUCT_MANAGER_FRAME||req.url===PRODUCT_MANAGER_CODEX_FRAME)
  &&req.headers['sec-fetch-mode']==='navigate'&&req.headers['sec-fetch-dest']==='iframe';
 const frameAncestor=frameNavigation?KG_ADMIN_ORIGIN:"'none'";
 res.setHeader('Cache-Control','private, no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Referrer-Policy','no-referrer');
 res.setHeader('Content-Security-Policy',`default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src blob:; connect-src 'self'; frame-ancestors ${frameAncestor}; form-action 'none'; base-uri 'none'`);
 // Only the document can be framed by the admin site. All data and write
 // routes still run in the companion's own origin.
 if(req.headers.host!==`127.0.0.1:${port}`||!frameNavigation&&['cross-site','same-site'].includes(req.headers['sec-fetch-site']??'')||req.method==='POST'&&req.headers.origin!==localOrigin){response(res,403,{message:'ローカルの商品管理から操作してください。'});return;}
 const url=new URL(req.url??'/',localOrigin);
 try{
  if(frameNavigation){
   if(url.pathname===PRODUCT_MANAGER_CODEX_FRAME){
    const html=await readFile(new URL('./codex-bridge.html',import.meta.url),'utf8');
    const marker=`<meta name="kg-admin-codex-parent" content="${KG_ADMIN_ORIGIN}">`;
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(html.replace('</head>',marker+'</head>'));return;
   }
   const html=await readFile(htmlPath,'utf8');
   const marker=`<meta name="kg-admin-attachment" content="${KG_ADMIN_ORIGIN}" data-ready="${PRODUCT_MANAGER_READY}">`;
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(html.replace('</head>',marker+'</head>'));return;
  }
  if(req.method==='GET'&&url.pathname==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(await readFile(htmlPath));return;}
  if(req.method==='GET'&&url.pathname==='/api/catalogue'){response(res,200,await catalogue(await settings().catch(()=>null),url.searchParams.get('scope')==='official'));return;}
  if(url.pathname==='/api/workflow'){
   if(req.method==='GET'){response(res,200,{checks:await workflow()});return;}
   if(req.method==='POST'){
    const check=workflowCheck.parse(await json(req));
    const key=createHash('sha256').update(check.themeId).digest('hex');
    await storeLocal(`workflow-${key}-${check.step}.json`,check);
    response(res,200,check);return;
   }
  }
  const config=await settings();
  if(req.method==='POST'&&url.pathname==='/api/product-detail'){
   const detail=productDetailCommand.parse(await json(req));
   response(res,200,await plunode(config,detail));return;
  }
  if(req.method==='POST'&&url.pathname==='/api/product-publish'){
   response(res,200,await plunode(config,productPublishCommand.parse(await json(req))));return;
  }
  if(req.method==='GET'&&url.pathname==='/api/drafts'){
   const files=await readdir(storage).catch((error:NodeJS.ErrnoException)=>{if(error.code==='ENOENT')return [];throw error;});
   const items=[];
   for(const name of files.filter(name=>/^draft-[a-f0-9-]{36}\.json$/.test(name))){
    const draft=await load<SavedDraft>('draft',name.slice(6,-5));
    if(draft?.origin===config.origin)items.push({id:draft.id,themeId:draft.themeId,market:draft.market,updatedAt:draft.updatedAt});
   }
   response(res,200,{items:items.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))});return;
  }
  const draftRoute=url.pathname.match(/^\/api\/drafts\/([a-f0-9-]+)$/i);
  if(req.method==='GET'&&draftRoute){
   const draft=await load<SavedDraft>('draft',draftRoute[1]);
   if(!draft||draft.origin!==config.origin)throw new BridgeError('下書きがありません。','NOT_FOUND',404);
   response(res,200,draft);return;
  }
  if(req.method==='POST'&&url.pathname==='/api/drafts'){
   const data=draftSchema.parse(await json(req));
   const prior=data.id?await load<SavedDraft>('draft',data.id):null;
   if(prior&&prior.origin!==config.origin)throw new BridgeError('下書きの接続先が異なります。','ORIGIN_CHANGED',409);
   const draft={...data,id:data.id??randomUUID(),origin:config.origin,updatedAt:new Date().toISOString()};
   await store('draft',draft.id,draft);response(res,200,{id:draft.id});return;
  }
  if(req.method==='POST'&&url.pathname==='/api/prompt'){
   const input=productRegistrationInput.parse(await json(req));
   response(res,200,{prompt:conversationPrompt(input,config.origin,randomUUID(),new Date().toISOString())});return;
  }
  if(req.method==='GET'&&url.pathname==='/api/jobs'){
   response(res,200,{items:await jobHistory(config.origin)});return;
  }
  const jobRoute=url.pathname.match(/^\/api\/jobs\/([a-f0-9-]+)$/i);
  if(req.method==='GET'&&jobRoute){
   const job=await load<Job>('job',jobRoute[1]);
   if(!job)throw new BridgeError('依頼がありません。','NOT_FOUND',404);
   response(res,200,publicJob(await refreshJob(config,job)));return;
  }
  if(req.method==='POST'&&url.pathname==='/api/jobs/formal'){
   if(config.origin!==officialOrigin)throw new BridgeError('正式商品の編集先が未接続です。開発PCの商品管理で接続先を確認してください。','ORIGIN_CHANGED',409);
   const {id,input}=z.strictObject({id:uuid,input:formalRegistrationInput}).parse(await json(req));
   let product:z.infer<typeof productRegistrationInput>['product'];
   if(input.product){
    const context=contextShape.parse(await plunode(config,{action:'context',themeId:input.themeId}));
    const match=context.products.find(item=>item.id===input.product?.id);
    if(!match)throw new BridgeError('正式テーマの作業中の商品情報を確認できません。一覧を読み直してください。','PRODUCT_NOT_IN_THEME',409);
    product={id:match.id,revision:match.revision};
   }
   const registration={...input,product};
   if(!await load<SavedDraft>('draft',id)){
    const draft={...registration,asin:input.asin??'',id,jobId:id,origin:config.origin,updatedAt:new Date().toISOString()};
    await store('draft',id,draft);
   }
   response(res,202,publicJob(await beginJob(config,id,registration)));return;
  }
  if(req.method==='POST'&&url.pathname==='/api/jobs'){
   const {id,input}=z.strictObject({id:uuid,input:productRegistrationInput}).parse(await json(req));
   response(res,202,publicJob(await beginJob(config,id,input)));return;
  }
  if(req.method==='POST'&&url.pathname==='/api/manual-edits'){
   const edit=productManualEdit.parse(await json(req));
   response(res,202,publicJob(await beginJob(config,edit.requestId,undefined,edit)));return;
  }
  const manualRetry=url.pathname.match(/^\/api\/manual-edits\/([a-f0-9-]+)\/retry$/i);
  if(req.method==='POST'&&manualRetry){
   const prior=await load<Job>('job',manualRetry[1]);
   if(prior?.command?.action!=='edit')throw new BridgeError('再試行できる商品変更がありません。','NOT_FOUND',404);
   response(res,202,publicJob(await beginJob(config,prior.id,undefined,prior.command)));return;
  }
  response(res,404,{message:'指定した操作はありません。'});
 }catch(error){
  if(error instanceof BridgeError){response(res,error.status,{code:error.code,message:error.message});return;}
  if(error instanceof z.ZodError||error instanceof SyntaxError){response(res,400,{message:'テーマ版、販売地域、リンク、画像の情報を確認してください。'});return;}
  response(res,502,{message:'商品管理に接続できません。接続設定とPlunodeの稼働を確認してください。'});
 }
}).listen(port,'127.0.0.1',()=>process.stdout.write(`Plunode KGデータ管理・商品管理 ${localOrigin}\n`));
