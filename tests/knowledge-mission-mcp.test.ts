import {expect,it,vi} from 'vitest';
import {randomUUID} from 'node:crypto';
import {createMissionMcpHandler} from '../lib/server/knowledge-mission-mcp';
import {chatGptClientUrl,signedMissionOAuthQuery} from '../lib/server/member/mission-oauth';
import {PROTOCOL_VERSION_META_KEY,CLIENT_INFO_META_KEY,CLIENT_CAPABILITIES_META_KEY} from '@modelcontextprotocol/server';

const rpc=(method:string,params:Record<string,unknown>)=>new Request('https://graph-beta.isinxnisi.com/api/knowledge-collection/mcp',{
 method:'POST',headers:{'content-type':'application/json','accept':'application/json, text/event-stream','mcp-protocol-version':'2026-07-28','mcp-method':method,...(typeof params.name==='string'?{'mcp-name':params.name}:{})},
 body:JSON.stringify({jsonrpc:'2.0',id:1,method,params:{...params,_meta:{[PROTOCOL_VERSION_META_KEY]:'2026-07-28',[CLIENT_INFO_META_KEY]:{name:'plunode-test',version:'1.0.0'},[CLIENT_CAPABILITIES_META_KEY]:{}}}}),
});
it('exposes only the five collection operations and their actual typed package contract',async()=>{
 const call=vi.fn(),handler=createMissionMcpHandler(call),res=await handler.fetch(rpc('tools/list',{}));
 expect(res.status,await res.clone().text()).toBe(200);const data=await res.json();
 expect(data.result.tools.map((t:{name:string})=>t.name)).toEqual(['claim_collection','observe_collection_sources','deliver_collection','finish_empty_collection','fail_collection']);
 const delivery=data.result.tools.find((t:{name:string})=>t.name==='deliver_collection');
 expect(delivery.inputSchema.properties.package.properties.items.items.properties.operation.enum).toContain('add-evidence');
 expect(call).not.toHaveBeenCalled();
});

it.each(['fresh','resumed','entity-only'])('keeps the legacy text and exposes the pinned claim context directly (%s)',async mode=>{
 const runId=randomUUID(),missionId=randomUUID();
 const themePin={id:'theme:webb',revision:12};
 const snapshot={
  theme:mode==='entity-only'?null:{...themePin,content:{title:'Webb'}},
  plan:{themeId:mode==='entity-only'?null:themePin.id,question:'Verify deployment events.'},
  entities:[],records:[{id:'record:deployment',revision:2}],
  recordDetails:[{id:'record:deployment',revision:2,content:{assertion:'公開資料の記録'.repeat(18_000)}}],
 };
 const packageIdentity={namespace:'mission.'+missionId,packageId:'run.'+runId,revision:1};
 const metadata={runId,missionId,planRevision:9,generation:2,expiresAt:'2026-12-04T09:51:00.000Z'};
 const lease={...metadata,snapshot,packageIdentity};
 const result=mode==='resumed'?{lease,resumed:true}:{result:{lease},replayed:false};
 const original={ok:true as const,result};
 const handler=createMissionMcpHandler(vi.fn().mockResolvedValue(original));
 const response=await handler.fetch(rpc('tools/call',{name:'claim_collection',arguments:{}}));
 const body=await response.json();
 expect(body.result.content[0]).toEqual({type:'text',text:JSON.stringify(original)});
 expect(body.result.isError).toBe(false);
 expect(body.result.structuredContent).toMatchObject({
  ok:true,runId,lease:metadata,themePin:mode==='entity-only'?null:themePin,packageIdentity,snapshot,
  ...(mode==='resumed'?{resumed:true}:{replayed:false}),
 });
 const start=JSON.stringify(body.result.structuredContent).slice(0,500);
 expect(start).toContain(runId);
 expect(start).toContain(JSON.stringify(mode==='entity-only'?null:themePin));
 expect(start).toContain(packageIdentity.packageId);
});

