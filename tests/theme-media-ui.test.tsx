// @vitest-environment jsdom
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {act,cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import ThemeMediaCarousel from "../components/ThemeMediaCarousel";
import type {MediaSlide} from "../lib/domain/theme-media";
const top={kind:"theme"} as const;
const video={videoId:"oneVideo001",title:"Film",duration:33,privacy:"public" as const};
const film:MediaSlide={id:"v",kind:"video",format:"landscape",positions:[top],editions:{ja:video,en:{...video,videoId:"twoVideo002",title:"English Film"}}};
const image:MediaSlide={id:"i",kind:"image",positions:[top],image:{id:"img",kind:"photo",src:"/theme-assets/img.png",width:480,height:360,credit:"Museum",focus:"50% 50%",caption:"Exhibit",checkedAt:"2026-11-28",alt:"Artifact",sourceUrl:"https://example.com/source",termsUrl:"https://example.com/terms"}};
const renderMedia=(slides:MediaSlide[],language:"ja"|"en"="ja")=>render(<ThemeMediaCarousel query="themeId=theme&revision=1" slides={slides} language={language} position={top}/>);
beforeEach(()=>{HTMLDialogElement.prototype.showModal=vi.fn(function(this:HTMLDialogElement){this.open=true;});HTMLDialogElement.prototype.close=vi.fn(function(this:HTMLDialogElement){this.open=false;});});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it("keeps single/empty media quiet; shows source and credit for selected images",()=>{
 const x=renderMedia([]);expect(x.container.firstChild).toBeNull();x.unmount();
 renderMedia([image],"en");expect(screen.getByAltText("Artifact")).toBeTruthy();expect(screen.queryByRole("navigation")).toBeNull();
 expect(screen.getByRole("link",{name:"Source"}).getAttribute("href")).toBe("https://example.com/source");
 expect(screen.getByText(/Museum/)).toBeTruthy();
});
it("loads just the player requested, and destroys it when switching edition or slide",async()=>{
 const destroyed=vi.fn(),ids:string[]=[];
 vi.stubGlobal("YT",{Player:class{destroy=destroyed;constructor(el:HTMLElement,options:{videoId:string;events:{onReady:()=>void}}){ids.push(options.videoId);el.append(document.createElement("iframe"));options.events.onReady();}}});
 renderMedia([film,image]);
 expect(document.querySelector("iframe")).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:/動画を再生/}));await waitFor(()=>expect(ids).toEqual(["oneVideo001"]));
 fireEvent.click(screen.getByRole("button",{name:"English"}));expect(destroyed).toHaveBeenCalledOnce();expect(document.querySelector("iframe")).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:/English Film/}));await waitFor(()=>expect(ids).toEqual(["oneVideo001","twoVideo002"]));
 fireEvent.click(screen.getByRole("button",{name:"次のスライド"}));expect(destroyed).toHaveBeenCalledTimes(2);expect(screen.getByAltText("Artifact")).toBeTruthy();
});
it("starts with a matching landscape or image, offers the other language explicitly and opens Shorts on demand",()=>{
 const short={...film,kind:"video" as const,format:"short" as const,editions:{ja:video}};
 renderMedia([short,image],"en");expect(screen.getByAltText("Artifact")).toBeTruthy();
 fireEvent.click(screen.getByRole("button",{name:"Previous slide"}));
 const play=screen.getByRole("button",{name:/Watch in Japanese/});expect(screen.queryByRole("dialog")).toBeNull();fireEvent.click(play);
 expect(screen.getByRole("dialog")).toBeTruthy();fireEvent.click(screen.getByRole("button",{name:"Close"}));expect(screen.queryByRole("dialog")).toBeNull();
});
it("opens landscape video only on demand in the opening and closes it from the backdrop or Escape",async()=>{
 const destroyed=vi.fn();
 vi.stubGlobal("YT",{Player:class{destroy=destroyed;constructor(el:HTMLElement,options:{events:{onReady:()=>void}}){el.append(document.createElement("iframe"));options.events.onReady();}}});
 render(<ThemeMediaCarousel query="themeId=theme&revision=1" slides={[film]} language="ja" position={top} variant="opening"/>);
 const play=screen.getByRole("button",{name:"動画を再生: Film"});
 expect(screen.queryByRole("navigation")).toBeNull();
 expect(document.querySelector("iframe")).toBeNull();
 fireEvent.click(play);
 await waitFor(()=>expect(screen.getByRole("dialog").querySelector("iframe")).toBeTruthy());
 const dialog=screen.getByRole("dialog");
 const close=screen.getByRole("button",{name:"閉じる"});
 expect(close.hasAttribute("data-dialog-close")).toBe(true);
 expect(close.textContent).toBe("");
 fireEvent(dialog,new MouseEvent("pointerdown",{bubbles:true,clientX:-1,clientY:-1}));
 fireEvent.click(dialog,{clientX:-1,clientY:-1});
 expect(destroyed).toHaveBeenCalledOnce();
 expect(screen.queryByRole("dialog")).toBeNull();
 fireEvent.click(play);
 await waitFor(()=>expect(screen.getByRole("dialog").querySelector("iframe")).toBeTruthy());
 fireEvent(screen.getByRole("dialog"),new Event("cancel",{cancelable:true}));
 expect(destroyed).toHaveBeenCalledTimes(2);
 expect(screen.queryByRole("dialog")).toBeNull();
});
it("keeps the playback viewport mounted while connecting, playing, and reporting an error",async()=>{
 let callbacks:{onReady:()=>void;onError:()=>void}|undefined;
 const destroyed=vi.fn();
 vi.stubGlobal("YT",{Player:class{
  destroy=destroyed;
  constructor(el:HTMLElement,options:{events:NonNullable<typeof callbacks>}){
   el.append(document.createElement("iframe"));
   callbacks=options.events;
  }
 }});
 render(<ThemeMediaCarousel query="themeId=theme&revision=1" slides={[film]} language="ja" position={top} variant="opening"/>);
 fireEvent.click(screen.getByRole("button",{name:"動画を再生: Film"}));
 const dialog=screen.getByRole("dialog"), frame=screen.getByRole("status").parentElement!;
 expect(dialog.contains(frame)).toBe(true);
 const link=screen.getByRole("link",{name:/YouTubeで見る/});
 await waitFor(()=>expect(frame.querySelector("iframe")).toBeTruthy());
 act(()=>callbacks!.onReady());
 expect(screen.queryByRole("status")).toBeNull();
 expect(dialog.contains(frame)).toBe(true);
 act(()=>callbacks!.onError());
 expect(screen.getByRole("status").parentElement).toBe(frame);
 expect(frame.hidden).toBe(false);
 expect(frame.querySelector("iframe")).toBeNull();
 expect(screen.getByRole("link",{name:/YouTubeで見る/})).toBe(link);
 expect(destroyed).toHaveBeenCalledOnce();
 fireEvent.click(screen.getByRole("button",{name:"閉じる"}));
 expect(destroyed).toHaveBeenCalledOnce();
});
it("navigates from the next thumbnail or keyboard and remembers each work's video language",()=>{
 render(<ThemeMediaCarousel query="themeId=theme&revision=1" slides={[film,image]} language="ja" position={top} variant="opening"/>);
 expect(screen.queryByAltText("Artifact")).toBeNull();
 const first=screen.getByRole("button",{name:"スライド1を表示"});
 const second=screen.getByRole("button",{name:"スライド2を表示"});
 expect(first.getAttribute("aria-current")).toBe("true");
 fireEvent.click(screen.getByRole("button",{name:"English"}));
 expect(screen.getByRole("button",{name:/English Film/})).toBeTruthy();
 expect(first.getAttribute("aria-current")).toBe("true");
 const next=screen.getByRole("button",{name:"次のスライド"});
 const preview=next.querySelector("img")!;
 expect(preview.getAttribute("src")).toContain("/theme-assets/img.png");
 fireEvent.error(preview);
 expect(screen.getByRole("button",{name:"次のスライド"})).toBe(next);
 expect(next.getAttribute("data-preview")).toBe("false");
 fireEvent.click(next);
 expect(second.getAttribute("aria-current")).toBe("true");
 fireEvent.click(screen.getByRole("button",{name:"前のスライド"}));
 expect(screen.getByRole("button",{name:"English",pressed:true})).toBeTruthy();
 first.focus();
 fireEvent.keyDown(first,{key:"ArrowRight"});
 expect(second.getAttribute("aria-current")).toBe("true");
 expect(document.activeElement).toBe(second);
 expect(first.hasAttribute("aria-current")).toBe(false);
 expect(screen.getByAltText("Artifact")).toBeTruthy();
 expect(screen.getByText(/Museum/)).toBeTruthy();
 expect(screen.getByRole("link",{name:"出典"}).getAttribute("href")).toBe("https://example.com/source");
 expect(screen.getByRole("link",{name:"利用条件"}).getAttribute("href")).toBe("https://example.com/terms");
 fireEvent.click(first);
 expect(screen.getByRole("button",{name:/English Film/})).toBeTruthy();
 expect(screen.getByRole("button",{name:"English",pressed:true})).toBeTruthy();
});
it("keeps the complete opening title available when the visible caption is truncated",()=>{
 const title="「気骨のある漫画家は、いないのかね」――『アトム』から『PLUTO』へ";
 const titled={...film,editions:{...film.editions,ja:{...video,title}}};
 render(<ThemeMediaCarousel query="themeId=theme&revision=1" slides={[titled]} language="ja" position={top} variant="opening"/>);
 const caption=document.querySelector("strong[lang='ja']")!;
 expect(caption.textContent).toBe(title);
 expect(caption.getAttribute("title")).toBe(title);
 expect(screen.getByRole("button",{name:`動画を再生: ${title}`})).toBeTruthy();
 fireEvent.click(screen.getByRole("button",{name:"English"}));
 expect(screen.getByText("English Film").getAttribute("title")).toBe("English Film");
});
it("keeps vertical gestures on the current work and does not play on a swipe",()=>{
 const second:MediaSlide={...film,id:"second",kind:"video",format:"landscape",
  editions:{ja:{...video,title:"Second film"}}};
 render(<ThemeMediaCarousel query="themeId=theme&revision=1" slides={[film,second]} language="ja" position={top} variant="opening"/>);
 const play=screen.getByRole("button",{name:"動画を再生: Film"});
 const swipe=(endX:number,endY:number,target=play)=>{
  for(const [type,x,y] of [["pointerdown",220,75],["pointerup",endX,endY]] as const){
   const event=new MouseEvent(type,{bubbles:true,clientX:x,clientY:y});
   Object.defineProperties(event,{isPrimary:{value:true},pointerType:{value:"touch"},pointerId:{value:1}});
   fireEvent(target,event);
  }
 };
 const english=screen.getByRole("button",{name:"English"});
 expect(play.contains(english)).toBe(false);
 swipe(110,80,english);
 expect(screen.getByRole("button",{name:"スライド1を表示"}).getAttribute("aria-current")).toBe("true");
 swipe(215,160);
 expect(screen.getByRole("button",{name:"スライド1を表示"}).getAttribute("aria-current")).toBe("true");
 swipe(110,80);
 expect(screen.getByRole("button",{name:"スライド2を表示"}).getAttribute("aria-current")).toBe("true");
 fireEvent.click(screen.getByRole("button",{name:"動画を再生: Second film"}),{detail:1});
 expect(screen.queryByRole("dialog")).toBeNull();
});
