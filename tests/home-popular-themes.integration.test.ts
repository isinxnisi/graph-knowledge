import { afterAll, expect, it, vi } from "vitest";
import { Pool } from "pg";
import type { KnowledgeThemeSummary } from "../lib/domain/knowledge-theme-reader";
import type { MediaSlot } from "../lib/domain/theme-media";
import { readHomePopularThemes, refreshHomePopularThemes } from "../lib/server/home-popular-themes";
import { migrateMemberDatabase } from "../lib/server/member/migrate";

const url = process.env.HOME_POPULAR_TEST_DATABASE;
let pool: Pool | undefined;
afterAll(async () => { await pool?.end(); });

it.skipIf(!url)("fills the latest eligible cohort, orders editions, retains older counts and publishes only committed refreshes", async () => {
  const target = new URL(url!);
  if (target.hostname !== "127.0.0.1" || target.pathname !== "/home_popular_test") throw new Error("Use the fixture database");
  pool = new Pool({ connectionString: url, max: 4 });
  const stages = Array(42).fill(false);
  stages[0] = true; stages[1] = true; stages[37] = true; stages[41] = true;
  await migrateMemberDatabase(pool, ...stages);
  await migrateMemberDatabase(pool, ...stages);
  expect((await pool.query("SELECT name FROM member_migration ORDER BY name DESC LIMIT 1")).rows[0].name)
    .toBe("060-home-popular-themes.sql");

  const now = new Date();
  const day = 86_400_000;
  const ids = ["reserved", "new", "next", ...Array.from({ length: 20 }, (_, i) => "older" + i)];
  const catalogue = ids.map((id, index): KnowledgeThemeSummary => ({
    id, title: id, description: "", revision: 1, initialView: "graph", hasTimeline: false,
    entityIds: [], recordIds: [], publishedAt: new Date(now.getTime() + index * day).toISOString(),
  }));
  const dates = async () => new Map(ids.map((id, index) => [id, new Date(now.getTime() - index * day).toISOString()]));
  const byId = new Map(catalogue.map(theme => [theme.id, theme]));
  const id = (index: number, language: string) => language + String(index).padStart(9, "0");
  for (const [index, theme] of catalogue.entries()) {
    const slot: MediaSlot = { id: "top", kind: "video", format: "landscape", positions: [{ kind: "theme" }],
      editions: { ja: { videoId: id(index, "ja") }, en: { videoId: id(index, "en") } } };
    await pool.query("INSERT INTO site_theme_media VALUES ($1,1,1,$2)", [theme.id, JSON.stringify([slot])]);
  }
  await pool.query(`INSERT INTO site_youtube_video_views VALUES
    ('ja',$1,1000,$2),('ja','expired0012',9,$3)`, [id(22, "ja"), new Date(now.getTime() - 29 * day), new Date(now.getTime() - 31 * day)]);

  type Video = { language: "ja" | "en"; videoId: string };
  const counts = vi.fn(async (videos: Video[]) => new Map(videos.flatMap(({ language, videoId }) => {
    const number = Number(videoId.slice(2));
    if (number === 0) return [];
    return [[language + ":" + videoId, String(language === "ja" ? number : 100 - number)]];
  })));
  const once = () => refreshHomePopularThemes(pool!, async () => catalogue, dates, counts, now, 2);
  const runs = await Promise.all([once(), once()]);
  expect(runs.filter(Boolean)).toHaveLength(1);
  expect(runs.find(Boolean)?.themes).toBe(2);
  const rank = async () => {
    const result = await readHomePopularThemes(pool!, byId);
    return [result.ja.map(theme => theme.id), result.en.map(theme => theme.id)];
  };
  expect(await rank()).toEqual([["next", "new"], ["new", "next"]]);
  expect((await pool.query("SELECT video_id FROM site_youtube_video_views WHERE video_id=$1 OR video_id='expired0012'", [id(22, "ja")])).rows)
    .toEqual([{ video_id: id(22, "ja") }]);
  expect(counts.mock.calls.flatMap(([videos]) => videos.map(video => video.videoId))).toContain(id(22, "ja"));

  const failingCounts = vi.fn(async () => { throw Error("offline"); });
  await expect(refreshHomePopularThemes(pool, async () => catalogue, dates, failingCounts, new Date(now.getTime() + day), 2))
    .rejects.toThrow("offline");
  expect(await rank()).toEqual([["next", "new"], ["new", "next"]]);
  const afterEdit = await pool.query("UPDATE site_theme_media SET generation=2 WHERE theme_id='next'");
  expect(afterEdit.rowCount).toBe(1);
  expect(await rank()).toEqual([["new"], ["new"]]);
  expect(await refreshHomePopularThemes(pool, async () => catalogue, dates, counts, new Date(now.getTime() + day), 3))
    .toMatchObject({ themes: 3 });
  expect(await rank()).toEqual([["older0", "next", "new"], ["new", "next", "older0"]]);
});
