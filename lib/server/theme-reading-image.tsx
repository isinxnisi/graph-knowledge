/* next/og renders its own static tree. */
/* eslint-disable @next/next/no-img-element */
import "server-only";
import {ImageResponse} from "next/og";
import {readFile} from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import {memberRuntime} from "./member/runtime";
import {publicThemeRead,hasThemeLocale} from "./theme-reading-page";
import {themeOgpContent,themeOgpEdition,themeOgpHeaders,themeOgpTemplate,type ThemeOgpContent} from "./theme-ogp-content";
import {themeOgpSetting,type ThemeOgpPalette} from "./theme-ogp-settings";
import {knowledgeRevisionSchema} from "../domain/knowledge-ids";
import type {ThemeLocale} from "../domain/theme-share";

const width=1200,height=630;
const palettes={
  light:{base:"250,246,237",text:"#172d46",accent:"#234e70",muted:"#364a60"},
  dark:{base:"8,24,40",text:"#f9f3e8",accent:"#b8dbef",muted:"#d7e3eb"},
};

async function cover(image:ThemeOgpContent["image"]){
  if(!image)return null;
  try{
    let input:Buffer|undefined;
    if(/^\/api\/knowledge\/product-images\/[a-f0-9]{64}$/.test(image.src)&&image.src.endsWith("/"+image.id)){
      const result=await memberRuntime().pool.query(
        "SELECT a.bytes FROM product_image_asset a WHERE a.id=$1 AND EXISTS(SELECT 1 FROM theme_editorial_asset_reference t WHERE t.image_id=a.id AND t.published)",[image.id]);
      input=result.rows[0]?.bytes;
    }else if(image.src.startsWith("/theme-assets/")){
      const root=path.join(process.cwd(),"public","theme-assets");
      const file=path.resolve(root,image.src.slice("/theme-assets/".length));
      if(file.startsWith(root+path.sep))input=await readFile(file);
    }
    if(!input)return null;
    const {data,info}=await sharp(input).autoOrient().raw().toBuffer({resolveWithObject:true});
    const scale=Math.max(width/info.width,height/info.height);
    const cropWidth=Math.max(1,Math.round(width/scale)),cropHeight=Math.max(1,Math.round(height/scale));
    const focus=(image.focus??"50% 50%").split(" ").map(value=>Math.max(0,Math.min(100,parseInt(value,10)))/100);
    const cropped=await sharp(data,{raw:{width:info.width,height:info.height,channels:info.channels}}).extract({left:Math.round((info.width-cropWidth)*(focus[0]??0.5)),
      top:Math.round((info.height-cropHeight)*(focus[1]??0.5)),width:cropWidth,height:cropHeight})
      .resize(width,height,{fit:"cover"}).jpeg({quality:87}).toBuffer();
    return "data:image/jpeg;base64,"+cropped.toString("base64");
  }catch{return null;}
}

function singleLine(text:string){return text.replace(/\s+/g," ").trim();}
function textUnits(text:string){return Array.from(text).reduce((n,c)=>n+(/^[\u0020-\u007e]$/.test(c)?0.59:1),0);}
function titleSize(text:string){return Math.max(40,Math.min(58,Math.floor(1920/Math.max(1,textUnits(text)))));}

