import type { Pool } from "pg";
import type { KnowledgeThemeSummary } from "../domain/knowledge-theme-reader";
import { mediaSlot, type MediaLanguage } from "../domain/theme-media";
import { publicVideoViewCounts } from "./theme-media-youtube";

const languages = ["ja", "en"] as const;
const dayMs = 86_400_000;
const rotationDays = 14;
const displayLimit = 12;

type Video = { language: MediaLanguage; videoId: string };
type VideoTheme = {
  id: string;
  revision: number;
  generation: number;
  publishedAt: string;
  videos: Video[];
};
type RefreshRow = { language: MediaLanguage; video_id: string; checked_at: Date };
type Db = Pick<Pool, "query">;
const videoKey = ({ language, videoId }: Video) => language + ":" + videoId;

export function homePopularCandidateLimit(value = process.env.PLUNODE_HOME_POPULAR_THEME_LIMIT) {
  if (value === undefined) return 100;
  const limit = Number(value);
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new Error("PLUNODE_HOME_POPULAR_THEME_LIMIT must be a positive integer");
  }
  return limit;
}

function rotationBucket(id: string) {
  let bucket = 0;
  for (const char of id) bucket = (bucket * 31 + char.charCodeAt(0)) % rotationDays;
  return bucket;
}

type CountReader = typeof publicVideoViewCounts;
type DateReader = (ids: string[]) => Promise<Map<string, string>>;
type ThemeReader = () => Promise<KnowledgeThemeSummary[]>;

/** Collect from the current public catalogue and the placement for that exact theme revision. */
async function publishedVideoThemes(db: Db, catalogue: KnowledgeThemeSummary[], firstDates: DateReader) {
  if (!catalogue.length) return [];
  const { rows } = await db.query<{ theme_id: string; theme_revision: number; generation: number; slots: unknown }>(
    `SELECT media.* FROM site_theme_media media
       JOIN unnest($1::text[], $2::integer[]) AS published(id, revision)
       ON media.theme_id=published.id AND media.theme_revision=published.revision`,
    [catalogue.map(theme => theme.id), catalogue.map(theme => theme.revision)],
  );
  const themes = rows.flatMap(row => {
    const videos = mediaSlot.array().parse(row.slots).flatMap(slot => {
      if (slot.kind !== "video" || !slot.positions.some(position => position.kind === "theme")) return [];
      return languages.flatMap(language => {
        const edition = slot.editions[language];
        return edition ? [{ language, videoId: edition.videoId }] : [];
      });
    });
    return videos.length ? [{ id: row.theme_id, revision: row.theme_revision, generation: row.generation, videos }] : [];
  });
  const dates = await firstDates(themes.map(theme => theme.id));
  const fallbackDates = new Map(catalogue.map(theme => [theme.id, theme.publishedAt]));
  return themes.map((theme): VideoTheme => ({
    ...theme, publishedAt: dates.get(theme.id) ?? fallbackDates.get(theme.id) ?? "",
  })).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.id.localeCompare(b.id));
}

