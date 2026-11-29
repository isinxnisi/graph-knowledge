import { Pool } from "pg";
import { knowledgeReadConfiguration } from "../../../../lib/server/knowledge-read-runtime";

let pool: Pool | undefined;

/** Read the first edition that cleared both the editorial and public visibility boundaries. */
export async function themeFirstPublicationDates(ids: string[]) {
  if (!ids.length) return new Map<string,string>();
  pool ??= new Pool({
    connectionString: knowledgeReadConfiguration().databaseUrl, max: 1,
    connectionTimeoutMillis: 5_000, statement_timeout: 8_000,
    options: "-c default_transaction_read_only=on",
  });
  const {rows} = await pool.query<{theme_id: string; first_published_at: Date}>(
    `SELECT rel.theme_id,
       min(greatest(p.published_at, least(rel.approved_at, approvals.approved_at))) AS first_published_at
     FROM knowledge75.theme_releases rel
     JOIN knowledge75.theme_publications head ON head.theme_id=rel.theme_id AND head.published_revision IS NOT NULL
     JOIN knowledge75.objects o ON o.kind='theme' AND o.id=rel.theme_id AND o.visibility='public'
     JOIN knowledge75.published_revisions p ON p.kind='theme' AND p.id=rel.theme_id AND p.revision=rel.revision
     LEFT JOIN LATERAL (
       SELECT min(CASE WHEN a.release_id LIKE 'legacy:%' THEN p.published_at ELSE a.approved_at END) AS approved_at
       FROM knowledge75.theme_release_approvals a WHERE a.theme_id=rel.theme_id AND a.revision=rel.revision
     ) approvals ON true
     WHERE rel.theme_id=ANY($1::text[])
     GROUP BY rel.theme_id`, [ids]);
  return new Map(rows.map(row => [row.theme_id, row.first_published_at.toISOString()]));
}