export async function renderThemeOgp(content:ThemeOgpContent,palette:ThemeOgpPalette,locale:ThemeLocale){
  const [font,asset]=await Promise.all([readFile(path.join(process.cwd(),"app/fonts/BIZUDPMincho-OG.woff")),cover(content.image)]);
  const {base,text,accent,muted}=palettes[palette];
  const {events}=content;
  const count=events.length,continued=count===4;
  const gap=count===2?470:320;
  const title=singleLine(content.title)||(locale==="en"?"Plunode theme":"Plunodeのテーマ");
  const fontSize=titleSize(title), breakAt=title.indexOf("――");
  const titleText=breakAt>0&&textUnits(title)*fontSize>1104
    ?title.slice(0,breakAt).trimEnd()+"\n"+title.slice(breakAt):title;
  const gradient="linear-gradient(180deg,rgba("+base+",0.48) 0%,rgba("+base+",0.12) 25%,rgba("+base+",0.54) 45%,rgba("+base+",0.82) 70%,rgba("+base+",0.96) 100%)";
  const lineEnd=continued?width:48+gap*(count-1)+10;
  return new ImageResponse(<div lang={locale} style={{display:"flex",position:"relative",width,height,overflow:"hidden",
    backgroundColor:"rgb("+base+")",color:text,fontFamily:"Editorial"}}>
    {asset&&<img alt="" src={asset} width={width} height={height} style={{position:"absolute",top:0,left:0}}/>}
    {asset&&<div style={{position:"absolute",top:0,left:0,width,height,backgroundImage:gradient}}/>}
    <div style={{position:"absolute",top:34,left:48,fontSize:33,color:accent}}>Plunode</div>
    <div style={{display:"flex",flexDirection:"column",justifyContent:"flex-end",position:"absolute",left:48,right:48,bottom:count?198:102}}>
      <div style={{fontSize,lineHeight:1.15,wordBreak:"break-word",whiteSpace:"pre-line",lineClamp:2}}>{titleText}</div>
      {content.intro&&<div style={{marginTop:14,fontSize:29,lineHeight:1.25,wordBreak:"break-word",lineClamp:2,color:muted}}>{singleLine(content.intro)}</div>}
    </div>
    {count>1&&<div style={{position:"absolute",left:53,top:494,width:lineEnd-53,height:2,
      background:continued?"linear-gradient(90deg,"+accent+" 77%,rgba("+base+",0) 100%)":accent}}/>}
    {events.map((event,index)=>{
      const left=48+index*gap,more=index===3;
      return <div key={index} style={{position:"absolute",display:"flex",flexDirection:"column",left,top:489,width:288,height:115,opacity:more?0.39:1}}>
        <div style={{width:12,height:12,borderRadius:6,background:accent,marginBottom:4,flexShrink:0}}/>
        <div style={{fontSize:Math.max(23,Math.min(33,Math.floor(280/Math.max(1,textUnits(event.date))))),
          lineHeight:1.12,color:accent,wordBreak:"break-word"}}>{event.date}</div>
        <div style={{fontSize:23,lineHeight:1.15,wordBreak:"break-word",lineClamp:2}}>{singleLine(event.title)}</div>
      </div>;
    })}
    {asset&&content.image?.credit&&<div style={{position:"absolute",bottom:9,left:48,right:48,display:"flex",justifyContent:"flex-end",color:muted,fontSize:13}}>{singleLine(content.image.credit).replace(/(?:\s*[·|]\s*)?https?:\/\/\S+/g,"")}</div>}
  </div>,{width,height,fonts:[{name:"Editorial",data:font,weight:400}],headers:themeOgpHeaders});
}

export async function themeReadingImage(id:string,locale:ThemeLocale,query:URLSearchParams){
  try{
    const unavailable=()=>new Response(null,{status:404,headers:themeOgpHeaders});
    const raw=query.get("revision");
    const revision=raw===null?undefined:Number(raw);
    if(raw!==null&&(!/^[1-9]\d*$/.test(raw)||!knowledgeRevisionSchema.safeParse(revision).success))return unavailable();
    const versioned=["ogp","template","edition"].some(key=>query.has(key));
    const generation=Number(query.get("ogp"));
    if(versioned&&(!revision||!/^\d{1,10}$/.test(query.get("ogp")??"")||generation>2147483647||
      query.get("template")!==String(themeOgpTemplate)||!(/^[a-f0-9]{24}$/).test(query.get("edition")??"")))return unavailable();
    const read=await publicThemeRead(id,locale,revision);
    if(!hasThemeLocale(read,locale))return unavailable();
    const content=themeOgpContent(read,locale);
    if(versioned&&query.get("edition")!==themeOgpEdition(content))return unavailable();
    const setting=await themeOgpSetting(read.theme.id,versioned?generation:0);
    return setting?await renderThemeOgp(content,setting.palette,locale):unavailable();
  }catch(error){
    const missing=error&&typeof error==="object"&&"status" in error&&[403,404,410].includes(Number(error.status));
    return new Response(null,{status:missing?404:503,headers:themeOgpHeaders});
  }
}
