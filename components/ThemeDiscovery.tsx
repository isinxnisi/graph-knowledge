"use client";
import Image from "next/image";
import { useEffect, useId, useRef, useState, type MouseEvent } from "react";
import { readKnowledge } from "../lib/client/use-knowledge-workspace";
import { knowledgeThemeTypeLabel, type KnowledgeThemeSummary, type KnowledgeThemePage, type KnowledgeThemeHome } from "../lib/domain/knowledge-theme-reader";
import { useUiLocale } from "../lib/client/ui-locale";
import Icon from "./Icon";
import {knowledgeDisplayText} from "../lib/domain/knowledge-display";
import type { ThemeReadingImage } from "../lib/domain/theme-reading-presentation";
import layout from "./DiscoveryExplorer.module.css";
import css from "./ThemeDiscovery.module.css";
import home from "./DiscoveryHome.module.css";
import results from "./DiscoverySearch.module.css";

export type ThemeCriteria = { q: string; kind: "all" | "timeline" | "graph" | "context"; order: "newest" | "name" };
export const initialThemeCriteria: ThemeCriteria = { q: "", kind: "all", order: "newest" };
export type OpenTheme = (ref: { id: string; revision?: number; focusEntityId?: string }) => void;
type ThumbnailAppearance = "featured" | "recent" | "search";

function ThemeThumbnail({ image, icon, appearance }: {
  image?: ThemeReadingImage; icon: "event" | "book" | "graph"; appearance: ThumbnailAppearance;
}) {
  const [failed, setFailed] = useState<string>();
  const width = appearance === "featured" ? 96 : appearance === "search" ? 66 : 54;
  const src = image && /^\/api\/knowledge\/product-images\/[a-f0-9]{64}$/.test(image.src)
    ? image.src + "?size=small" : image?.src;
  return <span className={css.themeImageFrame} data-cover={Boolean(src && failed !== src)}>
    {image && src && failed !== src ? <Image unoptimized loading="lazy" className={css.themeImage}
      src={src} width={width} height={width * 2 / 3} alt={appearance === "featured" ? image.alt : ""}
      style={{ objectPosition: image.focus }} onError={() => setFailed(src)}/>
      : <Icon name={icon}/>}
  </span>;
}

