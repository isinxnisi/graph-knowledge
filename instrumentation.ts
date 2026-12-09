export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NEXT_PHASE !== "phase-production-build"
    && process.env.GRAPH_DATASET === "public-kg" && process.env.MEMBER_STORAGE_ENABLED === "1"
    && process.env.PLUNODE_YOUTUBE_API_KEY) {
    const { startHomePopularThemesRefresh } = await import("./lib/server/home-popular-themes-worker");
    startHomePopularThemesRefresh();
  }
}
