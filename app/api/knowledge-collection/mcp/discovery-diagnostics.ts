import {createHash} from 'node:crypto';
import {z} from 'zod';

const discoveryMethods=new Map([
  ['initialize','INITIALIZE'],['notifications/initialized','INITIALIZED'],['tools/list','TOOLS_LIST'],
]);
const classificationTools=[
  'list_theme_classifications','save_theme_tag','submit_theme','update_theme','prepare_theme_production_submission',
];
const discoveryResult=z.object({
  error:z.object({code:z.number().int().min(-2147483648).max(2147483647)}).optional(),
  result:z.object({
    protocolVersion:z.string().optional(),
    tools:z.array(z.object({name:z.string()}).passthrough()).optional(),
  }).optional(),
});
const MAX_DISCOVERY_BYTES=2_100_000;

export async function describeMcpDiscovery(response:Response){
  const contentType=response.headers.get('content-type')?.split(';')[0].trim();
  const format=contentType==='application/json'?'JSON':contentType==='text/event-stream'?'SSE':'OTHER';
  if(!response.body)return format+':NO_BODY';
  if(format==='OTHER')return format+':UNEXPECTED';
  const reader=response.body.getReader();
  const decoder=new TextDecoder();
  let bytes=0,raw='';
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      bytes+=value.byteLength;
      if(bytes>MAX_DISCOVERY_BYTES)return format+':TOO_LARGE';
      raw+=decoder.decode(value,{stream:true});
    }
    raw+=decoder.decode();
  }catch{return format+':UNREADABLE';}
  finally{void reader.cancel().catch(()=>{});}
  try{
    const frames=format==='SSE'
      ?raw.split(/\r?\n\r?\n/).map(frame=>frame.split(/\r?\n/).filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trimStart()).join('\n')).filter(Boolean)
      :[raw];
    if(!frames.length)return format+':NO_RPC';
    return format+':'+frames.flatMap(frame=>{
      const wire:unknown=JSON.parse(frame);
      return (Array.isArray(wire)?wire:[wire]).map(packet=>{
        const parsed=discoveryResult.safeParse(packet);
        if(!parsed.success)return 'UNEXPECTED_RPC';
        const {error,result}=parsed.data;
        if(error)return 'RPC_ERROR:'+error.code;
        if(result?.tools){
          const names=new Set(result.tools.map(tool=>tool.name));
          const present=classificationTools.map(name=>names.has(name)?1:0).join('');
          const hash=createHash('sha256').update(JSON.stringify(result.tools)).digest('hex');
          return ['TOOLS',result.tools.length,present,hash].join(':');
        }
        if(result?.protocolVersion)return 'PROTOCOL:'+(/^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(result.protocolVersion)?result.protocolVersion:'OTHER');
        return 'UNEXPECTED_RPC';
      });
    }).slice(0,3).join(',');
  }catch{return format+':UNPARSEABLE';}
}

export function mcpDiscoveryMethods(body:unknown){
  return (Array.isArray(body)?body:[body]).flatMap(entry=>{
    if(!entry||typeof entry!=='object'||!('method' in entry)||typeof entry.method!=='string')return [];
    const known=discoveryMethods.get(entry.method);
    return known?[known]:[];
  }).slice(0,3);
}

export function inspectMcpDiscovery(
  response:Response,
  headers:Headers,
  methods:string[],
  record:(stage:string,code:string)=>Promise<void>,
){
  if(methods.length){
    const copy=response.clone();
    return async()=>record('mcp-discovery-result',
      [methods.join(','),'HTTP_'+copy.status,await describeMcpDiscovery(copy)].join(':'));
  }
  if(response.status===401||response.status===403){
    const method=discoveryMethods.get(headers.get('mcp-method')??'')??'METHOD_UNKNOWN';
    const auth=headers.has('authorization')?'AUTH_PRESENT':'AUTH_ABSENT';
    return async()=>record('mcp-auth-rejected',[method,'HTTP_'+response.status,auth].join(':'));
  }
}
