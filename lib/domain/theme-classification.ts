import { z } from "zod";

export const classificationId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/);
export const classificationIds = z.array(classificationId).max(30);
export const themeClassificationSchema = z.strictObject({
  genreIds: z.array(classificationId).max(8),
  tagIds: classificationIds,
}).describe("Complete selection of existing IDs. Omit classification to retain it. Send both arrays empty to explicitly clear.");
export type ThemeClassification = z.infer<typeof themeClassificationSchema>;

export const classificationLocale = z.enum(["ja", "en"]);
// Keep the Unicode check at runtime. JSON Schema pattern cannot carry the RegExp flags.
const shortName = z.string().trim().min(1).max(80)
  .refine(value => /[\p{L}\p{N}]/u.test(value), "Include at least one letter or number.");
const localText = (text: z.ZodString) => z.strictObject({ ja: text, en: text });
export const listThemeClassificationsSchema = z.strictObject({
  query: z.string().trim().max(80).optional(),
  offset: z.number().int().min(0).max(1000000).optional(),
});
export const saveThemeTagSchema = z.strictObject({
  names: localText(shortName),
  descriptions: localText(z.string().trim().min(1).max(220)),
  aliases: z.array(shortName).max(12).optional(),
});
export type ClassificationTerm = {
  id: string;
  kind: "genre" | "tag";
  names: { ja: string; en: string };
  descriptions: { ja: string; en: string };
  examples: { ja: string; en: string } | null;
  aliases: string[];
  mergedInto: string | null;
};
export type ThemeClassificationChoices = Record<"genres" | "tags", ClassificationTerm[]>;

export function matchesClassification(value: ThemeClassification | null | undefined, filters: Partial<ThemeClassification>) {
  return (["genreIds", "tagIds"] as const).every(key =>
    !filters[key]?.length || filters[key].some(id => value?.[key].includes(id)));
}

export function classificationSearchKey(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[\p{Z}\p{P}\s]/gu, "");
}
