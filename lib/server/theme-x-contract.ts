import {createHash} from "node:crypto";
import {z} from "zod";
import {themePath} from "../domain/theme-share";
import {knowledgeIdSchema, knowledgeRevisionSchema} from "../domain/knowledge-ids";

// twitter-text ships a CommonJS-compatible ESM default without declarations.
// @ts-expect-error The package publishes no TypeScript declarations.
import twitterText from "twitter-text";

export const X_ORIGINS = {production:"https://plunode.net",beta:"https://graph-beta.isinxnisi.com"} as const;
export type XEnvironment = keyof typeof X_ORIGINS;
export const POST_GRACE_MS = 20 * 60_000;
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const JST = 9 * HOUR;

export class XProblem extends Error {
  constructor(public status:number, public code:string, message:string){super(message);}
}
export const language = z.enum(["ja","en"]);
export const xId = z.string().regex(/^[0-9]{1,30}$/);
export const bufferId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export const themeId = knowledgeIdSchema.refine(id=>id.startsWith("theme:"));
export const video = z.object({
  videoId:z.string().regex(/^[\w-]{11}$/), channelId:z.string().regex(/^UC[\w-]{22}$/), videoLanguage:language,
});
export const target = video.extend({themeId,language,themeRevision:knowledgeRevisionSchema});
export const evidence = z.object({
  recordId:knowledgeIdSchema,recordRevision:knowledgeRevisionSchema,sourceId:knowledgeIdSchema,
  sourceRevision:knowledgeRevisionSchema,url:z.url({protocol:/^https?$/}).max(2048),
  locator:z.string().max(4000),excerpt:z.string().trim().min(1).max(1600),
});
export const settings = z.object({
  languages:z.array(language).min(1).max(2),
  times:z.array(z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)).min(1).max(8),
  daily:z.number().int().min(1).max(8), monthly:z.number().int().min(1).max(240),
  budgetCents:z.number().int().min(20).max(100_000).optional(),
  horizon:z.number().int().min(1).max(14), intervalMinutes:z.number().int().min(30).max(1440),
}).superRefine((v,ctx)=>{
  if(new Set(v.languages).size!==v.languages.length||new Set(v.times).size!==v.times.length)
    ctx.addIssue({code:"custom",message:"言語・時刻の重複を解消してください。"});
});
export type XSettings = z.infer<typeof settings>;
export type Target = z.infer<typeof target>;
export type Evidence = z.infer<typeof evidence>;

const generationDetails = {
  inputHash:z.string().regex(/^[a-f0-9]{64}$/),
  output:z.string().max(9000),
  usage:z.record(z.string(),z.number().int().nonnegative()).nullable(),
};
const generation = z.discriminatedUnion("instruction",[
  z.object({...generationDetails,instruction:z.literal("theme-x-v1"),
    model:z.string().regex(/^gpt-[\d.]+-sol$/),effort:z.literal("medium")}),
  z.object({...generationDetails,instruction:z.literal(["theme-x-v2","theme-x-v3"]),
    model:z.string().max(64).regex(/^gpt-\d+(?:\.\d+)*-(?:sol|astra)$/),
    effort:z.enum(["low","medium","high","xhigh","max","ultra"])}),
  z.object({...generationDetails,instruction:z.literal("theme-x-v4"),
    model:z.string().max(64).regex(/^claude-[a-z][a-z0-9]*-(?:[5-9]|[1-9]\d+)(?:-\d+)*$/),
    effort:z.enum(["low","medium","high","xhigh","max","ultra"])}),
]);

