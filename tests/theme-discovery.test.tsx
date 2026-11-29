// @vitest-environment jsdom
import {UiLocaleProvider} from "../lib/client/ui-locale";
import React,{useState} from "react";
import {act,cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {HomeThemes,useHomeThemes,ThemeSearchPanel,initialThemeCriteria,ThemeLink,FeaturedThemeRail} from "../components/ThemeDiscovery";
import {knowledgeThemeTypeLabel,type KnowledgeThemeSummary} from "../lib/domain/knowledge-theme-reader";
const graph:KnowledgeThemeSummary={id:"graph",revision:2,title:"制作のつながり",description:"関係だけのテーマ",hasTimeline:false,hasRelations:true,entityIds:[],initialView:"graph",publishedAt:"2026-11-02T00:00:00.000Z"};
const timeline:KnowledgeThemeSummary={...graph,id:"timeline",title:"展開の年表",hasTimeline:true,initialView:"timeline"};
const reply=(body:unknown)=>({ok:true,status:200,json:async()=>body});
async function tick(){await act(()=>vi.advanceTimersByTimeAsync(260));}
beforeEach(()=>vi.useFakeTimers());
afterEach(()=>{cleanup();vi.useRealTimers();vi.unstubAllGlobals();});
it("年表・関係図・解説を開く前に区別し、正規URLのリンクとクリック時の固定版を持つ",()=>{
 const open=vi.fn();render(<ThemeLink theme={timeline} onOpen={open}/>);
 expect(screen.getByText("年表・関係図")).toBeTruthy();
 const link=screen.getByRole("link");expect(link.getAttribute("href")).toBe("/t/timeline");
 fireEvent.click(link);expect(open).toHaveBeenCalledWith({id:"timeline",revision:2});
 expect(knowledgeThemeTypeLabel(graph)).toBe("関係図");
 expect(knowledgeThemeTypeLabel({...timeline,hasRelations:false})).toBe("年表");
 expect(knowledgeThemeTypeLabel({...graph,hasRelations:false})).toBe("解説");
});
it("TOPの初期HTML用データはAPIの応答を待たず、紹介と新着に同時表示する",async()=>{
 const fetcher=vi.fn(()=>new Promise(()=>{}));vi.stubGlobal("fetch",fetcher);
 function Home(){const state=useHomeThemes({featured:[timeline,graph],recent:[graph],total:2});return <HomeThemes state={state} onOpen={vi.fn()} onBrowse={vi.fn()}/>;}
 render(<Home/>);
 expect(screen.getByRole("heading",{name:"紹介テーマ"})).toBeTruthy();
 expect(screen.getByRole("heading",{name:"新着テーマ"})).toBeTruthy();
 expect(screen.getByText("2026-11-02")).toBeTruthy();
 expect(screen.getByRole("list",{name:/紹介テーマ/}).children).toHaveLength(2);
 expect(fetcher).not.toHaveBeenCalled();
 await act(()=>vi.advanceTimersByTimeAsync(30000));expect(fetcher).toHaveBeenCalledTimes(1);
});
it("検索条件を変えた瞬間から旧結果を操作不可にし、遅い旧応答で上書きしない",async()=>{
 let release!:(v:ReturnType<typeof reply>)=>void;
 vi.stubGlobal("fetch",vi.fn((url:string)=>{const q=new URL(url,"http://localhost").searchParams.get("q");return q==="遅い"?new Promise(r=>{release=r;}):Promise.resolve(reply({themes:q==="年表"?[timeline]:[graph]}));}));
 function Panel(){const [criteria,setCriteria]=useState(initialThemeCriteria);return <ThemeSearchPanel criteria={criteria} onChange={setCriteria} onOpen={vi.fn()}/>;}
 render(<Panel/>);await tick();
 expect(screen.getByText(graph.title)).toBeTruthy();
 fireEvent.change(screen.getByRole("textbox"),{target:{value:"遅い"}});
 expect(screen.getByText(graph.title).closest("[inert]")?.hasAttribute("inert")).toBe(true);
 await tick();fireEvent.change(screen.getByRole("textbox"),{target:{value:"年表"}});await tick();
 expect(screen.getByText(timeline.title)).toBeTruthy();
 await act(async()=>release(reply({themes:[graph]})));
 expect(screen.queryByText(graph.title)).toBeNull();
});
it("表示内容・並び順と名前を同じ検索へ渡し、解除できる",async()=>{
 const requests:URLSearchParams[]=[];vi.stubGlobal("fetch",vi.fn(async(url:string)=>{requests.push(new URL(url,"http://localhost").searchParams);return reply({themes:[]});}));
 function Panel(){const [criteria,setCriteria]=useState(initialThemeCriteria);return <ThemeSearchPanel criteria={criteria} onChange={setCriteria} onOpen={vi.fn()}/>;}
 render(<Panel/>);await tick();
 fireEvent.click(screen.getByRole("button",{name:/^年表$/}));
 fireEvent.change(screen.getByRole("combobox",{name:"並び順"}),{target:{value:"name"}});
 fireEvent.change(screen.getByRole("textbox"),{target:{value:"Webb"}});await tick();
 expect(Object.fromEntries(requests.at(-1)!)).toMatchObject({q:"Webb",kind:"timeline",order:"name"});
 fireEvent.click(screen.getByRole("button",{name:"条件をクリア"}));await tick();
 expect(Object.fromEntries(requests.at(-1)!)).toMatchObject({kind:"all",order:"newest"});
});

it("TOPの共有リクエスト失敗は見出し付きで一度だけ案内し、再試行で両方を回復する",async()=>{
 let recover=false;vi.stubGlobal('fetch',vi.fn(async()=>{if(!recover)throw Error('unavailable');return reply({featured:[graph],recent:[timeline],total:2});}));
 function Home(){const state=useHomeThemes(null);return <><HomeThemes part="featured" state={state} onOpen={vi.fn()} onBrowse={vi.fn()}/><HomeThemes part="recent" state={state} onOpen={vi.fn()} onBrowse={vi.fn()}/></>;}
 render(<Home/>);await act(async()=>{});expect(screen.getByRole('heading',{name:'紹介テーマ'})).toBeTruthy();expect(screen.getAllByText('テーマを読み込めませんでした。')).toHaveLength(1);expect(screen.getAllByRole('button',{name:'再試行'})).toHaveLength(1);
 recover=true;fireEvent.click(screen.getByRole('button',{name:'再試行'}));await act(async()=>{});expect(screen.getByRole('heading',{name:'新着テーマ'})).toBeTruthy();expect(screen.getByText(graph.title)).toBeTruthy();expect(screen.queryByText('テーマを読み込めませんでした。')).toBeNull();
});

it("紹介・新着・検索は同じ初期応答の公開訳を使い、原文とURLの版を保持する",()=>{
 const translations=[{id:'translation:'+ 'a'.repeat(48),revision:1,target:{kind:'theme' as const,id:timeline.id,revision:timeline.revision,field:'title' as const},language:'en',text:'Webb’s journey',originalText:timeline.title,originalHash:'a'.repeat(64),reason:'test',createdAt:'2026-11-09T00:00:00Z'}];
 const theme={...timeline,translations};
 const {rerender}=render(<UiLocaleProvider initialLocale="en"><ThemeLink theme={theme} onOpen={vi.fn()} appearance="featured"/></UiLocaleProvider>);
 expect(screen.getByText('Webb’s journey')).toBeTruthy();expect(screen.getByRole('link').getAttribute('href')).toBe('/en/t/timeline');expect(theme.title).toBe(timeline.title);
 rerender(<UiLocaleProvider initialLocale="ja"><ThemeLink theme={theme} onOpen={vi.fn()} appearance="recent"/></UiLocaleProvider>);
 // Remount the provider when simulating a route language change.
 cleanup();render(<UiLocaleProvider initialLocale="ja"><ThemeLink theme={theme} onOpen={vi.fn()}/></UiLocaleProvider>);expect(screen.getByText(timeline.title)).toBeTruthy();
 cleanup();render(<UiLocaleProvider initialLocale="en"><ThemeLink theme={{...theme,revision:3}} onOpen={vi.fn()}/></UiLocaleProvider>);expect(screen.getByText(timeline.title)).toBeTruthy();expect(screen.queryByText('Webb’s journey')).toBeNull();
});

it("紹介テーマは同じ一覧を保ち、追加分の開閉からも版付きで開く",()=>{
 const themes=[timeline,graph,{...graph,id:"third",title:"3件目"},{...graph,id:"fourth",title:"4件目"}],open=vi.fn();
 render(<FeaturedThemeRail themes={themes} onOpen={open}/>);
 const list=screen.getByRole("list",{name:"紹介テーマ"}),toggle=screen.getByRole("button",{name:"もっと見る"});
 expect(list.children).toHaveLength(4);expect(toggle.getAttribute("aria-expanded")).toBe("false");
 fireEvent.click(toggle);expect(screen.getByRole("button",{name:"閉じる"}).getAttribute("aria-expanded")).toBe("true");
 fireEvent.click(screen.getByRole("link",{name:/4件目/}));expect(open).toHaveBeenCalledWith({id:"fourth",revision:2});
 fireEvent.click(screen.getByRole("button",{name:"閉じる"}));expect(screen.getByRole("button",{name:"もっと見る"}).getAttribute("aria-expanded")).toBe("false");
});

it("テーマ検索は最初の12件を取得し、続きの失敗から復帰して条件変更で先頭に戻る",async()=>{
 const items=Array.from({length:15},(_,i)=>({...graph,id:"theme:"+i,title:"テーマ "+(i+1)}));
 const requests:URLSearchParams[]=[];
 let failMore=true;
 vi.stubGlobal("fetch",vi.fn(async(url:string)=>{
   const params=new URL(url,"http://localhost").searchParams;
   requests.push(params);
   const offset=Number(params.get("offset"));
   if(offset && failMore){failMore=false;throw Error("timeout");}
   if(params.get("q")==="年表")return reply({themes:[timeline],total:1,nextOffset:null});
   return reply({themes:items.slice(offset,offset+12),total:items.length,nextOffset:offset===0?12:null});
 }));
 function Panel(){const [criteria,setCriteria]=useState(initialThemeCriteria);return <ThemeSearchPanel criteria={criteria} onChange={setCriteria} onOpen={vi.fn()}/>;}
 render(<Panel/>);await tick();
 expect(Object.fromEntries(requests[0])).toMatchObject({limit:"12",offset:"0",language:"ja"});
 expect(screen.getByRole("status").textContent).toBe("12 / 15件");
 expect(screen.queryByText(items[12].title)).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"さらに表示"}));await act(async()=>{});
 expect(screen.getByRole("alert").textContent).toContain("続きのテーマ");
 expect(screen.getByText(items[0].title)).toBeTruthy();
 fireEvent.click(screen.getByRole("button",{name:"再取得"}));await act(async()=>{});
 expect(Object.fromEntries(requests.at(-1)!)).toMatchObject({limit:"12",offset:"12"});
 expect(screen.getByRole("status").textContent).toBe("15件");
 expect(screen.getByText(items[14].title)).toBeTruthy();
 expect(screen.queryByRole("button",{name:"さらに表示"})).toBeNull();
 fireEvent.change(screen.getByRole("textbox"),{target:{value:"年表"}});await tick();
 expect(Object.fromEntries(requests.at(-1)!)).toMatchObject({limit:"12",offset:"0",q:"年表"});
 expect(screen.getByText(timeline.title)).toBeTruthy();
 expect(screen.queryByText(items[0].title)).toBeNull();
});

