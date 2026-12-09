import "server-only";
import { memberRuntime } from "./member/runtime";
import { knowledgePublicationPreview } from "./knowledge-publication-preview";
import { refreshHomePopularThemes } from "./home-popular-themes";
import { themeFirstPublicationDates } from "./theme-publication-dates";

export function startHomePopularThemesRefresh() {
  let running = false;
  async function tick() {
    if (running) return;
    running = true;
    try {
      const result = await refreshHomePopularThemes(memberRuntime().pool, async () => {
        const reader = await knowledgePublicationPreview();
        return (await reader.themes()).themes;
      }, themeFirstPublicationDates);
      if (result) console.info("TOPのYouTube再生数を更新", result);
    } catch (error) {
      if ((error as { code?: string } | null)?.code !== "42P01") {
        console.error("TOPのYouTube再生数を更新できませんでした");
      }
    } finally {
      running = false;
    }
  }

  setTimeout(() => { void tick(); }, 0).unref();
  setInterval(() => { void tick(); }, 15 * 60_000).unref();
}