const operation = {operationId:z.uuid(), accountId:xId};
const versioned = {...operation, postId:z.uuid(), version:z.number().int().positive()};
const proposal = target.extend({
  title:z.string().trim().min(1).max(500), body:z.string().trim().min(1).max(1500),
  fact:z.string().trim().min(1).max(500), evidence:z.array(evidence).min(1).max(8),
  linkKind:z.enum(["theme","video"]).default("theme"),
  generation,
});
export const xCommand = z.discriminatedUnion("action",[
  z.object({action:z.literal("video-check"),videos:z.array(video).max(100)}),
  z.object({action:z.literal("count"),...target.pick({themeId:true,themeRevision:true,videoId:true,language:true}).shape,body:z.string().max(1500),linkKind:z.enum(["theme","video"])}),
  z.object({action:z.literal("enqueue"),...operation, proposal, autoSchedule:z.boolean().optional(),
    replace:z.object({postId:z.uuid(),version:z.number().int().positive()}).optional()}),
  z.object({action:z.literal("settings"),...operation,version:z.number().int().positive(), settings,mode:z.enum(["draft","auto"])}),
  z.object({action:z.literal("global-pause"),operationId:z.uuid(),paused:z.boolean()}),
  z.object({action:z.literal("pause"),...operation,paused:z.boolean()}),
  z.object({action:z.literal("exclude"),...operation,themeId,excluded:z.boolean()}),
  z.object({action:z.literal("edit"),...versioned,body:z.string().min(1).max(1500),scheduledAt:z.iso.datetime().optional()}),
  z.object({action:z.literal("adopt"),...versioned,adopted:z.boolean()}),
  z.object({action:z.literal("schedule"),...versioned,scheduledAt:z.iso.datetime().nullable()}),
  z.object({action:z.literal("preview-adopted-schedule"),accountId:xId}),
  z.object({action:z.literal("schedule-adopted"),...operation,confirmation:z.string().regex(/^[a-f0-9]{64}$/)}),
  z.object({action:z.literal("cancel"),...versioned}),
  z.object({action:z.literal("reconcile"),...versioned,xId:xId.optional(),bufferId:bufferId.optional()}),
]);
export type XCommand = z.infer<typeof xCommand>;
export type XProposal = z.infer<typeof proposal>;
export type XMutation = Exclude<XCommand,{action:"video-check"|"count"|"preview-adopted-schedule"}>;

export function hash(value:string){return createHash("sha256").update(value).digest("hex");}
export function canonical(value:unknown):string {
  if(Array.isArray(value))return "["+value.map(canonical).join(",")+"]";
  if(value!==null&&typeof value==="object"){
    const row=value as Record<string,unknown>;
    return "{"+Object.keys(row).sort().map(key=>JSON.stringify(key)+":"+canonical(row[key])).join(",")+"}";
  }
  return JSON.stringify(value);
}
export function themeXLink(env:XEnvironment,item:Pick<Target,"themeId"|"themeRevision"|"language"|"videoId">,kind:"theme"|"video"){
  if(kind==="video")return "https://www.youtube.com/watch?v="+item.videoId;
  const url=new URL(themePath(item.themeId,item.language),X_ORIGINS[env]);
  url.searchParams.set("krev",String(item.themeRevision));
  return url.toString();
}
export function compose(body:string,link:string){
  const normalized=body.normalize("NFC").trim();
  const text=normalized+"\n\n"+link;
  const {valid,weightedLength}=twitterText.parseTweet(text) as {valid:boolean;weightedLength:number};
  const urls=twitterText.extractUrls(normalized) as string[];
  const mentions=twitterText.extractMentions(normalized) as string[];
  return {body:normalized,text,length:weightedLength,valid:valid&&!!normalized&&!urls.length&&!mentions.length};
}
export function requireText(body:string,link:string){
  const result=compose(body,link);
  if(!result.valid)throw new XProblem(400,"POST_TEXT","本文は加重280文字以内に収め、追加URLとメンションを除いてください。");
  return result;
}
function grams(value:string){
  const text=value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
  return new Set(Array.from({length:Math.max(1,text.length-2)},(_,i)=>text.slice(i,i+3)));
}
export function similar(a:string,b:string){
  const first=grams(a),second=grams(b);
  const shared=[...first].filter(value=>second.has(value)).length;
  return shared/(first.size+second.size-shared)>=0.70;
}
export function jstDay(date:number){return new Date(date+JST).toISOString().slice(0,10);}
export function plannedTimes(config:XSettings,now:number){
  const start=Date.parse(jstDay(now)+"T00:00:00+09:00");
  return Array.from({length:config.horizon},(_,offset)=>config.times.slice().sort().slice(0,config.daily).map(time=>{
    const [h,m]=time.split(":").map(Number);
    return start+offset*DAY+(h*60+m)*60_000;
  })).flat().filter(time=>time>now+60_000);
}