it.each([
 [{result:{lease:null,reason:'No visible anchor.'},replayed:false},{reason:'No visible anchor.'}],
 [{lease:null,reason:'Previous lease expired.'},{reason:'Previous lease expired.'}],
 [{recoveredDelivery:true,recoveredObservation:false,receiptId:'receipt',replayed:true},{recoveredDelivery:true,receiptId:'receipt',replayed:true}],
 [{recoveredDelivery:false,recoveredObservation:true,result:{observations:[{state:'first'}]}},{recoveredObservation:true,result:{observations:[{state:'first'}]}}],
])('retains no-work and saved-operation recovery results without exposing an actionable lease',async (result,expected)=>{
 const original={ok:true as const,result};
 const handler=createMissionMcpHandler(vi.fn().mockResolvedValue(original));
 const response=await handler.fetch(rpc('tools/call',{name:'claim_collection',arguments:{}}));
 const body=await response.json();
 expect(body.result.content[0].text).toBe(JSON.stringify(original));
 expect(body.result.structuredContent).toMatchObject({ok:true,runId:null,lease:null,themePin:null,snapshot:null,packageIdentity:null,...expected});
});

it('preserves the error flag and the readable repair code in both MCP result formats',async()=>{
 const original={ok:false as const,code:'MISSION_BUSY'};
 const handler=createMissionMcpHandler(vi.fn().mockResolvedValue(original));
 const response=await handler.fetch(rpc('tools/call',{name:'claim_collection',arguments:{}}));
 const body=await response.json();
 expect(body.result.isError).toBe(true);
 expect(body.result.structuredContent).toEqual(original);
 expect(body.result.content[0].text).toBe(JSON.stringify(original));
});

it('keeps the legacy text result on the 2025 Streamable HTTP protocol',async()=>{
 const original={ok:true as const,result:{result:{lease:null},replayed:false}};
 const handler=createMissionMcpHandler(vi.fn().mockResolvedValue(original));
 const response=await handler.fetch(new Request('https://graph-beta.isinxnisi.com/api/knowledge-collection/mcp',{
  method:'POST',headers:{'content-type':'application/json',accept:'application/json, text/event-stream','mcp-protocol-version':'2025-06-18'},
  body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'claim_collection',arguments:{}}}),
 }));
 expect(response.status,await response.clone().text()).toBe(200);
 expect(response.headers.get('content-type')).toContain('text/event-stream');
 const line=(await response.text()).split(/\r?\n/).find(line=>line.startsWith('data: '));
 expect(line).toBeDefined();
 const body=JSON.parse(line!.slice('data: '.length));
 expect(body.result.content[0]).toEqual({type:'text',text:JSON.stringify(original)});
 expect(body.result.structuredContent).toMatchObject({ok:true,lease:null});
});

it('binds a tool execution to the run and does not pass client-supplied credentials or paths',async()=>{
 const call=vi.fn().mockResolvedValue({ok:true,result:{state:'empty'}}),handler=createMissionMcpHandler(call),runId=randomUUID();
 const res=await handler.fetch(rpc('tools/call',{name:'finish_empty_collection',arguments:{runId,summary:'Checked the allowed public sources.'}}));
 expect(res.status,await res.clone().text()).toBe(200);expect(call).toHaveBeenCalledWith({action:'empty',runId,summary:'Checked the allowed public sources.'});
 expect((await res.json()).result.structuredContent).toEqual({ok:true,result:{state:'empty'}});
 call.mockClear();await handler.fetch(rpc('tools/call',{name:'claim_collection',arguments:{file:'/etc/passwd'}}));expect(call).not.toHaveBeenCalled();
});
it('allows only the verified ChatGPT client identity document, not arbitrary metadata fetches',()=>{
 expect(chatGptClientUrl('https://chatgpt.com/oauth/client.json')).toBe(true);
 for(const u of ['http://chatgpt.com/oauth/client.json','https://chatgpt.com.evil.example/oauth/client.json','http://127.0.0.1/private','https://chatgpt.com/oauth/client.json?key=secret'])expect(chatGptClientUrl(u)).toBe(false);
 const params=new URLSearchParams('client_id=trusted&ba_param=client_id&sig=signed&page=injected');
 expect(signedMissionOAuthQuery(params)).toBe('client_id=trusted&ba_param=client_id&sig=signed');
});

