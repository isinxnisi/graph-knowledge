import {afterAll,expect,it,vi} from "vitest";
import {Pool} from "pg";
import {randomUUID} from "node:crypto";
import {migrateMemberDatabase} from "../lib/server/member/migrate";
import {operateThemeMedia,publicThemeMedia} from "../lib/server/theme-media-http";
import {withPublishedThemeMedia} from "../lib/server/published-theme-media";
import type {KnowledgeThemeRead} from "../lib/domain/knowledge-theme-reader";
import type {MediaChange,MediaSlot} from "../lib/domain/theme-media";
const fixture=vi.hoisted(()=>({reader:vi.fn(),videos:vi.fn(),operator:vi.fn(),runtime:vi.fn()}));
vi.mock("server-only",()=>({}));
vi.mock("../lib/server/member/runtime",()=>({memberRuntime:fixture.runtime}));
vi.mock("../lib/server/theme-operator-preview",()=>({themeOperator:fixture.operator}));
vi.mock("../lib/server/knowledge-publication-preview",()=>({knowledgePublicationPreview:async()=>({theme:fixture.reader,themes:async()=>({themes:[{id:"theme",revision:latest,title:"Fixture"}]})})}));
vi.mock("../lib/server/knowledge-read-runtime",()=>({knowledgeReadGuard:()=>{}}));
vi.mock("../lib/server/theme-media-youtube",async importOriginal=>({...await importOriginal<typeof import("../lib/server/theme-media-youtube")>(),checkedVideos:fixture.videos}));
const origin="https://graph-beta.isinxnisi.com";
const endpoint=origin+"/api/site-operations/theme-media";
let pool:Pool,latest=2;
const slot:MediaSlot={id:"film",kind:"video",format:"landscape",positions:[{kind:"theme"},{kind:"record",id:"record",revision:1}],editions:{ja:{videoId:"oneVideo001"},en:{videoId:"twoVideo002"}}};
const payload=(generation:number,slots:MediaSlot[],revision=2):MediaChange=>({action:"save",requestId:randomUUID(),themeId:"theme",revision,expectedGeneration:generation,slots});
const readSettings=()=>operateThemeMedia(new Request(endpoint+"?themeId=theme&revision=2",{headers:{origin}}));
const post=(value:MediaChange, scoped=false)=>
  operateThemeMedia(new Request(endpoint,{method:"POST",headers:{origin,"content-type":"application/json",...(scoped ? {
    authorization:"Bearer "+"s".repeat(32),"x-plunode-media-environment":"beta",
  } : {})},body:JSON.stringify(value)}));
