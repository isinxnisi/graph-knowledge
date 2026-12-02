import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { knowledgeIdSchema, knowledgeRevisionSchema, knowledgeThemeContentSchema } from "../domain/knowledge-foundation";
import { themeClassificationSchema } from "../domain/theme-classification";
import { knowledgeDigest } from "./knowledge-foundation";
import { lockThemeCaseBinding } from "./knowledge-theme-editions";
import { classificationRef, readThemeClassifications, themeClassificationCatalogue, writeThemeClassification } from "./theme-classification";

const editionSchema = z.strictObject({
  revision: knowledgeRevisionSchema,
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  classification: themeClassificationSchema.nullable(),
  reason: z.string().trim().min(1).max(500),
});
export const classificationPlanSchema = z.strictObject({
  origin: z.enum(["https://plunode.net", "https://graph-beta.isinxnisi.com"]),
  themes: z.array(z.strictObject({ id: knowledgeIdSchema, editions: z.array(editionSchema).min(1).max(3) })),
}).superRefine((plan, ctx) => {
  const ids = new Set<string>();
  for (const entry of plan.themes) {
    if (ids.has(entry.id) || new Set(entry.editions.map(edition => edition.revision)).size !== entry.editions.length)
      ctx.addIssue({ code: "custom", message: "計画内のテーマまたは版が重複しています" });
    ids.add(entry.id);
  }
});
type Plan = z.infer<typeof classificationPlanSchema>;
export const classificationFingerprint = (content: unknown) => knowledgeDigest(knowledgeThemeContentSchema.parse(content));

function liveEditions(db: Pool | PoolClient, id?: string) {
  return db.query<{
    id: string; revision: number; content: unknown; visibility: string;
    published: boolean; working: boolean; editorial: boolean;
    productionConflict: boolean;
  }>(`SELECT o.id,r.revision,r.content,o.visibility,
      coalesce(r.revision=h.published_revision,false) AS published, r.revision=o.current_revision AS working,
      coalesce(r.revision=d.revision,false) AS editorial, h.production_conflict IS NOT NULL AS "productionConflict"
    FROM knowledge75.objects o
    JOIN knowledge75.theme_publications h ON h.theme_id=o.id
    LEFT JOIN knowledge75.theme_operator_drafts d ON d.theme_id=o.id
    JOIN knowledge75.revisions r ON r.kind=o.kind AND r.id=o.id
     AND r.revision IN (o.current_revision,h.published_revision,d.revision)
    WHERE o.kind='theme' AND ($1::text IS NULL OR o.id=$1) ORDER BY o.id,r.revision`, [id ?? null]);
}

export async function inventoryThemeClassifications(knowledge: Pool) {
  const { rows } = await liveEditions(knowledge);
  const saved = await readThemeClassifications(knowledge, rows.map(r => r.id), rows.map(r => r.revision));
  return rows.map(({ content, ...row }) => {
    const theme = knowledgeThemeContentSchema.parse(content);
    return {
      ...row, fingerprint: classificationFingerprint(theme), title: theme.title, description: theme.description,
      readings: theme.reading?.map(item => ({ locale: item.locale, hook: item.hook, lead: item.lead })),
      classification: saved.get(classificationRef(row.id, row.revision)) ?? null,
    };
  });
}

