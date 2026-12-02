import { listThemeClassificationsSchema, saveThemeTagSchema, themeClassificationSchema } from "./theme-classification";
import {themePublicationCheckSchema} from './theme-publication-check';
import {themeStoriesSchema} from "./theme-stories";
import {readThemeWorkGuideSchema,updateThemeWorkGuideSchema} from './theme-work-guide';
import {readThemeQualityGuideSchema,updateThemeQualityGuideSchema} from './theme-quality-guide';
import {themeEditorialInputSchema} from './theme-editorial';
import {z} from 'zod';
import {productPinSchema,productAuthoringCommandSchema,uploadEditorialImageSchema,previewThemeSourceImageSchema,importThemeSourceImageSchema} from "./product-authoring";
import {readThemeTranslationSchema,submitThemeTranslationSchema} from './knowledge-theme-translation';
import {missionMcpPackageSchema} from './knowledge-mission-mcp';
import {knowledgeThemeContentSchema,knowledgePinSchema,knowledgeTimelineSchema,knowledgeIdSchema} from './knowledge-foundation';

export const publishedThemeBaseSchema=z.strictObject({
 revision:z.number().int().positive().nullable(),
 releaseId:z.string().min(1).max(600).nullable(),
});
export const themeReconciliationSchema=publishedThemeBaseSchema.extend({
 supersede:z.array(z.enum(['title','description','initialView','textLanguages','recordPins','timeline','stories','reading','productPins','translations','classification'])).max(11).optional()
  .describe('Name each public field intentionally superseded after comparing both editions. Unlisted public changes must be retained.'),
});
export const themeEditionViewSchema=z.enum(['working','editorial','published']);
export const publishThemeSchema=z.strictObject({
 requestId:z.uuidv4(),target:knowledgePinSchema,
 base:publishedThemeBaseSchema,
 digest:z.string().regex(/^[a-f0-9]{64}$/),
 reason:z.string().trim().min(1).max(4000),
});

/** Editorial composition is independent of the evidence review of its records.
 * This contract is for an authenticated operator's ChatGPT connection, not a
 * public/member Theme-posting form. Unreviewed items never become Theme pins. */
export const themeRegistrationInputSchema=z.strictObject({
 requestId:z.uuidv4(),
 editorial:z.literal(true).optional().describe("Create an ordinary private draft eligible for explicit publish_theme. Omit for saved production commands."),
 classification:themeClassificationSchema.optional(),
 title:knowledgeThemeContentSchema.shape.title,
 description:knowledgeThemeContentSchema.shape.description,
 textLanguages:knowledgeThemeContentSchema.shape.textLanguages,
 initialView:knowledgeThemeContentSchema.shape.initialView,
 package:missionMcpPackageSchema.nullable().default(null),
 recordKeys:z.array(z.string().min(1).max(160)).max(20).default([]),
 recordPins:z.array(knowledgePinSchema).max(200).default([]),
 productPins:z.array(productPinSchema).max(24).optional().describe("Optional exact product revisions returned by save_product. Images and products may be added later."),
 stories:themeStoriesSchema.optional().describe("Explicit Stories & background composition: version 1, ordered items with stable key, exact member Record pins and optional ja/en title. Omit for legacy compatibility; items:[] explicitly publishes no stories. Independent of timeline membership and presentation.records."),
 presentation:themeEditorialInputSchema.optional(),
 timeline:knowledgeTimelineSchema.optional(),
}).superRefine((v,c)=>{
 const keys=v.package?.items.map(i=>i.key)??[];
 if(v.package?.items.some(i=>i.themes?.length))c.addIssue({code:'custom',path:['package','items'],message:'新規テーマの項目に別テーマへの追加を混ぜないでください。既存テーマには更新操作を使えます。'});
 if(new Set(v.recordPins.map(p=>p.id)).size!==v.recordPins.length)c.addIssue({code:'custom',path:['recordPins'],message:'同じ記録は一つの内容版を指定してください。'});
 if(new Set(keys).size!==keys.length)c.addIssue({code:'custom',path:['package','items'],message:'項目のkeyが重複しています。'});
 if(new Set(v.recordKeys).size!==v.recordKeys.length||v.recordKeys.some(k=>!keys.includes(k)))c.addIssue({code:'custom',path:['recordKeys'],message:'テーマへ含める項目のkeyを確認してください。'});
 if(!v.package&&!v.recordPins.length)c.addIssue({code:'custom',path:['recordPins'],message:'根拠付き項目か、公開済みの記録版を指定してください。'});
 if(v.package?.items.some(i=>i.operation==='correct-record'))c.addIssue({code:'custom',path:['package','items'],message:'新しいテーマの受付では、既存記録の訂正を混ぜず、追加する情報や根拠を指定してください。'});
});
export type ThemeRegistrationInput=z.infer<typeof themeRegistrationInputSchema>;
/** A theme edit is an editorial change to one observed revision. Imported facts
 * still pass the common evidence pipeline; omitted fields and members survive. */
