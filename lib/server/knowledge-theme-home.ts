import "server-only";
import { headers } from "next/headers";
import configured from "../../data/theme-discovery.json";
import { memberConfig } from "./member/config";
import { memberRuntime } from "./member/runtime";
import { readHomePopularThemes } from "./home-popular-themes";
import { readFeaturedThemes } from "./member/featured-themes";
import type { KnowledgeThemeHome, KnowledgeThemePage } from "../domain/knowledge-theme-reader";
import { knowledgePublicationPreview } from "./knowledge-publication-preview";
import { knowledgeReadGuard } from "./knowledge-read-runtime";

const plutoThemeIds = [
  "theme:ca1a9ffc59b5df9d1d8eb064e47b65ad8a42651a1bcff742",
  "theme:df8040bd38f635390870263b9f50b557e9be444f53695e06",
];

async function featuredIds(): Promise<string[]> {
  try {
    if (!memberConfig()) return configured.featuredThemeIds;
    return (await readFeaturedThemes(memberRuntime().pool)).themeIds;
  }
  catch (error) {
    // Do not replace an operator's selection with old defaults on a transient DB outage.
    console.error("Featured theme settings unavailable");
    if (error && typeof error === "object" && "code" in error && error.code === "42P01") return configured.featuredThemeIds;
    return [];
  }
}

async function popularThemes(catalogue: ReadonlyMap<string, KnowledgeThemePage["themes"][number]>) {
  try {
    if (memberConfig()) return await readHomePopularThemes(memberRuntime().pool, catalogue);
  } catch (error) {
    if ((error as { code?: string } | null)?.code !== "42P01") console.error("TOP video rankings unavailable");
  }
}

type ThemeReader = { themes: (raw?:unknown,withAliases?:boolean) => Promise<KnowledgeThemePage> };
/** The HTML and the refresh endpoint use the same authorised catalogue. No process cache. */
export async function knowledgeThemeHome(service?: ThemeReader): Promise<KnowledgeThemeHome> {
  const reader = service ?? await knowledgePublicationPreview();
  const [page, ids] = await Promise.all([reader.themes({},true), featuredIds()]);
  const byId = new Map(page.themes.map(theme => [theme.id, theme]));
  const popular = await popularThemes(byId);
  const plutoTheme = plutoThemeIds.map(id => byId.get(id)).find(Boolean);
  return {
    popular, plutoTheme,
    relatedCatalogue: page.themes.map(({id,revision,title,entityIds,recordIds,focusAliases,initialView,hasTimeline,hasRelations,translations})=>({id,revision,title,description:"",entityIds,recordIds,focusAliases,initialView,hasTimeline,hasRelations,translations:translations?.filter(v=>(v.displayTarget??v.target).field==="title")})),
    featured: ids.flatMap(id => byId.has(id) ? [byId.get(id)!] : []),
    recent: page.themes.slice(0, 12), total: page.themes.length,
  };
}
/** A failed Theme read must not hold the ordinary TOP indefinitely or bypass the preview Host guard. */
export async function initialKnowledgeThemeHome(): Promise<KnowledgeThemeHome | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const requestHeaders = await headers();
    knowledgeReadGuard(new Request("http://localhost:3276/", { headers: { host: requestHeaders.get("host") ?? "" } }));
    return await Promise.race([
      knowledgeThemeHome(),
      new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 8000); }),
    ]);
  } catch { return null; }
  finally { clearTimeout(timer); }
}