it.each(['missing','mismatched','missing-reason'])('requires existing-target metadata before durable intake (%s)',async mode=>{
 const call=vi.fn().mockResolvedValue({ok:true,result:{receiptId:'receipt'}}),handler=createMissionMcpHandler(call),runId=randomUUID();
 const record={kind:'note',assertion:'An existing fact.',evidence:[{id:'proof',source:{id:'s',revision:1},locator:'Description',excerpt:'An existing fact.'}]};
 const about={kind:'record',id:'target',revision:2};
 const item={key:'proof',operation:mode==='missing-reason'?'correct-record':'add-evidence',about,record,...(mode!=='missing'?{correction:{id:'target',revision:mode==='mismatched'?1:2}}:{})};
 const pkg={format:'plunode-knowledge-package',schemaVersion:1,namespace:'mission.fixture',packageId:'run.fixture',revision:1,sources:[{id:'s',content:{title:'Source',url:'https://science.nasa.gov/source'}}],items:[item]};
 const invalid=await handler.fetch(rpc('tools/call',{name:'deliver_collection',arguments:{runId,package:pkg}}));
 const rejected=await invalid.json();expect(rejected.result?.isError||rejected.error).toBeTruthy();expect(call).not.toHaveBeenCalled();
 const repaired={...pkg,items:[{...item,correction:{id:'target',revision:2},...(mode==='missing-reason'?{reason:'The source corrects this fixed version.'}:{})}]};
 const accepted=await handler.fetch(rpc('tools/call',{name:'deliver_collection',arguments:{runId,package:repaired}}));
 expect(accepted.status,await accepted.clone().text()).toBe(200);expect(call).toHaveBeenCalledWith(expect.objectContaining({action:'deliver',runId,package:expect.objectContaining({items:[expect.objectContaining({about,correction:{id:'target',revision:2}})]})}));
});

it('summarizes production discovery without retaining RPC content or writing to the tool path',async()=>{
 const {describeMcpDiscovery,inspectMcpDiscovery,mcpDiscoveryMethods}=await import('../app/api/knowledge-collection/mcp/discovery-diagnostics');
 const handler=createMissionMcpHandler(vi.fn(),{call:vi.fn(),automationEnabled:true});
 const result=await handler.fetch(rpc('tools/list',{}));
 expect(result.status).toBe(200);
 const summary=await describeMcpDiscovery(result.clone());
 expect(summary).toMatch(/^JSON:TOOLS:\d+:11111:[a-f0-9]{64}$/);
 expect((await result.json()).result.tools.map((tool:{name:string})=>tool.name)).toContain('save_theme_tag');
 const sse=new Response('event: message\r\ndata: {"jsonrpc":"2.0","error":{"code":-32603,"message":"example-secret"}}\r\n\r\n',{
  status:200,headers:{'Content-Type':'text/event-stream; charset=utf-8'},
 });
 expect(await describeMcpDiscovery(sse)).toBe('SSE:RPC_ERROR:-32603');
 const record=vi.fn();
 const rejection=inspectMcpDiscovery(new Response(null,{status:401}),new Headers({'mcp-method':'tools/list',authorization:'Bearer example-secret'}),[],record);
 await rejection?.();
 expect(record).toHaveBeenCalledExactlyOnceWith('mcp-auth-rejected','TOOLS_LIST:HTTP_401:AUTH_PRESENT');
 record.mockClear();
 const discovery=mcpDiscoveryMethods([{jsonrpc:'2.0',method:'tools/list',params:{opaque:'example-secret'}},{method:'tools/call'}]);
 await inspectMcpDiscovery(await handler.fetch(rpc('tools/list',{})),new Headers(),discovery,record)?.();
 expect(record).toHaveBeenCalledExactlyOnceWith('mcp-discovery-result','TOOLS_LIST:HTTP_200:'+summary);
 expect(JSON.stringify(record.mock.calls)).not.toContain('example-secret');
});