export async function backfillThemeClassifications(member: Pool, knowledge: Pool, plan: Plan, apply: boolean) {
  const live = await liveEditions(knowledge);
  const planned = new Map(plan.themes.map(entry => [entry.id, entry.editions]));
  const ids = new Set([...planned.keys(), ...live.rows.map(r => r.id)]);
  const report = [];
  for (const id of ids) {
    const m = await member.connect();
    const k = await knowledge.connect().catch(error => { m.release(); throw error; });
    try {
      await m.query(apply ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      if (apply) {
        await m.query("SET LOCAL lock_timeout='4s'");
        await lockThemeCaseBinding(m, id);
        // This short fence uses the same member -> knowledge ordering as
        // registration processing. No content fetch occurs in the write path.
        await m.query("LOCK TABLE knowledge_missions.theme_registrations IN SHARE MODE");
      }
      await k.query(apply ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      if (apply) {
        await k.query("SET LOCAL lock_timeout='4s'");
        await k.query("SELECT pg_advisory_xact_lock(hashtextextended('knowledge-record-writes-v1',0))");
      }
      const { rows } = await liveEditions(k, id);
      // A needs-changes receipt is terminal. Treat it as historical only
      // when its exact target is older than every live edition and a later
      // receipt for that same baseline actually saved a newer revision.
      const { active, unresolved } = (await m.query<{ active: boolean; unresolved: boolean }>(`
        WITH receipts AS (
          SELECT r.*,
            CASE WHEN jsonb_typeof(r.input->'target'->'revision')='number'
              THEN (r.input->'target'->>'revision')::numeric END AS target_revision
          FROM knowledge_missions.theme_registrations r WHERE r.theme_id=$1
        )
        SELECT EXISTS (
          SELECT 1 FROM theme_production.cases c WHERE c.origin=$2 AND c.status NOT IN ('completed','abandoned')
            AND (c.theme_id=$1 OR EXISTS (
              SELECT 1 FROM theme_production.submissions s JOIN receipts r
                ON r.request_id=s.command_request_id AND r.owner_id=s.owner_id
              WHERE s.case_id=c.id AND s.command_action IN ('submit-theme','update-theme')
            ))
          UNION ALL SELECT 1 FROM receipts r WHERE r.state IN ('saved','processing')
        ) AS active,
        EXISTS (
          SELECT 1 FROM receipts r WHERE r.state='needs-changes'
            AND NOT EXISTS (
              SELECT 1 FROM receipts later
              WHERE r.target_revision < $3
                AND later.owner_id=r.owner_id AND later.created_at>r.created_at
                AND later.input->'target'=r.input->'target'
                AND (later.input->'editorial') IS NOT DISTINCT FROM (r.input->'editorial')
                AND later.state IN ('published','published-with-issues') AND later.result->>'id'=$1
                AND CASE WHEN jsonb_typeof(later.result->'revision')='number'
                  THEN (later.result->>'revision')::numeric > r.target_revision ELSE false END
            )
        ) AS unresolved`, [id, plan.origin, rows[0]?.revision ?? null])).rows[0];
      const editions = planned.get(id) ?? [];
      const saved = await readThemeClassifications(k, rows.map(row => row.id), rows.map(row => row.revision));
      const catalogue = editions.some(edition => edition.classification) ? await themeClassificationCatalogue(k) : null;
      const editionChanged = editions.some(edition => !rows.some(row => row.revision === edition.revision
        && classificationFingerprint(row.content) === edition.fingerprint));
      const hasUnreviewedEdition = rows.some(row => row.visibility === "public" &&
        !saved.has(classificationRef(id, row.revision)) && !editions.some(edition => edition.revision === row.revision));
      for (const row of rows) {
        const edition = editions.find(item => item.revision === row.revision);
        const before = saved.get(classificationRef(id, row.revision)) ?? null;
        const after = edition?.classification && catalogue?.normalize(edition.classification) || null;
        const held = row.visibility !== "public" ? "非表示のテーマ" : active ? "制作・見直し・登録が進行中"
          : unresolved ? "要修正の受付が現行版と競合するか、後続の反映を未確認"
          : row.productionConflict ? "制作版と公開版の照合が必要"
          : editionChanged ? "調査した版から変更あり" : !edition ? "対象版を未調査"
          : !after ? edition.reason : hasUnreviewedEdition ? "公開版と別の未調査版がある" : null;
        const state = before ? "kept" : held ? "held" : apply ? "applied" : "ready";
        if (state === "applied" && after) await writeThemeClassification(k, id, row.revision, after, "backfill");
        report.push({ id, title: knowledgeThemeContentSchema.parse(row.content).title, revision: row.revision,
          published: row.published, working: row.working, editorial: row.editorial, state, before,
          after: state === "kept" ? before : after, reason: state === "kept" ? "保存済みの判断を維持" : held ?? edition?.reason });
      }
      for (const edition of editions.filter(item => !rows.some(row => row.revision === item.revision))) {
        report.push({ id, revision: edition.revision, state: "held", before: null, after: edition.classification, reason: "調査した版は現在の提供・作業対象から外れた" });
      }
      await k.query("COMMIT");
      await m.query("COMMIT");
    } catch (error) {
      await k.query("ROLLBACK");
      await m.query("ROLLBACK");
      if (typeof error !== "object" || error === null || !("code" in error) || error.code !== "55P03") throw error;
      for (const row of live.rows.filter(row => row.id === id)) {
        report.push({ id, revision: row.revision, state: "held", reason: "編集中のためロックが取れなかった" });
      }
    } finally {
      k.release();
      m.release();
    }
  }
  return report;
}
