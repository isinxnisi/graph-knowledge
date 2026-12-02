import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { z } from "zod";
import {
  classificationSearchKey, type ClassificationTerm, type ThemeClassification,
  type ThemeClassificationChoices, type saveThemeTagSchema,
} from "../domain/theme-classification";
import { KnowledgeError } from "./knowledge-foundation";

export const themeClassificationMigration = "014-theme-classification.sql";
type Reader = Pick<PoolClient, "query">;
type TermRow = Omit<ClassificationTerm, "mergedInto"> & { merged_into: string | null };
type AssignmentRow = { theme_id: string; revision: number; genre_ids: string[]; tag_ids: string[] };

export async function themeClassificationCatalogue(db: Reader) {
  const { rows } = await db.query<TermRow>(`
    SELECT t.*, ARRAY(SELECT n.spelling FROM knowledge75.theme_classification_names n
      WHERE n.kind=t.kind AND n.term_id=t.id ORDER BY n.spelling) AS aliases
    FROM knowledge75.theme_classification_terms t ORDER BY t.id`);
  const terms = new Map<string, ClassificationTerm>(rows.map(({ merged_into, ...row }) =>
    [row.id, { ...row, mergedInto: merged_into }]));
  function canonical(id: string, kind: ClassificationTerm["kind"]) {
    const visited = new Set<string>();
    let term = terms.get(id);
    while (term?.mergedInto && term.kind === kind) {
      if (visited.has(term.id)) throw new KnowledgeError("分類の統合先が循環しています", 503);
      visited.add(term.id);
      term = terms.get(term.mergedInto);
    }
    return term?.kind === kind ? term : undefined;
  }
  function normalize(value: ThemeClassification, strict = true): ThemeClassification {
    const ids = (values: string[], kind: ClassificationTerm["kind"]) => [...new Set(values.flatMap(id => {
      const term = canonical(id, kind);
      if (!term && strict) throw new KnowledgeError("利用可能な分類を読み直してください: " + id, 400, "CLASSIFICATION_UNKNOWN");
      return term ? [term.id] : [];
    }))].sort();
    return { genreIds: ids(value.genreIds, "genre"), tagIds: ids(value.tagIds, "tag") };
  }
  function choices(used?: ThemeClassification, language: "ja" | "en" = "ja"): ThemeClassificationChoices {
    const byKind = (kind: ClassificationTerm["kind"], selection: string[] | undefined) =>
      [...terms.values()].filter(term => term.kind === kind && !term.mergedInto && (!selection || selection.includes(term.id)))
        .sort((a, b) => a.names[language].localeCompare(b.names[language], language) || a.id.localeCompare(b.id));
    return { genres: byKind("genre", used?.genreIds), tags: byKind("tag", used?.tagIds) };
  }
  return { terms, canonical, normalize, choices };
}

const assignment = (row: AssignmentRow): ThemeClassification => ({ genreIds: row.genre_ids, tagIds: row.tag_ids });
export const classificationRef = (id: string, revision: number) => id + "@" + revision;
export async function readThemeClassifications(db: Reader, ids: string[], revisions: number[]) {
  if (!ids.length) return new Map<string, ThemeClassification>();
  const { rows } = await db.query<AssignmentRow>(`
    SELECT a.* FROM unnest($1::text[], $2::integer[]) pin(id, revision)
    JOIN knowledge75.theme_classifications a ON a.theme_id=pin.id AND a.revision=pin.revision`, [ids, revisions]);
  return new Map(rows.map(row => [classificationRef(row.theme_id, row.revision), assignment(row)]));
}

export async function readThemeClassification(db: Reader, id: string, revision: number) {
  return (await readThemeClassifications(db, [id], [revision])).get(classificationRef(id, revision)) ?? null;
}

export async function writeThemeClassification(db: Reader, id: string, revision: number, value: ThemeClassification, source: "editorial" | "backfill") {
  await db.query(`INSERT INTO knowledge75.theme_classifications(theme_id, revision, genre_ids, tag_ids, source)
    VALUES($1,$2,$3,$4,$5)
    ON CONFLICT (theme_id, revision) ${source === "backfill" ? "DO NOTHING" : `DO UPDATE SET
      genre_ids=EXCLUDED.genre_ids, tag_ids=EXCLUDED.tag_ids, source=EXCLUDED.source, updated_at=clock_timestamp()`}`,
    [id, revision, value.genreIds, value.tagIds, source]);
}

export async function findThemeClassifications(db: Reader, query = "", offset = 0) {
  const catalogue = await themeClassificationCatalogue(db);
  const { genres, tags } = catalogue.choices();
  const key = classificationSearchKey(query);
  // Search old names as well, while returning the canonical term once.
  const matching = new Set([...catalogue.terms.values()].filter(term =>
    [term.id, term.names.ja, term.names.en, ...term.aliases].some(name => classificationSearchKey(name).includes(key)))
    .map(term => catalogue.canonical(term.id, term.kind)?.id));
  const tagMatches = tags.filter(tag => matching.has(tag.id));
  const end = offset + 50;
  return { genres, tags: tagMatches.slice(offset, end), nextOffset: end < tagMatches.length ? end : null };
}

export async function saveThemeTag(pool: Pool, input: z.infer<typeof saveThemeTagSchema>) {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SELECT pg_advisory_xact_lock(hashtextextended('theme-classification-catalogue',0))");
    const catalogue = await themeClassificationCatalogue(c);
    const spellings = [...new Set([input.names.ja, input.names.en, ...input.aliases ?? []])];
    const { rows } = await c.query<{ term_id: string }>(`
      SELECT term_id FROM knowledge75.theme_classification_names WHERE kind='tag'
      AND spelling_key IN (SELECT knowledge75.theme_classification_key(value) FROM unnest($1::text[]) value)`, [spellings]);
    const matches = [...new Set(rows.map(row => catalogue.canonical(row.term_id, "tag")!.id))];
    if (matches.length > 1) throw new KnowledgeError("複数の既存タグに一致しました。台帳を確認して既存IDを選んでください", 409, "CLASSIFICATION_CONFLICT");
    const id = matches[0] ?? "tag-" + randomUUID();
    if (!matches.length) await c.query(
      "INSERT INTO knowledge75.theme_classification_terms(id,kind,names,descriptions) VALUES($1,'tag',$2,$3)",
      [id, JSON.stringify(input.names), JSON.stringify(input.descriptions)]);
    // Reuse existing vocabulary without changing its names or adding speculative aliases.
    if (!matches.length) await c.query(`INSERT INTO knowledge75.theme_classification_names(kind,term_id,spelling)
      SELECT 'tag',$1,value FROM unnest($2::text[]) value
      ON CONFLICT(kind,spelling_key) DO NOTHING`, [id, spellings]);
    await c.query("COMMIT");
    return { term: matches.length ? catalogue.terms.get(id)! : { id, kind: "tag", ...input, examples: null, aliases: spellings, mergedInto: null }, reused: matches.length > 0 };
  } catch (error) {
    await c.query("ROLLBACK");
    throw error;
  } finally {
    c.release();
  }
}
