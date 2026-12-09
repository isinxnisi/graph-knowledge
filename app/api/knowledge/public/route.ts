import { classificationIds } from "../../../../lib/domain/theme-classification";
import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { knowledgeThemeHome } from "../../../../lib/server/knowledge-theme-home";
import { knowledgeReadGuard } from "../../../../lib/server/knowledge-read-runtime";
import { knowledgePublicationPreview } from "../../../../lib/server/knowledge-publication-preview";
import { knowledgeDiscoveryScope } from "../../../../lib/server/knowledge-discovery-scope";
import { withPublishedThemeMedia } from "../../../../lib/server/published-theme-media";

import { publicationCursorGeneration } from "../../../../lib/server/knowledge-publication";
import { themeFirstPublicationDates } from "../../../../lib/server/theme-publication-dates";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };
const themePageInteger = z.string().regex(/^(?:0|[1-9]\d*)$/).transform(Number).pipe(z.number().int().nonnegative());
const themePagination = z.object({
  limit: themePageInteger.pipe(z.number().min(1).max(50)),
  offset: themePageInteger.default(0),
});
export async function GET(request: Request) {
  try {
    knowledgeReadGuard(request);
    const params = new URL(request.url).searchParams;
    const mode = params.get("mode") ?? "search";
    const generation = params.get("generation") ?? undefined;
    const pagination = mode === "themes" && (params.has("limit") || params.has("offset"))
      ? themePagination.parse({ limit: params.get("limit") ?? undefined, offset: params.get("offset") ?? undefined })
      : null;
    const service = await knowledgePublicationPreview();
    let result: unknown;
    if (mode === "theme-home") result = await knowledgeThemeHome(service);
    else if (mode === "status") result = await service.status();
    else if (mode === "themes") {
      const filter = (key: "genreIds" | "tagIds") => {
        const ids = params.get(key);
        return ids ? { [key]: classificationIds.parse(ids.split(",")) } : {};
      };
      const catalogue = await service.themes({
        ...(params.has("entityId") ? {entityId: params.get("entityId")!} : {}),
        ...(params.has("q") ? {q: params.get("q")!} : {}),
        ...(params.has("kind") ? {kind: params.get("kind")!} : {}),
        ...(params.has("order") ? {order: params.get("order")!} : {}),
        ...(params.has("language") ? {language: params.get("language")!} : {}),
        ...filter("genreIds"),
        ...filter("tagIds"),
        ...(params.get("classificationChoices") === "1" ? {classificationChoices: true} : {}),
      }, !pagination);
      const end = pagination ? pagination.offset + pagination.limit : catalogue.themes.length;
      const page = pagination ? {
        ...catalogue,
        themes: catalogue.themes.slice(pagination.offset, end),
        total: catalogue.themes.length,
        nextOffset: end < catalogue.themes.length ? end : null,
      } : catalogue;
      if (params.get("publicationDates") === "1") {
        const dates = await themeFirstPublicationDates(page.themes.map(theme => theme.id));
        result = {...page, themes:page.themes.map(theme => ({...theme, firstPublishedAt:dates.get(theme.id) ?? null}))};
      } else result = page;
    }
    else if (mode === "theme") {
      const language = params.get("language");
      const read = await service.theme({ themeId: params.get("themeId") ?? "", ...(language === null ? {} : { language }), ...(params.has("revision") ? { revision: Number(params.get("revision")) } : {}) });
      result = params.get("media") === "1" ? await withPublishedThemeMedia(read, language === "en" ? "en" : "ja") : read;
    }
    else if (mode === "entities") {
      const scope=params.has('collection')?await knowledgeDiscoveryScope(service,params.get('collection')!,generation??publicationCursorGeneration(params.get('cursor'))):null;
      result = await service.entities({ generation:scope?.generation??generation, ...(scope?{scopeIds:scope.ids}:{}), ...(params.has("entityId") ? { entityId: params.get("entityId")! } : {}), ...(params.has("entityIds") ? { entityIds: (params.get("entityIds") ?? "").split(",").filter(Boolean) } : {}), ...(params.has("q") ? { q: params.get("q")! } : {}), ...(params.has("kind") ? { kind: params.get("kind")! } : {}), ...(params.has('predicates')?{predicates:params.get('predicates')!.split(',')}:{}), ...(params.has('roleId')?{roleId:params.get('roleId')!}:{}), ...(params.has('aroundId')?{aroundId:params.get('aroundId')!}:{}), limit: Number(params.get("limit") ?? 20), ...(params.has("cursor") ? { cursor: params.get("cursor")! } : {}) });
    }
    else if (mode === "facets") result = await service.facets({ generation });
    else if (mode === "record-version") result = await service.recordVersion(params.get("recordId")??"",Number(params.get("revision")));
    else if (mode === "record") result = await service.detail({ generation, recordId: params.get("recordId") ?? "" });
    else if (mode === "graph") result = await service.graph({ generation, recordIds: (params.get("recordIds") ?? "").split(",").filter(Boolean) });
    else if (mode === "neighbors") {
      const direction = params.get("direction") ?? "both";
      if (direction !== "both" && direction !== "in" && direction !== "out") return NextResponse.json({ error: "関係の向きが不正です" }, { status: 400, headers });
      result = await service.neighbors({ generation, entityId: params.get("entityId") ?? "", direction, limit: Number(params.get("limit") ?? 20), ...(params.has("cursor") ? { cursor: params.get("cursor")! } : {}) });
    }
    else if (mode === "paths") result = await service.paths({ generation, fromEntityId: params.get("from") ?? "", toEntityId: params.get("to") ?? "", maxDepth: Number(params.get("maxDepth") ?? 3), limit: Number(params.get("limit") ?? 10) });
    else if (mode === "search") {
      const query: Record<string, unknown> = {};
      for (const [key, value] of params) if (key !== "mode"&&key!=='collection') query[key] = key === "limit" ? Number(value) : key==='predicates'?value.split(','):value;
      if(params.has('collection')){const scope=await knowledgeDiscoveryScope(service,params.get('collection')!,generation??publicationCursorGeneration(params.get('cursor')));query.generation=scope.generation;query.scopeIds=scope.ids;}
      result = await service.search(query);
    } else return NextResponse.json({ error: "読取方法が不正です" }, { status: 400, headers });
    return NextResponse.json(result, { headers });
  } catch (error) {
    const status = error instanceof ZodError ? 400 : error instanceof Error && "status" in error && typeof error.status === "number" ? error.status : 503;
    const message = error instanceof ZodError ? "検索条件を確認してください" : status < 500 && error instanceof Error ? error.message : "読取データを準備できません。処理状態を確認して再試行してください。";
    return NextResponse.json({ error: message, ...(status===410&&error instanceof Error&&"code" in error&&error.code==="GENERATION_EXPIRED"?{code:error.code}:{}) }, { status, headers });
  }
}