const getPublic=()=>publicThemeMedia(new Request(origin+"/api/knowledge/theme-media?themeId=theme&revision=2&language=ja"));
function publication(revision:number):KnowledgeThemeRead{
  return {theme:{id:"theme",revision,content:{title:"Fixture",description:"",reading:[]}},snapshot:{entities:[],records:[{id:"record",revision:1,content:{assertion:"Record",times:[]}}]},records:[]} as unknown as KnowledgeThemeRead;
}
it("serves localized media and its poster on a public revision with untranslated text",async()=>{
  const read=publication(2);
  const query=vi.fn().mockResolvedValue({rows:[{generation:1,slots:[slot]}]});
  fixture.runtime.mockReturnValue({pool:{query}});
  fixture.reader.mockResolvedValueOnce(read);
  const english={title:"English",videoId:"twoVideo002",privacy:"unlisted",duration:20,thumbnail:"https://i.ytimg.com/example.jpg"};
  fixture.videos.mockResolvedValue(new Map([["en:twoVideo002",english]]));
  const bundled=await withPublishedThemeMedia(read,"en");
  expect(bundled.publishedMedia).toMatchObject({language:"en",slides:[{id:"film",editions:{en:english}}]});
  const request=new Request(origin+"/api/knowledge/theme-media/poster?themeId=theme&revision=2&language=en&id=twoVideo002");
  const fetchPoster=vi.fn().mockResolvedValue(new Response("image",{headers:{"Content-Type":"image/jpeg"}}));
  vi.stubGlobal("fetch",fetchPoster);
  try{
    expect((await publicThemeMedia(request,true)).status).toBe(200);
    expect(fixture.reader).toHaveBeenLastCalledWith({themeId:"theme",revision:2,language:"en"},{localeEdition:true});
    fixture.reader.mockRejectedValueOnce(Object.assign(Error("Not public"),{status:404}));
    expect((await publicThemeMedia(request,true)).status).toBe(404);
    expect(fetchPoster).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledTimes(2);
  }finally{vi.unstubAllGlobals();}
});
it("only accepts private placements from the authenticated studio and keeps them out of public slides",async()=>{
  const query=vi.fn().mockResolvedValue({rows:[]});
  fixture.runtime.mockReturnValue({pool:{query},config:{origin}});
  fixture.reader.mockResolvedValue(publication(2));
  fixture.operator.mockResolvedValue("user");
  fixture.videos.mockResolvedValue(new Map());
  vi.stubEnv("SITE_OPERATIONS_ENABLED","1");
  vi.stubEnv("PLUNODE_THEME_MEDIA_TOKEN","s".repeat(32));
  vi.stubEnv("PLUNODE_THEME_MEDIA_ENVIRONMENT","beta");
  try{
    const privateSlot:MediaSlot={...slot,editions:{ja:{videoId:"oneVideo001"}}};
    const preview:MediaChange={...payload(0,[privateSlot]),action:"preview",privateVideos:[{lang:"ja",videoId:"oneVideo001"}]};
    expect((await post(preview)).status).toBe(409);
    expect((await post({...preview,privateVideos:[{lang:"en",videoId:"oneVideo001"}]},true)).status).toBe(409);
    const scoped=await post(preview,true);
    expect(scoped.status).toBe(200);
    expect((await scoped.json()).slides).toEqual({ja:[],en:[]});
  }finally{vi.unstubAllEnvs();}
});
// Only run against a disposable localhost database explicitly named for this suite.
const testUrl=process.env.THEME_MEDIA_TEST_DATABASE;
it.skipIf(!testUrl)("persists exactly once, protects competing operators, serves pinned editions and can detach old media",async()=>{
  const url=new URL(testUrl!);
  if(url.hostname!=="127.0.0.1"||url.pathname!=="/theme_media_test")throw Error("Refusing non-fixture database");
  const schema="media_"+randomUUID().replaceAll("-","");
  pool=new Pool({connectionString:url.toString(),max:5,options:"-c search_path="+schema+",public"});
  await pool.query("CREATE SCHEMA "+schema);
  const stages=Array(38).fill(false);stages[0]=true;stages[1]=true;stages[37]=true;
  await migrateMemberDatabase(pool,...stages);
  await migrateMemberDatabase(pool,...stages);
  expect((await pool.query("SELECT name FROM member_migration ORDER BY name")).rows.map(r=>r.name).at(-1)).toBe("051-theme-media.sql");
  fixture.runtime.mockReturnValue({config:{origin},pool});
  fixture.operator.mockResolvedValue("user");
  fixture.reader.mockImplementation(async({themeId,revision})=>{if(themeId!=="theme"||revision&&revision>latest)throw Object.assign(Error(),{status:404});return publication(revision??latest);});
  fixture.videos.mockResolvedValue(new Map([["ja:oneVideo001",{title:"Japanese",videoId:"oneVideo001",privacy:"unlisted",duration:22}],["en:twoVideo002",{title:"English",videoId:"twoVideo002",privacy:"public",duration:20}]]));
  vi.stubEnv("SITE_OPERATIONS_ENABLED","1");
  expect((await (await readSettings()).json()).generation).toBe(0);
  const first=payload(0,[slot]);
  const responses=await Promise.all([post(first),post(first)]);
  expect(responses.map(r=>r.status)).toEqual([200,200]);
  expect((await Promise.all(responses.map(r=>r.json()))).map(r=>r.replayed).sort()).toEqual([false,true]);
  expect((await (await getPublic()).json()).slides).toMatchObject([{id:"film",editions:{ja:{title:"Japanese"},en:{title:"English"}}}]);
  expect((await post({...first,slots:[]})).status).toBe(409);
  expect((await post(payload(0,[]))).status).toBe(409);
  const preview=payload(1,[]);preview.action="preview";
  expect((await (await post(preview)).json()).slides.ja).toEqual([]);
  expect((await (await getPublic()).json()).slides).toHaveLength(1);
  vi.stubEnv("PLUNODE_THEME_MEDIA_TOKEN","s".repeat(32));
  vi.stubEnv("PLUNODE_THEME_MEDIA_ENVIRONMENT","beta");
  const pending:MediaSlot={...slot,id:"scheduled",editions:{ja:{videoId:"newVideo003"}}};
  const privateSlot:MediaSlot={...slot,id:"private",editions:{ja:{videoId:"privVideo04"}}};
  const reservation={...payload(1,[slot,pending,privateSlot]),privateVideos:[{lang:"ja" as const,videoId:"privVideo04"}],scheduledVideos:[
    {lang:"ja" as const,videoId:"newVideo003",publishAt:new Date(Date.now()+3600_000).toISOString()},
  ]};
  expect((await post(reservation)).status).toBe(409);
  expect((await post({...reservation,scheduledVideos:[
    {...reservation.scheduledVideos[0],publishAt:"2020-01-01T00:00:00Z"},
  ]},true)).status).toBe(409);
  const previewReservation=await post({...reservation,action:"preview"},true);
  expect(previewReservation.status).toBe(200);
  expect((await previewReservation.json()).slides.ja.map((item:{id:string})=>item.id)).toEqual(["film"]);
  expect((await post(reservation,true)).status).toBe(200);
  expect((await (await readSettings()).json()).slots).toEqual([slot,pending,privateSlot]);
  expect((await (await getPublic()).json()).slides.map((item:{id:string})=>item.id)).toEqual(["film"]);
  const checked=await fixture.videos();
  fixture.videos.mockResolvedValue(new Map([...checked,[
    "ja:newVideo003",{title:"Now playing",videoId:"newVideo003",privacy:"public",duration:54},
  ]]));
  expect((await (await post({...reservation,scheduledVideos:undefined,privateVideos:undefined},true)).json()).replayed).toBe(true);
  expect((await (await getPublic()).json()).slides).toMatchObject([{id:"film"},
    {id:"scheduled",editions:{ja:{title:"Now playing"}}}]);
  fixture.videos.mockResolvedValue(new Map([...(await fixture.videos()),[
    "ja:privVideo04",{title:"Made public later",videoId:"privVideo04",privacy:"public",duration:30},
  ]]));
  expect((await (await getPublic()).json()).slides).toMatchObject([{id:"film"},{id:"scheduled"},
    {id:"private",editions:{ja:{title:"Made public later"}}}]);
  latest=3;
  expect((await (await readSettings()).json())).toMatchObject({latestRevision:3,previousPlacements:[{revision:2,slotCount:3}]});
  expect((await (await getPublic()).json()).slides).toHaveLength(3);
  expect((await post(payload(2,[slot,{...slot,id:"second"}]))).status).toBe(409);
  fixture.videos.mockRejectedValue(Error("Offline"));
  expect((await (await getPublic()).json()).slides).toEqual([]);
  expect((await post(payload(2,[]))).status).toBe(200);
  expect((await pool.query("SELECT * FROM site_theme_media_receipt")).rowCount).toBe(3);
});
afterAll(async()=>{await pool?.end();vi.unstubAllEnvs();});
