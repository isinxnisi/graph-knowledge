import {z} from 'zod';
import {productSchema} from './product-contract';
import {productPinSchema} from './product-pins';
import {imageProvenanceSchema} from './product-authoring';

import {productMarketCodes} from './product-marketplaces';

export {productMarkets} from './product-marketplaces';
export const managedMarket=z.enum(productMarketCodes);
export type ManagedMarket=z.infer<typeof managedMarket>;
const title=z.string().trim().min(1).max(240);
const revision=z.number().int().positive();
const themeId=z.string().min(1).max(200);
const managedImage=z.strictObject({base64:z.string().min(8).max(11200000),provenance:imageProvenanceSchema});
export const productAsin=z.string().regex(/^[A-Z0-9]{10}$/);
export const managedProductInfo=z.strictObject({
 title,displayName:z.strictObject({ja:title,en:title}),language:z.string().trim().min(2).max(20),
 author:z.string().trim().max(500),edition:z.string().trim().max(500),
 category:productSchema.shape.category.unwrap(),isbn:z.string().max(32),
 reason:z.strictObject({ja:z.string().trim().min(1).max(300),en:z.string().trim().min(1).max(300)}),
 targets:z.array(z.strictObject({kind:z.enum(['entity','record']),id:z.string().min(1).max(200)})).max(3),
});

const productRegistrationFields=z.strictObject({
 themeId,themeRevision:revision,product:productPinSchema.optional(),market:managedMarket,
 link:z.url().max(2048),asin:productAsin.optional(),
 image:managedImage.optional(),
});
export const productRegistrationInput=productRegistrationFields.extend({
 productNote:z.string().trim().min(1).max(2000).optional(),
});
export const productPromptInput=productRegistrationInput.extend({
 product:productPinSchema.partial({revision:true}).optional(),
 image:managedImage.pick({provenance:true}).optional(),
 link:productRegistrationInput.shape.link.refine(value=>new URL(value).protocol==='https:'),
});
export type ProductPromptInput=z.infer<typeof productPromptInput>;
export const productRegistrationRequest=productRegistrationFields.extend({
 action:z.literal('apply'),requestId:z.uuidv4(),checkedAt:z.iso.datetime(),
 info:managedProductInfo.optional(),
 imageId:z.string().regex(/^[a-f0-9]{64}$/).optional(),
});

export const productManagementCommand=z.discriminatedUnion('action',[
 z.strictObject({action:z.literal('list')}),
 z.strictObject({action:z.literal('context'),themeId}),
 z.strictObject({action:z.literal('resolve'),market:managedMarket,link:z.url().max(2048),asin:productAsin.optional()}),
 productRegistrationRequest,
 z.strictObject({action:z.literal('status'),requestId:z.uuidv4()}),
]);
export type ProductManagementCommand=z.infer<typeof productManagementCommand>;

export const productDetailCommand=z.strictObject({action:z.literal('detail'),themeId,
 product:z.strictObject({id:productPinSchema.shape.id,revision:revision.nullable()})});
export const productManualEdit=z.strictObject({action:z.literal('edit'),requestId:z.uuidv4(),checkedAt:z.iso.datetime(),themeId,themeRevision:revision,
 product:productPinSchema,
 change:z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('link'),market:managedMarket,link:z.url().max(2048),asin:productAsin.optional()}),
  z.strictObject({kind:z.literal('image'),image:managedImage}),
 ]),
});
export const productPublishCommand=z.strictObject({action:z.literal('publish'),requestId:z.uuidv4(),themeId,
 product:productPinSchema,expectedPublishedRevision:revision.nullable()});
export const productRemoveCommand=z.strictObject({action:z.literal('remove'),requestId:z.uuidv4(),themeId,
 product:productPinSchema,expectedVersion:z.string().regex(/^[a-f0-9]{64}$/)});
export const productManagementBridgeCommand=z.discriminatedUnion('action',[
 ...productManagementCommand.options,productDetailCommand,productManualEdit,productPublishCommand,productRemoveCommand,
]);
export type ProductManagementBridgeCommand=z.infer<typeof productManagementBridgeCommand>;
