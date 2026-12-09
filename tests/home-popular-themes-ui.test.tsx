// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { UiLocaleProvider } from "../lib/client/ui-locale";
import DiscoveryHomeShowcase from "../components/DiscoveryHomeShowcase";
import { HomeThemes, useHomeThemes } from "../components/ThemeDiscovery";
import type { KnowledgeThemeSummary } from "../lib/domain/knowledge-theme-reader";

const theme = (id: string, title: string): KnowledgeThemeSummary => ({
  id, title, revision: 1, initialView: "graph", description: "テーマの内容", hasTimeline: false, entityIds: [], recordIds: [],
});
const pluto = theme("pluto", "PLUTOのテーマ");
const walkman = theme("walkman", "ウォークマン");
const film = theme("film", "黒澤映画");
const fourth = theme("fourth", "別のテーマ");
const example = <a href="#graph-example">PLUTOの関係図</a>;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("rotates from the existing graph into Pluto and two distinct popular themes, and can be paused", () => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  const open = vi.fn();
  render(<DiscoveryHomeShowcase example={example} pluto={pluto} popular={[pluto, walkman, film, fourth]} onTheme={open}/>);
  expect(screen.getByRole("link", { name: "PLUTOの関係図" })).toBeTruthy();
  act(() => { vi.advanceTimersByTime(8000); });
  expect(screen.getByRole("link", { name: /PLUTOのテーマ/ })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "一時停止" }));
  act(() => { vi.advanceTimersByTime(16000); });
  expect(screen.getByRole("link", { name: /PLUTOのテーマ/ })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "4枚中3枚目" }));
  expect(screen.getByRole("button", { name: "4枚中3枚目" }).getAttribute("aria-current")).toBe("true");
  expect(screen.getByRole("link", { name: /ウォークマン/ })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "4枚中4枚目" }));
  fireEvent.click(screen.getByRole("link", { name: /黒澤映画/ }));
  expect(open).toHaveBeenCalledWith({ id: "film", revision: 1 });
  fireEvent.click(screen.getByRole("button", { name: "4枚中1枚目" }));
  expect(screen.getByRole("link", { name: "PLUTOの関係図" })).toBeTruthy();
}, 15_000);

it("offers manual controls with reduced motion and keeps an empty ranking out of the page", () => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  render(<DiscoveryHomeShowcase example={example} pluto={pluto} onTheme={vi.fn()}/>);
  act(() => { vi.advanceTimersByTime(8000); });
  expect(screen.getByRole("link", { name: "PLUTOの関係図" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "一時停止" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "2枚中2枚目" }));
  expect(screen.getByRole("link", { name: /PLUTOのテーマ/ })).toBeTruthy();
});

it("opens all 12 focus cards in server order using the same independent controls as the editorial cards", () => {
  const ranked = [pluto, ...Array.from({ length: 11 }, (_, index) => theme("theme-" + index, "ランク " + index))];
  const onOpen = vi.fn();
  const state = { data: { total: 13, popular: { ja: ranked, en: [] }, featured: ranked.slice(0, 7), recent: [] },
    failed: false, busy: false, retry: vi.fn() };
  const { rerender } = render(<HomeThemes state={state} onOpen={onOpen} onBrowse={vi.fn()} part="featured"/>);
  const rankings = screen.getByRole("region", { name: "注目のテーマ" });
  const more = within(rankings).getByRole("button", { name: "もっと見る" });
  const featuredMore = within(screen.getByRole("region", { name: "紹介テーマ" })).getByRole("button", { name: "もっと見る" });
  expect(more.getAttribute("aria-expanded")).toBe("false");
  expect(more.getAttribute("aria-controls")).toBe(within(rankings).getByRole("list").id);
  fireEvent.click(more);
  expect(within(rankings).getByRole("button", { name: "閉じる" }).getAttribute("aria-expanded")).toBe("true");
  expect(featuredMore.getAttribute("aria-expanded")).toBe("false");
  expect(within(rankings).getAllByRole("listitem")).toHaveLength(12);
  expect(within(rankings).getAllByRole("link").map(link => link.getAttribute("href"))).toEqual(ranked.map(item => "/t/" + item.id));
  fireEvent.click(within(rankings).getByRole("button", { name: "閉じる" }));
  expect(within(rankings).getByRole("button", { name: "もっと見る" }).getAttribute("aria-expanded")).toBe("false");
  expect(screen.getAllByRole("heading").map(heading => heading.textContent)).toEqual(["注目のテーマ", "紹介テーマ"]);
  rerender(<HomeThemes state={{ ...state, data: { ...state.data, popular: { ja: [], en: [] } } }} onOpen={onOpen} onBrowse={vi.fn()} part="featured"/>);
  expect(screen.queryByRole("region", { name: "注目のテーマ" })).toBeNull();
});

it("shows card placeholders for the initial request and retry, then replaces them with live cards", async () => {
  let reply!: (response: Response) => void;
  vi.stubGlobal("fetch", () => new Promise<Response>(resolve => { reply = resolve; }));
  function Home() {
    const state = useHomeThemes(null);
    return <HomeThemes state={state} onOpen={vi.fn()} onBrowse={vi.fn()} />;
  }
  render(<Home/>);
  const placeholders = () => screen.queryByRole("group", { name: "テーマを読み込み中" });
  expect(placeholders()?.getAttribute("aria-busy")).toBe("true");
  expect(screen.queryByRole("button", { name: "再試行" })).toBeNull();
  await act(async () => reply(new Response(null, { status: 503 })));
  expect(placeholders()).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "再試行" }));
  expect(placeholders()).toBeTruthy();
  expect(screen.queryByRole("button", { name: "再試行" })).toBeNull();
  await act(async () => reply(Response.json({ total: 1, popular: { ja: [film] }, featured: [pluto], recent: [] })));
  expect(placeholders()).toBeNull();
  expect(screen.getByRole("link", { name: /黒澤映画/ })).toBeTruthy();
});

it("uses the same neutral English heading while loading and after the catalogue arrives", () => {
  const state = { data: null, failed: false, busy: true, retry: vi.fn() };
  const content = (value: Parameters<typeof HomeThemes>[0]["state"]) =>
    <UiLocaleProvider initialLocale="en"><HomeThemes state={value} part="featured" onOpen={vi.fn()} onBrowse={vi.fn()}/></UiLocaleProvider>;
  const { rerender } = render(content(state));
  expect(screen.getByText("Themes in focus")).toBeTruthy();
  rerender(content({ ...state, busy: false, data: { total: 1, popular: { en: [film], ja: [] }, featured: [], recent: [] } }));
  expect(screen.getByRole("region", { name: "Themes in focus" })).toBeTruthy();
});
