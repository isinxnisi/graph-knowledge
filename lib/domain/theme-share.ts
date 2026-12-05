export type ThemeLocale = "ja" | "en";
export const themeShareCodePattern = /^[A-Za-z0-9_-]{12}$/;
export const themeShareTags = {utm_source:"x",utm_medium:"social",utm_campaign:"theme_share"} as const;

export function themePath(id:string, locale:ThemeLocale="ja") {
  return (locale==="en"?"/en":"")+"/t/"+encodeURIComponent(id);
}

export type ThemeAnalyticsEntry = {path:string; revision:number; campaignCode?:string};
export type ThemeSearchParams = Record<string,string|string[]|undefined>;

export function themeCampaignCode(query:ThemeSearchParams) {
  const code=query.utm_content;
  return typeof code==="string"&&themeShareCodePattern.test(code)&&
    Object.entries(themeShareTags).every(([key,value])=>query[key]===value) ? code : undefined;
}