it("テーマ表紙は管理済みの縮小版を読み込み、欠損時は種別アイコンを残す",()=>{
 const source="/api/knowledge/product-images/"+"a".repeat(64);
 const theme:KnowledgeThemeSummary={...timeline,presentationImages:{ja:{
   id:"cover",src:source,width:640,height:427,kind:"illustration",alt:"テーマの表紙",
   caption:"",credit:"",checkedAt:"2026-11-30",focus:"40% 50%",
 }}};
 render(<><ThemeLink theme={theme} onOpen={vi.fn()} appearance="recent"/>
   <ThemeLink theme={theme} onOpen={vi.fn()} appearance="search"/>
   <ThemeLink theme={timeline} onOpen={vi.fn()} appearance="search"/></>);
 const links=screen.getAllByRole("link");
 for(const link of links.slice(0,2)){
   const image=link.querySelector("img");
   const url=new URL(image?.getAttribute("src") ?? "", "http://localhost");
   expect(url.pathname+url.search).toBe(source+"?size=small");
   expect(image?.getAttribute("loading")).toBe("lazy");
 }
 fireEvent.error(links[1].querySelector("img")!);
 expect(links[1].querySelector("img")).toBeNull();
 expect(links[1].querySelector("[data-cover=false] svg")).toBeTruthy();
 expect(links[2].querySelector("[data-cover=false] svg")).toBeTruthy();
});