export function ThemeLink({ theme, onOpen, appearance = "row", showDescription = false, focusEntityId, openInNewTab = false }: {
  theme: KnowledgeThemeSummary; onOpen: OpenTheme;
  appearance?: "row" | ThumbnailAppearance; showDescription?: boolean;
  focusEntityId?: string; openInNewTab?: boolean;
}) {
  const { locale } = useUiLocale(), en = locale === "en";
  const type = knowledgeThemeTypeLabel(theme, en);
  const title=knowledgeDisplayText(theme.translations,{kind:"theme",id:theme.id,revision:theme.revision,field:"title"},locale,theme.title);
  const description=knowledgeDisplayText(theme.translations,{kind:"theme",id:theme.id,revision:theme.revision,field:"description"},locale,theme.description);
  const presentation={image:theme.presentationImages?.[en?"en":"ja"],intro:theme.presentationIntros?.[en?"en":"ja"]};
  const icon = theme.hasTimeline ? "event" : theme.hasRelations === false ? "book" : "graph";
  const href = `${en?"/en":""}/t/${encodeURIComponent(theme.id)}${focusEntityId?"?kfocus="+encodeURIComponent(focusEntityId):""}`;
  function choose(event: MouseEvent<HTMLAnchorElement>) {
    if (openInNewTab || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault(); onOpen({ id: theme.id, revision: theme.revision,...(focusEntityId?{focusEntityId}:{}) });
  }
  if (appearance === "recent") return <a className={`${css.recentLink} ${home.recentThemeLink}`} href={href} target={openInNewTab ? "_blank" : undefined} rel={openInNewTab ? "noopener" : undefined} onClick={choose}>
    <ThemeThumbnail image={presentation.image} icon={icon} appearance="recent"/><span className={home.recentThemeText}><span className={home.recentThemeTitle}>{title}</span><small>{type}</small></span>
  </a>;
  if (appearance === "featured") return <a className={`${home.themeFeature} ${css.featureLink}`} href={href} target={openInNewTab ? "_blank" : undefined} rel={openInNewTab ? "noopener" : undefined} onClick={choose}>
    <ThemeThumbnail image={presentation.image} icon={icon} appearance="featured"/>
    <span className={css.featureCopy}><small>{type}</small><strong>{title}</strong>
      {showDescription && theme.description && <span className={css.featureDescription}>{presentation.intro?.hook||description}</span>}
    </span><Icon name="arrow"/>
  </a>;
  return <a className={`${results.resultRow} ${css.themeRow}${appearance === "search" ? " " + css.searchThemeRow : ""}`} href={href} target={openInNewTab ? "_blank" : undefined} rel={openInNewTab ? "noopener" : undefined} onClick={choose}>
    {appearance === "search" ? <ThemeThumbnail image={presentation.image} icon={icon} appearance="search"/> : <Icon name={icon}/>}
    <span className={results.identity}>
      <span className={results.name}><strong>{title}</strong><small>{type}</small></span>
      {showDescription && theme.description && <span className={results.description}>{description}</span>}
    </span><Icon name="chevron"/>
  </a>;
}
export function FeaturedThemeRail({ themes, onOpen, openInNewTab = false }: {
  themes: KnowledgeThemeSummary[]; onOpen: OpenTheme; openInNewTab?: boolean;
}) {
  const { locale } = useUiLocale(), en = locale === "en";
  const [expanded,setExpanded] = useState(false);
  const listId = useId();
  return <div className={css.featuredWrap} data-expanded={expanded || undefined} data-desktop-overflow={themes.length > 6 || undefined}>
    <div id={listId} className={`${css.featured} ${css.home}`} role="list" aria-label={en ? "Featured themes" : "紹介テーマ"}>
      {themes.map(theme => <div key={theme.id} role="listitem"><ThemeLink theme={theme} onOpen={onOpen} appearance="featured" showDescription openInNewTab={openInNewTab}/></div>)}
    </div>
    {themes.length>3&&<button className={css.featuredMore} aria-controls={listId} aria-expanded={expanded} onClick={()=>setExpanded(value=>!value)}>{expanded?(en?"Show less":"閉じる"):(en?"Show more":"もっと見る")}<Icon name="chevron"/></button>}
  </div>;
}
export function useHomeThemes(initialData?: KnowledgeThemeHome | null, enabled = true) {
  const [data, setData] = useState<KnowledgeThemeHome | null>(initialData ?? null);
  const [failed, setFailed] = useState(initialData === null), [attempt, setAttempt] = useState(0);
  const [busy,setBusy]=useState(false), first=useRef(true);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const read = () => { setBusy(true); return readKnowledge<KnowledgeThemeHome>("theme-home")
      .then(value => { if (live) { setData(value); setFailed(false); } })
      .catch(() => { if (live) { setData(null); setFailed(true); } }).finally(()=>{if(live)setBusy(false);}); };
    // The initial HTML was just authorised. Recheck on later returns, retry and polling.
    if(!first.current||!initialData)void read();
    first.current=false;
    const timer = setInterval(() => void read(), 30000);
    return () => { live = false; clearInterval(timer); };
    // initialData belongs to the server render; returning Home explicitly rechecks it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, attempt]);
  return { data, failed, busy, retry: () => setAttempt(value => value + 1) };
}
export function HomeThemes({ state, onOpen, onBrowse, part = "both" }: {
  state: ReturnType<typeof useHomeThemes>; onOpen: OpenTheme; onBrowse: () => void; part?: "featured" | "recent" | "both";
}) {
  const { locale } = useUiLocale(), en = locale === "en";
  const { data, failed, busy, retry } = state;
  if (failed || !data) {
    // Both slots share one request. Keep one contextual message and one retry.
    if(part==="recent")return null;
    return <div className={css.home}><section className={home.fields} aria-labelledby="home-theme-featured"><div className={css.heading}><h3 id="home-theme-featured">{en?"Featured themes":"紹介テーマ"}</h3></div><div className={css.statusLine} role="status"><span>{busy?en?"Loading themes…":"テーマを読み込んでいます…":en?"Themes could not be loaded.":"テーマを読み込めませんでした。"}</span>{failed&&<button disabled={busy} onClick={retry}><Icon name="refresh"/>{en?"Retry":"再試行"}</button>}</div></section></div>;
  }
  if (!data.total) return null;
  return <div className={css.home}>
    {part !== "recent" && !!data.featured.length && <section className={home.fields} aria-labelledby="home-theme-featured"><div className={css.heading}><h3 id="home-theme-featured">{en ? "Featured themes" : "紹介テーマ"}</h3><button onClick={onBrowse}>{en ? "Explore themes" : "テーマを探す"}<Icon name="arrow" /></button></div><FeaturedThemeRail themes={data.featured} onOpen={onOpen}/></section>}
    {part !== "featured" && <section className={`${home.recent} ${css.recentSection}`} aria-labelledby="home-theme-recent"><div className={css.heading}><h3 id="home-theme-recent">{en ? "New themes" : "新着テーマ"}</h3><button onClick={onBrowse}>{en ? "Browse all" : "一覧を見る"}<Icon name="arrow" /></button></div><ul className={css.recentGrid}>{data.recent.map(theme=><li key={theme.id}><ThemeLink theme={theme} onOpen={onOpen} appearance="recent"/><time dateTime={theme.publishedAt}>{theme.publishedAt?.slice(0,10)}</time></li>)}</ul><p className={home.note}>{en ? "Theme registration dates, not dates of historical events." : "テーマの登録日です。出来事が起きた日付ではありません。"}</p></section>}
  </div>;
}
const themeSearchPageSize = 12;
type ThemeSearchPage = KnowledgeThemePage & { total?: number; nextOffset?: number | null };

export function ThemeSearchPanel({ criteria, onChange, onOpen }: {
  criteria: ThemeCriteria; onChange: (value: ThemeCriteria) => void; onOpen: OpenTheme;
}) {
  const { locale } = useUiLocale(), en = locale === "en";
  const [response, setResponse] = useState<{ key: string; page: ThemeSearchPage } | null>(null);
  const [busy, setBusy] = useState(true), [errorKey, setErrorKey] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0), [composing, setComposing] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [moreState, setMoreState] = useState<"busy" | "error" | null>(null);
  const pageRequest = useRef<object | null>(null);
  const firstNewResult = useRef<number | null>(null);
  const resultList = useRef<HTMLUListElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  const key = JSON.stringify({ ...criteria, language: locale });
  const result = response?.page;
  const failed = errorKey === key;
  const pending = !failed && (busy || response?.key !== key);

  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      if (composing) return;
      setBusy(true);
      setErrorKey(null);
      setMoreState(null);
      const query = JSON.parse(key);
      void readKnowledge<ThemeSearchPage>("themes", { ...query, limit: themeSearchPageSize, offset: 0 })
        .then(page => { if (live) setResponse({ key, page }); })
        .catch(() => { if (live) { setResponse(null); setErrorKey(key); } })
        .finally(() => { if (live) setBusy(false); });
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
      pageRequest.current = null;
      firstNewResult.current = null;
    };
  }, [key, attempt, composing]);

  useEffect(() => {
    if (firstNewResult.current == null) return;
    const item = resultList.current?.children[firstNewResult.current];
    firstNewResult.current = null;
    item?.querySelector("a")?.focus({ preventScroll: true });
  }, [response]);

  async function loadMore() {
    if (pending || composing || pageRequest.current || result?.nextOffset == null) return;
    const request = {};
    const focusNewResult = document.activeElement === moreButton.current;
    pageRequest.current = request;
    setMoreState("busy");
    try {
      const page = await readKnowledge<ThemeSearchPage>("themes", {
        ...criteria, language: locale, limit: themeSearchPageSize, offset: result.nextOffset,
      });
      if (pageRequest.current !== request) return;
      if (focusNewResult) firstNewResult.current = result.themes.length;
      setResponse(current => {
        if (current?.key !== key) return current;
        const ids = new Set(current.page.themes.map(theme => theme.id));
        return { key, page: { ...page, themes: [...current.page.themes, ...page.themes.filter(theme => !ids.has(theme.id))] } };
      });
      setMoreState(null);
    } catch {
      if (pageRequest.current === request) setMoreState("error");
    } finally {
      if (pageRequest.current === request) pageRequest.current = null;
    }
  }

  const choices = [["all", en ? "All" : "すべて"], ["timeline", en ? "Timelines" : "年表"],
    ["graph", en ? "Relation diagrams only" : "関係図のみ"], ["context", en ? "Readings" : "解説"]] as const;
  const visible = result?.themes.length ?? 0;
  const total = result?.total ?? visible;
  const count = visible < total ? visible + " / " + total : String(visible);
  return <div id="discovery-theme-panel" role="tabpanel" aria-labelledby="prototype-tab-themes" className={layout.listWorkspace}>
    <aside className={`${layout.listFilters} ${css.filters}`} data-open={filtersOpen || undefined}>
      <div className={layout.sectionHeading}>
        <h3>{en ? "Theme filters" : "テーマの条件"}</h3>
        <button className={css.mobileToggle} aria-expanded={filtersOpen} aria-controls="theme-filter-body" onClick={() => setFiltersOpen(v => !v)}>
          <Icon name="settings"/>{en ? "Filters" : "絞り込み"}<Icon name="chevron"/>
        </button>
        <button className={layout.clearAll} onClick={() => onChange(initialThemeCriteria)}>{en ? "Clear filters" : "条件をクリア"}</button>
      </div>
      <div className={css.filterBody} id="theme-filter-body">
        <div className={layout.listGroup}>
          <span className={layout.fieldLabel}>{en ? "Presentation" : "表示内容"}</span>
          <div className={layout.listOptions} role="group" aria-label={en ? "Theme presentation" : "テーマの表示内容"}>
            {choices.map(([kind, label]) => <button key={kind} aria-pressed={criteria.kind === kind} onClick={() => onChange({ ...criteria, kind })}>{label}</button>)}
          </div>
        </div>
        <label className={css.sort}>{en ? "Order" : "並び順"}
          <select value={criteria.order} onChange={e => onChange({ ...criteria, order: e.target.value as ThemeCriteria["order"] })}>
            <option value="newest">{en ? "Newest" : "新着順"}</option><option value="name">{en ? "Name" : "名前順"}</option>
          </select>
        </label>
      </div>
    </aside>
    <section className={`${layout.matches} ${css.matches}`} aria-label={en ? "Theme results" : "テーマの検索結果"} aria-busy={pending || moreState === "busy"}>
      <form className={layout.keyword} onSubmit={e => { e.preventDefault(); setAttempt(v => v + 1); }}>
        <div className={layout.keywordLabel}><label htmlFor="theme-search-name">{en ? "Theme name or description" : "テーマの名前・説明"}</label></div>
        <div className={layout.inputRow}>
          <Icon name="search"/>
          <input id="theme-search-name" value={criteria.q} maxLength={200} placeholder={en ? "A subject, a period, a theme…" : "人物・時代・気になるテーマ…"}
            onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)} onChange={e => onChange({ ...criteria, q: e.target.value })}/>
          <button type="submit" className={layout.searchSubmit}>{en ? "Search" : "検索"}<Icon name="arrow"/></button>
        </div>
      </form>
      <div className={layout.resultHeading}><div>
        <h3>{en ? "Themes" : "テーマ"}</h3>
        <span role="status">{pending ? en ? "Searching…" : "検索中…" : result ? count + (en ? " matches" : "件") : ""}</span>
      </div></div>
      {failed ? <div role="alert" className={layout.unavailable}>
        {en ? "Could not load themes." : "テーマを取得できませんでした。"}
        <button onClick={() => setAttempt(v => v + 1)}>{en ? "Retry" : "再取得"}</button>
      </div> : <>
        <ul ref={resultList} className={`${results.results} ${css.results}`} inert={pending || composing}>
          {result?.themes.map(theme => <li key={theme.id}><ThemeLink theme={theme} onOpen={onOpen} appearance="search" showDescription/></li>)}
        </ul>
        {!pending && result && !visible && <p className={layout.note}>{en ? "No themes match these filters." : "条件に合うテーマはありません。"}</p>}
        {response?.key === key && result?.nextOffset != null && <div className={css.moreResults}>
          {!pending && moreState === "error" && <span role="alert">{en ? "Could not load more themes." : "続きのテーマを取得できませんでした。"}</span>}
          <button ref={moreButton} disabled={pending || composing || moreState === "busy"} onClick={loadMore}>
            {moreState === "busy" ? en ? "Loading…" : "取得中…" : moreState === "error" ? en ? "Retry" : "再取得" : en ? "Show more" : "さらに表示"}
          </button>
        </div>}
      </>}
    </section>
  </div>;
}
