import {createHash} from "node:crypto";
import type {KnowledgeThemeRead} from "../domain/knowledge-theme-reader";
import {knowledgeDisplaySnapshot,knowledgeDisplayText} from "../domain/knowledge-display";
import {knowledgeTimelineProjection} from "../domain/knowledge-timeline";
import {buildTimelineGroups,orderTimelineRecords} from "../domain/theme-timeline";
import {readingCalendarLabel} from "../domain/theme-time";
import {readingRecordEditorial} from "../domain/theme-reading-presentation";
import {timelineRecordId} from "../domain/timeline-display";
import {themePath,type ThemeLocale} from "../domain/theme-share";
import {themeReadingPresentation} from "./theme-reading-presentation";

export const themeOgpTemplate=1;
export const themeOgpHeaders={"Cache-Control":"no-store","X-Robots-Tag":"noindex"};

export function themeOgpContent(read:KnowledgeThemeRead,locale:ThemeLocale){
  const {theme,snapshot}=read;
  const presentation=themeReadingPresentation(theme,locale,snapshot);
  const translations=[...(read.displayTranslations??[]),...(snapshot.translations??[])];
  const text=(field:"title"|"description")=>knowledgeDisplayText(translations,
    {kind:"theme",id:theme.id,revision:theme.revision,field},locale,theme.content[field]);
  const projected=knowledgeTimelineProjection(knowledgeDisplaySnapshot({...snapshot,translations},locale),
    {themeReading:true,locale});
  const axis=buildTimelineGroups(projected.records,projected.timeline,locale)
    .find(group=>group.kind==="calendar"&&group.records.length>0);
  const events=axis?orderTimelineRecords(axis).slice(0,4).flatMap(record=>{
    const time=record.displayTime??record.time;
    if(time?.kind!=="calendar")return [];
    const editorial=readingRecordEditorial(presentation,timelineRecordId(record),record.revision);
    return [{date:readingCalendarLabel(time,locale),title:editorial?.shortTitle||record.assertion}];
  }):[];
  const description=text("description");
  const needsEnglishLead=locale==="en"&&theme.content.textLanguages?.description?.tag!=="en"&&description===theme.content.description;
  return {title:text("title"),intro:presentation?.hook||(needsEnglishLead?presentation?.lead:"")||description,image:presentation?.image,events};
}
export type ThemeOgpContent=ReturnType<typeof themeOgpContent>;

export function themeOgpEdition(content:ThemeOgpContent){
  return createHash("sha256").update(JSON.stringify(content)).digest("hex").slice(0,24);
}

export function themeOgpPath(read:KnowledgeThemeRead,locale:ThemeLocale,generation:number,content=themeOgpContent(read,locale)){
  const query=new URLSearchParams({revision:String(read.theme.revision),ogp:String(generation),
    template:String(themeOgpTemplate),edition:themeOgpEdition(content)});
  return themePath(read.theme.id,locale)+"/opengraph-image?"+query;
}