export const themeUpdateInputSchema=z.strictObject({
 requestId:z.uuidv4(),
 target:knowledgePinSchema.describe('Existing theme id and exact revision returned by read_theme. Never guess the current revision.'),
 editorial:z.strictObject({base:publishedThemeBaseSchema,replaceDraftRevision:z.number().int().positive().optional()}).optional()
  .describe('Ordinary edit. Use the publication base returned by read_theme; replaceDraftRevision explicitly restarts from the published version while keeping earlier versions.'),
 reconcilePublished:themeReconciliationSchema.optional()
  .describe('Production only. After comparing the production draft, prior public base and current release, submit the reconciled changes against the exact current release.'),
 changes:z.strictObject({
  classification:themeClassificationSchema.optional(),
  title:knowledgeThemeContentSchema.shape.title.optional(),
  description:z.string().max(8000).optional(),
  textLanguages:knowledgeThemeContentSchema.shape.textLanguages,
  initialView:z.enum(['graph','timeline','split']).optional(),
  productPins:z.array(productPinSchema).max(24).optional().describe("Complete product selection for the new theme edition. Omit to retain; [] removes only from the new edition."),
  stories:themeStoriesSchema.optional().describe("Replace only the reading selection/order. {version:1,items:[]} deliberately clears stories; omission retains. Every records[] pin must be an exact public theme member, regardless of kind. A group renders its records in order. Optional title:{ja,en}; otherwise reuse presentation shortTitle. Never removeRecordIds just to hide a story."),
  presentation:themeEditorialInputSchema.optional().describe("Complete locale-specific editorial presentation. Omit to retain; [] removes from the new edition only."),
  timeline:knowledgeTimelineSchema.nullable().optional(),
 }).default({}),
 package:missionMcpPackageSchema.nullable().default(null),
 recordKeys:z.array(z.string().min(1).max(160)).max(20).default([]),
 recordPins:z.array(knowledgePinSchema).max(200).default([]).describe('Add existing public records, or explicitly replace a selected record revision. Other theme records are kept.'),
 removeRecordIds:z.array(knowledgeIdSchema).max(400).default([]).describe('Remove only these theme memberships. Does not delete common knowledge or change saved Capsules.'),
 recordOrder:z.array(knowledgeIdSchema).max(400).optional().describe('Optional complete final order. Use item:KEY for a newly submitted package item.'),
 reason:z.string().trim().min(1).max(4000),
}).superRefine((v,c)=>{
 const keys=v.package?.items.map(i=>i.key)??[];
 if(new Set(keys).size!==keys.length)c.addIssue({code:'custom',path:['package','items'],message:'項目のkeyが重複しています。'});
 if(new Set(v.recordKeys).size!==v.recordKeys.length||v.recordKeys.some(k=>!keys.includes(k)))c.addIssue({code:'custom',path:['recordKeys'],message:'テーマへ含める項目のkeyを確認してください。'});
 for(const [field,ids] of [['recordPins',v.recordPins.map(p=>p.id)],['removeRecordIds',v.removeRecordIds],['recordOrder',v.recordOrder??[]]] as const)
  if(new Set(ids).size!==ids.length)c.addIssue({code:'custom',path:[field],message:'同じ記録は一度だけ指定してください。'});
 if(v.removeRecordIds.some(id=>v.recordPins.some(p=>p.id===id)))c.addIssue({code:'custom',path:['removeRecordIds'],message:'追加・更新と掲載解除を同時に指定できません。'});
 if(v.editorial&&v.reconcilePublished)c.addIssue({code:'custom',path:['editorial'],message:'通常編集と制作原稿の照合は別の操作です。'});
 if(!v.reconcilePublished&&!v.package&&!v.recordPins.length&&!v.removeRecordIds.length&&!v.recordOrder&&!Object.keys(v.changes).length)c.addIssue({code:'custom',message:'変更する内容を指定してください。'});
 for(const [i,item] of (v.package?.items??[]).entries()){
  if(item.themes?.some(p=>p.id!==v.target.id||p.revision!==v.target.revision))c.addIssue({code:'custom',path:['package','items',i,'themes'],message:'この更新で追加するテーマは、対象テーマの取得版だけを指定してください。'});
  if(item.about?.kind==='theme'&&(item.about.id!==v.target.id||item.about.revision!==v.target.revision))c.addIssue({code:'custom',path:['package','items',i,'about'],message:'テーマの情報は、この更新の対象テーマに結び付けてください。'});
 }
});
export type ThemeUpdateInput=z.infer<typeof themeUpdateInputSchema>;
export const themeAuthoringRequestSchema=z.union([themeRegistrationInputSchema,themeUpdateInputSchema]);
export type ThemeAuthoringRequest=z.infer<typeof themeAuthoringRequestSchema>;
/** Replace one pending item, never the immutable registration envelope. */
export const amendThemeRegistrationSchema=z.strictObject({
 requestId:z.uuidv4().describe('A new amendment operation ID; retry identical content with this same ID.'),
 registrationRequestId:z.uuidv4().describe('The original theme registration requestId; this does not change.'),
 reason:z.string().trim().min(1).max(2000),
 items:z.array(z.strictObject({
  key:knowledgeIdSchema,
  expectedRevision:z.number().int().positive().max(20).describe('inputRevision returned by get_theme_registration, not a Record revision.'),
  item:missionMcpPackageSchema.shape.items.element,
  entities:missionMcpPackageSchema.shape.entities.removeDefault().optional(),
  sources:missionMcpPackageSchema.shape.sources.removeDefault().optional(),
  entityPins:missionMcpPackageSchema.shape.entityPins.removeDefault().optional(),
  sourcePins:missionMcpPackageSchema.shape.sourcePins.removeDefault().optional(),
 })).min(1).max(10),
}).superRefine((v,c)=>{
 if(new Set(v.items.map(i=>i.key)).size!==v.items.length)c.addIssue({code:'custom',path:['items'],message:'修正する項目keyが重複しています。'});
 for(const [i,vv] of v.items.entries())if(vv.item.key!==vv.key)c.addIssue({code:'custom',path:['items',i,'item','key'],message:'修正対象の項目keyは変更できません。'});
});
export type AmendThemeRegistration=z.infer<typeof amendThemeRegistrationSchema>;
export const themeRegistrationStatusSchema=z.strictObject({requestId:z.uuidv4(),itemKey:knowledgeIdSchema.optional(),inputRevision:z.number().int().positive().optional()}).superRefine((v,c)=>{if(v.inputRevision&&!v.itemKey)c.addIssue({code:'custom',path:['itemKey'],message:'入力履歴を読む項目keyを指定してください。'});});
/** Read-only status has no retry side effects; write operation IDs are separate from receipts. */
export const themeRetryStatusSchema=z.strictObject({registrationRequestId:z.uuidv4(),itemKey:knowledgeIdSchema.optional()});
export const controlThemeRetrySchema=z.strictObject({
 requestId:z.uuidv4(),registrationRequestId:z.uuidv4(),operation:z.enum(['retry','pause','resume']),reason:z.string().trim().min(1).max(2000),
 items:z.array(z.strictObject({key:knowledgeIdSchema,expectedRevision:z.number().int().positive().max(20)})).min(1).max(10),
}).superRefine((v,c)=>{if(new Set(v.items.map(i=>i.key)).size!==v.items.length)c.addIssue({code:'custom',path:['items'],message:'操作する項目keyが重複しています。'});});
export type ControlThemeRetry=z.infer<typeof controlThemeRetrySchema>;
export const themeRegistrationCommandSchema=z.discriminatedUnion('action',[
 ...productAuthoringCommandSchema.options,
 listThemeClassificationsSchema.extend({action:z.literal('list-theme-classifications')}),
 saveThemeTagSchema.extend({action:z.literal('save-theme-tag')}),
 themePublicationCheckSchema.extend({action:z.literal('check-theme-publication')}),
 publishThemeSchema.extend({action:z.literal('publish-theme')}),
 themeRetryStatusSchema.extend({action:z.literal('theme-retry-status')}),
 controlThemeRetrySchema.safeExtend({action:z.literal('control-theme-retry')}),
 uploadEditorialImageSchema.safeExtend({action:z.literal('upload-editorial-image')}),
 previewThemeSourceImageSchema.extend({action:z.literal('preview-theme-source-image')}),
 importThemeSourceImageSchema.extend({action:z.literal('import-theme-source-image')}),
 readThemeTranslationSchema.extend({action:z.literal('read-translation')}),
 submitThemeTranslationSchema.safeExtend({action:z.literal('submit-translation')}),
 z.strictObject({action:z.literal('translation-status'),requestId:z.uuidv4()}),
 z.strictObject({action:z.literal('cancel-translation'),requestId:z.uuidv4()}),
 themeRegistrationInputSchema.safeExtend({action:z.literal('submit-theme')}),
 themeUpdateInputSchema.safeExtend({action:z.literal('update-theme')}),
 themeRegistrationStatusSchema.safeExtend({action:z.literal('theme-status')}),
 amendThemeRegistrationSchema.safeExtend({action:z.literal('amend-theme-items')}),
 z.strictObject({action:z.literal('cancel-theme'),requestId:z.uuidv4()}),
 z.strictObject({action:z.literal('theme-guide')}),
 readThemeWorkGuideSchema.extend({action:z.literal('read-work-guide')}),
 updateThemeWorkGuideSchema.safeExtend({action:z.literal('update-work-guide')}),
 readThemeQualityGuideSchema.extend({action:z.literal('read-quality-guide')}),
 updateThemeQualityGuideSchema.safeExtend({action:z.literal('update-quality-guide')}),
 z.strictObject({action:z.literal('find-themes'),query:z.string().trim().max(200).default(''),cursor:z.number().int().min(0).max(1000000).default(0)}),
 z.strictObject({action:z.literal('read-theme'),theme:z.string().min(1).max(2000),revision:z.number().int().positive().optional(),view:themeEditionViewSchema.optional()}),
 z.strictObject({action:z.literal('find-knowledge'),kind:z.enum(['entity','record','source']),query:z.string().trim().max(200).default(''),cursor:z.number().int().min(0).max(1000000).default(0)}),
 z.strictObject({action:z.literal('read-knowledge'),kind:z.enum(['entity','record','source']),id:knowledgeIdSchema,revision:z.number().int().positive().optional()}),
]);
export type ThemeRegistrationCommand=z.infer<typeof themeRegistrationCommandSchema>;