export async function refreshHomePopularThemes(pool: Pool, catalogue: ThemeReader, firstDates: DateReader,
  readCounts: CountReader = publicVideoViewCounts, now = new Date(), limit = homePopularCandidateLimit()) {
  // Enforce retention even when YouTube is unavailable or the daily refresh needs a retry.
  await pool.query("DELETE FROM site_youtube_video_views WHERE checked_at <= $1::timestamptz - interval '30 days'", [now]);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows: [{ acquired }] } = await client.query<{ acquired: boolean }>(
      "SELECT pg_try_advisory_xact_lock(71900360) AS acquired",
    );
    const day = new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
    if (!acquired || (await client.query(
      "SELECT 1 FROM site_home_popular_refresh WHERE id AND completed_on >= $1", [day],
    )).rowCount) {
      await client.query("ROLLBACK");
      return null;
    }

    const themes = await publishedVideoThemes(client, await catalogue(), firstDates);
    const { rows: previous } = await client.query<RefreshRow>(
      "SELECT language, video_id, checked_at FROM site_youtube_video_views",
    );
    const lastChecked = new Map(previous.map(row => [videoKey({ language: row.language, videoId: row.video_id }), row.checked_at]));
    const checked = new Map<string, string | null>();
    const observations: (Video & { viewCount: string | null })[] = [];
    async function refresh(videos: Video[]) {
      const pending = [...new Map(videos.map(video => [videoKey(video), video])).entries()]
        .filter(([key]) => !checked.has(key));
      if (!pending.length) return;
      const counts = await readCounts(pending.map(([, video]) => video));
      for (const [key, video] of pending) {
        const viewCount = counts.get(key) ?? null;
        checked.set(key, viewCount);
        observations.push({ ...video, viewCount });
      }
    }

    const ranking: { themeId: string; revision: number; generation: number; language: MediaLanguage; videoId: string; priority: number }[] = [];
    let offset = 0;
    let candidates = 0;
    while (offset < themes.length && candidates < limit) {
      // Fill the candidate list even when newer placements contain reserved or removed videos.
      const group = themes.slice(offset, offset + Math.max(20, limit - candidates));
      await refresh(group.flatMap(theme => theme.videos));
      for (const theme of group) {
        const representatives = languages.flatMap(language => {
          const video = theme.videos.find(video => video.language === language && checked.get(videoKey(video)) != null);
          return video ? [video] : [];
        });
        if (!representatives.length) continue;
        candidates++;
        for (const video of representatives) ranking.push({
          themeId: theme.id, revision: theme.revision, generation: theme.generation, ...video, priority: candidates,
        });
        if (candidates === limit) break;
      }
      offset += group.length;
    }

    const bucket = Math.floor(Date.parse(day) / dayMs) % rotationDays;
    await refresh(themes.slice(offset).flatMap(theme => theme.videos).filter(video => {
      const previous = lastChecked.get(videoKey(video));
      return rotationBucket(video.videoId) === bucket || (previous && now.getTime() - previous.getTime() >= 28 * dayMs);
    }));
    if (observations.length) await client.query(
      `INSERT INTO site_youtube_video_views (language,video_id,view_count,checked_at)
       SELECT language,"videoId","viewCount",$2::timestamptz
       FROM jsonb_to_recordset($1::jsonb) AS rows(language text,"videoId" text,"viewCount" bigint)
       ON CONFLICT (language,video_id) DO UPDATE
       SET view_count=EXCLUDED.view_count,checked_at=EXCLUDED.checked_at`, [JSON.stringify(observations), now],
    );
    await client.query("DELETE FROM site_home_popular_video_theme");
    if (ranking.length) await client.query(
      `INSERT INTO site_home_popular_video_theme (theme_id,theme_revision,media_generation,language,video_id,priority)
       SELECT "themeId",revision,generation,language,"videoId",priority
       FROM jsonb_to_recordset($1::jsonb) AS rows("themeId" text,revision integer,generation integer,language text,"videoId" text,priority integer)`,
      [JSON.stringify(ranking)],
    );
    await client.query(
      `INSERT INTO site_home_popular_refresh (id,completed_on) VALUES (true,$1)
       ON CONFLICT (id) DO UPDATE SET completed_on=EXCLUDED.completed_on`, [day],
    );
    await client.query("COMMIT");
    return { themes: candidates, videos: new Set(observations.map(video => video.videoId)).size };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function readHomePopularThemes(db: Db, catalogue: ReadonlyMap<string, KnowledgeThemeSummary>) {
  const result: Record<MediaLanguage, KnowledgeThemeSummary[]> = { ja: [], en: [] };
  if (!catalogue.size) return result;
  const { rows } = await db.query<{ theme_id: string; theme_revision: number; language: MediaLanguage }>(
    `SELECT r.theme_id, r.theme_revision, r.language
       FROM site_home_popular_video_theme r
       JOIN site_theme_media media ON media.theme_id=r.theme_id AND media.theme_revision=r.theme_revision AND media.generation=r.media_generation
       JOIN site_youtube_video_views views ON views.language=r.language AND views.video_id=r.video_id
       WHERE views.view_count IS NOT NULL AND views.checked_at > now() - interval '30 days'
       ORDER BY views.view_count DESC, r.priority, r.theme_id`,
  );
  for (const row of rows) {
    const theme = catalogue.get(row.theme_id);
    if (theme?.revision === row.theme_revision && result[row.language].length < displayLimit) result[row.language].push(theme);
  }
  return result;
}
