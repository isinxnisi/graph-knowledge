import {readFile} from "node:fs/promises";
import {it,expect,vi} from "vitest";
import sharp from "sharp";
import input from "../data/theme-reading-webb.json";
import {themeOgpContent,themeOgpEdition} from "../lib/server/theme-ogp-content";
import {renderThemeOgp,themeReadingImage} from "../lib/server/theme-reading-image";
import {hasThemeLocale} from "../lib/domain/theme-locale";
import type {KnowledgeThemeRead} from "../lib/domain/knowledge-theme-reader";

const mocks=vi.hoisted(()=>({read:vi.fn(),asset:vi.fn(),setting:vi.fn()}));
vi.mock("server-only",()=>({}));
vi.mock("../lib/server/theme-reading-page",()=>({publicThemeRead:mocks.read,hasThemeLocale:()=>true}));
vi.mock("../lib/server/member/runtime",()=>({memberRuntime:()=>({pool:{query:mocks.asset}})}));
vi.mock("../lib/server/theme-ogp-settings",()=>({themeOgpSetting:mocks.setting}));

const basic={
  theme:{id:input.id,revision:1,content:{title:input.title,description:input.description}},
  snapshot:{records:[],entities:[],sources:[]},displayTranslations:[],
} as unknown as KnowledgeThemeRead;

it("固定版の実画像を1200×630 PNGに描画し、旧配色URLを維持する",async()=>{
  const read=structuredClone(basic);
  mocks.read.mockResolvedValue(read);
  mocks.setting.mockImplementation(async (_:string,generation:number)=>generation===0?{generation,palette:"light"}:
    generation===1?{generation,palette:"dark"}:null);
  const version=new URLSearchParams({revision:"1",ogp:"0",template:"1",edition:themeOgpEdition(themeOgpContent(read,"ja"))});
  const light=await themeReadingImage(input.id,"ja",version);
  const original=Buffer.from(await light.arrayBuffer());
  expect(await sharp(original).metadata()).toMatchObject({format:"png",width:1200,height:630});
  expect(light.headers.get("cache-control")).toBe("no-store");
  version.set("ogp","1");
  expect(Buffer.from(await (await themeReadingImage(input.id,"ja",version)).arrayBuffer()).equals(original)).toBe(false);
  version.set("ogp","0");
  expect(Buffer.from(await (await themeReadingImage(input.id,"ja",version)).arrayBuffer()).equals(original)).toBe(true);
  read.displayTranslations=[{target:{kind:"theme",id:input.id,revision:1,field:"title"},
    originalText:input.title,text:"承認後に更新された題名",language:"ja"}] as KnowledgeThemeRead["displayTranslations"];
  expect((await themeReadingImage(input.id,"ja",version)).status).toBe(404);
  mocks.read.mockRejectedValue({status:410});
  expect((await themeReadingImage(input.id,"ja",version)).status).toBe(404);
},25_000);

it("同じ固定版の英語導入文で英語カードを出し、題名と年表の言語条件は維持する",()=>{
  const read=structuredClone(basic);
  const lead="The observatory was designed to unfold in space.";
  read.theme.content.reading=[{locale:"en",hook:"",lead,entityNotes:[],records:[]}];
  expect(hasThemeLocale(read,"en")).toBe(false);
  read.displayTranslations=[{target:{kind:"theme",id:input.id,revision:1,field:"title"},
    originalText:input.title,text:"How Webb Unfolded in Space",language:"en"}] as KnowledgeThemeRead["displayTranslations"];
  expect(hasThemeLocale(read,"en")).toBe(true);
  expect(themeOgpContent(read,"en")).toMatchObject({title:"How Webb Unfolded in Space",intro:lead});
  read.snapshot.records.push({id:"record:fixture",revision:1,content:{
    assertion:"2021年に打ち上げた。",times:[{id:"date",time:{kind:"calendar",from:"2021-12-25"}}],
  }} as KnowledgeThemeRead["snapshot"]["records"][number]);
  expect(hasThemeLocale(read,"en")).toBe(false);
  read.snapshot.records=[];
  read.theme.content.reading=[{locale:"ja",hook:"",lead:"日本語の導入文",entityNotes:[],records:[]}];
  expect(hasThemeLocale(read,"en")).toBe(false);
});

it("DBのWebP、長い日英、取得失敗、年表0件または1件を描画できる",async()=>{
  const image=themeOgpContent(basic,"ja").image!;
  const bytes=await sharp(await readFile("public"+image.src)).webp().toBuffer();
  const id="a".repeat(64);
  const stored={...image,id,src:"/api/knowledge/product-images/"+id,focus:"90% 10%"};
  mocks.asset.mockResolvedValueOnce({rows:[{bytes}]}).mockRejectedValueOnce(Error("offline"));
  const ja={title:"とても長い日本語の題名".repeat(30),intro:"説明文が長い場合。".repeat(60),image:stored,
    events:[{date:"期間：1970 → 1974",title:"長い年表の見出し".repeat(30)}]};
  const en={title:"English titles with very long words ".repeat(40),intro:"An introduction without a cover image. ".repeat(40),image:undefined,events:[]};
  for(const [content,locale,palette] of [[ja,"ja","light"],[ja,"ja","dark"],[en,"en","dark"]] as const){
    const png=Buffer.from(await (await renderThemeOgp(content,palette,locale)).arrayBuffer());
    expect(await sharp(png).metadata()).toMatchObject({format:"png",width:1200,height:630});
  }
  expect(mocks.asset).toHaveBeenCalledWith(expect.stringContaining("AND t.published"),[id]);
},25_000);
