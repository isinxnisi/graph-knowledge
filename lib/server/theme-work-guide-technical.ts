import {z} from 'zod';
import {abandonThemeProductionSchema,claimThemeProductionSchema,productionFollowUpInputSchema,dispatchThemeProductionSubmissionSchema,productionAssessmentSchema} from '../domain/theme-production';
import {captureThemePreviewSchema,generateThemeImageSchema,readThemeEvidenceSchema} from '../domain/theme-automation';

export function workGuideTechnical(phase:'production'|'review',focuses:Set<string>){
 const schema=(value:z.ZodType)=>z.toJSONSchema(value,{io:'input',unrepresentable:'any'});
 return {
  fullContract:'get_theme_authoring_guide',
  classification:{catalogue:'list_theme_classifications',read:'read_theme.classification',
   save:phase==='production'?'submit_theme.classification / update_theme.changes.classification':'update_theme.changes.classification via prepare and dispatch',
   check:phase==='production'?'Verify saved genre and tag IDs from the lead and body before handoff.':'Check saved genres and tags against the lead and body, and read back corrections before assessment.'},
  claim:schema(claimThemeProductionSchema),
  checkpoint:'update_theme_production',
  continuity:{followUps:schema(productionFollowUpInputSchema),list:'list_theme_production_follow_ups',park:schema(abandonThemeProductionSchema),parkedSearch:'list_theme_productions(parkedOnly:true)'},
  ...(phase==='production'?{handoff:'update_theme_production(operation: handoff)'}:{
   assessment:schema(productionAssessmentSchema),
   preview:schema(captureThemePreviewSchema),readEvidence:schema(readThemeEvidenceSchema),
   complete:'update_theme_production(operation: complete)',publicReadback:'check_theme_publication',
  }),
  ...([...focuses].some(focus=>['registration','translation','images','recovery'].includes(focus))?{
   prepare:'prepare_theme_production_submission',dispatch:schema(dispatchThemeProductionSubmissionSchema),
   receipts:['get_theme_production','get_theme_registration','read_theme','read_theme_translation'],
  }:{}),
  ...(focuses.has('images')?{generate:schema(generateThemeImageSchema),automationReceipt:'read_theme_automation'}:{}),
 };
}
