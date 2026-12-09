// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import DiscoveryHomeShowcase from "../components/DiscoveryHomeShowcase";
import { HomeThemes } from "../components/ThemeDiscovery";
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
  fireEvent.click(screen.getByRole("button", { name: "次のスライド" }));
  expect(screen.getByRole("link", { name: /ウォークマン/ })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "次のスライド" }));
  fireEvent.click(screen.getByRole("link", { name: /黒澤映画/ }));
  expect(open).toHaveBeenCalledWith({ id: "film", revision: 1 });
  fireEvent.click(screen.getByRole("button", { name: "次のスライド" }));
  expect(screen.getByRole("link", { name: "PLUTOの関係図" })).toBeTruthy();
}, 15_000);

it("offers manual controls with reduced motion and keeps an empty ranking out of the page", () => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  render(<DiscoveryHomeShowcase example={example} pluto={pluto} onTheme={vi.fn()}/>);
  act(() => { vi.advanceTimersByTime(8000); });
  expect(screen.getByRole("link", { name: "PLUTOの関係図" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "一時停止" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "次のスライド" }));
  expect(screen.getByRole("link", { name: /PLUTOのテーマ/ })).toBeTruthy();
});

it("renders all 12 ranking cards, before the editorial cards, in the order supplied by the server", () => {
  const ranked = [pluto, ...Array.from({ length: 11 }, (_, index) => theme("theme-" + index, "ランク " + index))];
  const onOpen = vi.fn();
  const state = { data: { total: 13, popular: { ja: ranked, en: [] }, featured: [fourth], recent: [] },
    failed: false, busy: false, retry: vi.fn() };
  const { rerender } = render(<HomeThemes state={state} onOpen={onOpen} onBrowse={vi.fn()} part="featured"/>);
  const rankings = screen.getByRole("region", { name: "YouTubeでよく見られているテーマ" });
  expect(within(rankings).getAllByRole("listitem")).toHaveLength(12);
  expect(within(rankings).getAllByRole("link").map(link => link.getAttribute("href"))).toEqual(ranked.map(item => "/t/" + item.id));
  expect(within(rankings).queryByRole("button", { name: "もっと見る" })).toBeNull();
  expect(screen.getAllByRole("heading").map(heading => heading.textContent)).toEqual(["YouTubeでよく見られているテーマ", "紹介テーマ"]);
  rerender(<HomeThemes state={{ ...state, data: { ...state.data, popular: { ja: [], en: [] } } }} onOpen={onOpen} onBrowse={vi.fn()} part="featured"/>);
  expect(screen.queryByRole("region", { name: "YouTubeでよく見られているテーマ" })).toBeNull();
});
