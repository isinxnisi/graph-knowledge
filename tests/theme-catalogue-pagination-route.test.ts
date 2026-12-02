import { beforeEach, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ guard: vi.fn(), service: vi.fn(), themes: vi.fn(), dates: vi.fn() }));
vi.mock("../lib/server/knowledge-read-runtime", () => ({ knowledgeReadGuard: mocks.guard }));
vi.mock("../lib/server/knowledge-publication-preview", () => ({ knowledgePublicationPreview: mocks.service }));
vi.mock("../app/api/knowledge/public/theme-publication-dates", () => ({ themeFirstPublicationDates: mocks.dates }));

import { GET } from "../app/api/knowledge/public/route";

const themes = ["new", "middle", "old"].map((name, index) => ({
  id: "theme:" + name, revision: index + 1, title: name, description: name, initialView: "timeline",
  hasTimeline: true, entityIds: ["entity:related"],
}));
const catalogue = { themes, focusIds: ["entity:related"] };
const request = (query = "") => GET(new Request("https://plunode.net/api/knowledge/public?mode=themes" + query));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.service.mockResolvedValue({ themes: mocks.themes });
  mocks.themes.mockResolvedValue(catalogue);
});

it("従来のテーマ一覧は全件を同じ形で返し、別名も問い合わせる", async () => {
  const response = await request("&entityId=entity%3Arelated");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(catalogue);
  expect(mocks.themes).toHaveBeenCalledWith({ entityId: "entity:related" }, true);
  expect(mocks.dates).not.toHaveBeenCalled();
});

it("公開一覧の絞り込み・並び順を保ち、指定区間と次の位置を返す", async () => {
  const first = await request("&limit=2&q=webb&kind=timeline&order=name&language=en");
  expect(first.status).toBe(200);
  expect(await first.json()).toEqual({ ...catalogue, themes: themes.slice(0, 2), total: 3, nextOffset: 2 });
  expect(mocks.themes).toHaveBeenCalledWith({ q: "webb", kind: "timeline", order: "name", language: "en" }, false);

  const last = await request("&limit=2&offset=2");
  expect(await last.json()).toEqual({ ...catalogue, themes: themes.slice(2), total: 3, nextOffset: null });
  const pastEnd = await request("&limit=50&offset=9007199254740991");
  expect(await pastEnd.json()).toEqual({ ...catalogue, themes: [], total: 3, nextOffset: null });
});

it.each(["&offset=0", "&limit=", "&limit=0", "&limit=51", "&limit=1.5", "&limit=1e1", "&limit=2&offset=-1", "&limit=2&offset=9007199254740992"])(
  "不正なページ指定 %s は公開一覧を読まず、通常の400応答を返す",
  async (query) => {
    const response = await request(query);
    expect(response.status).toBe(400);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ error: "検索条件を確認してください" });
    expect(mocks.service).not.toHaveBeenCalled();
  },
);

it("公開日時の取得はページ内のテーマだけに適用できる", async () => {
  const firstPublishedAt = "2026-11-29T00:00:00.000Z";
  mocks.dates.mockResolvedValue(new Map([[themes[1].id, firstPublishedAt]]));
  const response = await request("&limit=1&offset=1&publicationDates=1");
  expect(mocks.dates).toHaveBeenCalledWith([themes[1].id]);
  expect(await response.json()).toEqual({ ...catalogue, themes: [{ ...themes[1], firstPublishedAt }], total: 3, nextOffset: 2 });
});

it("passes valid genre and tag selections to the whole catalogue and returns choices on a zero-result page", async () => {
  const classifications = { genres: [], tags: [] };
  mocks.themes.mockResolvedValue({ themes: [], classifications });
  const response = await request("&limit=2&genreIds=games,film-tv&tagIds=design,japan&classificationChoices=1&q=Webb");
  expect(mocks.themes).toHaveBeenCalledWith({
    q: "Webb", genreIds: ["games", "film-tv"], tagIds: ["design", "japan"], classificationChoices: true,
  }, false);
  expect(await response.json()).toEqual({ themes: [], classifications, total: 0, nextOffset: null });
  expect((await request("&limit=2&tagIds=design,,japan")).status).toBe(400);
  await request("&limit=2&genreIds=&tagIds=");
  expect(mocks.themes).toHaveBeenLastCalledWith({}, false);
});
