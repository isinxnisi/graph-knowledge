import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {afterAll,expect,it,vi} from 'vitest';
import {createKnowledgeFoundationService} from '../lib/server/knowledge-foundation';
import {ensureKnowledgePublicationSchema} from '../lib/server/knowledge-publication';
import {migrateKnowledgeIdentities} from '../lib/server/knowledge-identity-migrate';
import {migrateKnowledgeTranslations} from '../lib/server/knowledge-translation-migrate';
import {migrateMemberDatabase} from '../lib/server/member/migrate';
import {productManagement} from '../lib/server/product-management';
import {productEvents,publicProductEvents,publicThemeProductTargets} from '../lib/server/member/product-publications';
import {editorialCatalogue} from '../lib/server/member/product-editorial';
import {approveThemeFixture} from './helpers/approved-theme-fixture';

vi.mock('server-only',()=>({}));

const member=new Pool({connectionString:process.env.MEMBER_DATABASE_URL});
const knowledge=new Pool({connectionString:process.env.KNOWLEDGE_CAPSULE_TEST_DATABASE_URL});
afterAll(async()=>{vi.unstubAllEnvs();await Promise.all([member.end(),knowledge.end()]);});

it('publishes the chosen product and link without updating the approved theme or its other products',async()=>{
 expect(process.env.MEMBER_TEST_CONTAINER).toMatch(/^gk-member-test-/);
 expect((await member.query('SELECT current_database() name')).rows[0].name).toBe('graph_member_test');
 expect((await knowledge.query('SELECT current_database() name')).rows[0].name).toBe('plunode_knowledge75_test_capsule_share');
 const previous=Array(30).fill(true);
 await migrateMemberDatabase(member,...previous);
 const stages=Array(39).fill(false);
 stages[0]=true;stages[1]=true;stages[38]=true;
 await migrateMemberDatabase(member,...stages);
 await migrateMemberDatabase(member,...stages);
 const owner=randomUUID(),origin='https://graph-beta.isinxnisi.com',operator={kind:'operator' as const,id:'fixture'};
 vi.stubEnv('COMMUNITY_ENABLED','1');vi.stubEnv('SITE_OPERATIONS_ENABLED','1');vi.stubEnv('SITE_OPERATOR_USER_IDS',owner);
 await member.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt",active,locale) VALUES($1,$2,$3,true,now(),now(),true,$4)',[owner,'Fixture operator',owner+'@example.org','ja']);
 const foundation=createKnowledgeFoundationService(knowledge);
 const themeId='product-fixture-theme';
 await foundation.execute(operator,{action:'create-bundle',requestId:randomUUID(),reason:'Product fixture',
  entities:[{id:'product-fixture-node',content:{name:'製品の対象',kind:'organization'}}],
  sources:[{id:'product-fixture-source',content:{title:'Fixture source',url:'https://example.org/product'}}],
  records:[{id:'product-fixture-record',content:{kind:'note',subjectId:'product-fixture-node',assertion:'Related product documentation.',evidence:[{id:'fixture-evidence',source:{id:'product-fixture-source',revision:1},locator:'Title',excerpt:'Related product documentation.'}]}}]});
 await migrateKnowledgeTranslations(knowledge);await migrateKnowledgeIdentities(knowledge);await ensureKnowledgePublicationSchema(knowledge);
 await foundation.execute(operator,{action:'create-theme',requestId:randomUUID(),id:themeId,title:'製品のテーマ',initialView:'graph',recordPins:[{id:'product-fixture-record',revision:1}],entityPins:[{id:'product-fixture-node',revision:1}],reason:'Product fixture theme'});
 await knowledge.query("INSERT INTO knowledge75.published_revisions(kind,id,revision) SELECT kind,id,current_revision FROM knowledge75.objects ON CONFLICT DO NOTHING");
 await approveThemeFixture(knowledge,themeId);
 const readHead=async()=>(await knowledge.query('SELECT * FROM knowledge75.theme_publications WHERE theme_id=$1',[themeId])).rows[0];
 const original=await readHead(),themeRevision=Number(original.published_revision);
 const checkedAt=new Date().toISOString();
 const jp='https://www.amazon.co.jp/dp/B000JP0001?tag=test-22';
 const us='https://www.amazon.com/dp/B000ABC123?tag=test-20';
 const uk='https://www.amazon.co.uk/dp/B000UK0001?tag=test-21';
 const au='https://www.amazon.com.au/dp/B000AU0001?tag=test-22';
 const first={id:'amazon:JP:B000JP0001',revision:1};
 const second={id:'amazon:US:B000ABC123',revision:1};
 const targets=[{kind:'entity' as const,id:'product-fixture-node'}];
 const stage={action:'apply' as const,themeId,themeRevision,checkedAt,market:'JP' as const,link:jp,
  info:{title:'Fixture Book',displayName:{ja:'資料',en:'Fixture Book'},language:'ja',author:'',edition:'',isbn:'',category:'book' as const,reason:{ja:'資料',en:'Related book'},targets}};
 const input={...stage,requestId:randomUUID()};
 await expect(productManagement(member,knowledge,origin,owner,input)).resolves.toEqual({state:'staged',product:first});
 await expect(productManagement(member,knowledge,origin,owner,input)).resolves.toEqual({state:'staged',product:first});
 await expect(productManagement(member,knowledge,origin,owner,{...stage,requestId:randomUUID(),market:'US',link:us}))
  .resolves.toEqual({state:'staged',product:second});
 const firstWithUK={...first,revision:2},firstWithAU={...first,revision:3};
 const regional={action:'apply' as const,themeId,themeRevision,checkedAt};
 await expect(productManagement(member,knowledge,origin,owner,{...regional,requestId:randomUUID(),product:first,market:'UK',link:uk}))
  .resolves.toEqual({state:'staged',product:firstWithUK});
 await expect(productManagement(member,knowledge,origin,owner,{...regional,requestId:randomUUID(),product:firstWithUK,market:'AU',link:au}))
  .resolves.toEqual({state:'staged',product:firstWithAU});
 const publication={action:'publish' as const,requestId:randomUUID(),themeId,product:firstWithAU,expectedPublishedRevision:null};
 await expect(productManagement(member,knowledge,origin,owner,{action:'detail',themeId,product:firstWithAU})).resolves.toMatchObject({pending:true,publishable:true,publishedOffers:[]});
 expect(await productEvents(member,[themeId],'publish')).toEqual([]);
 await expect(productManagement(member,knowledge,origin,owner,publication)).resolves.toEqual({state:'published',product:firstWithAU});
 await expect(productManagement(member,knowledge,origin,owner,publication)).resolves.toEqual({state:'published',product:firstWithAU});
 const head=await publicThemeProductTargets(knowledge,themeId,themeRevision);
 const publicEvents=publicProductEvents(await productEvents(member,[themeId],'publish'),themeId,head?.targets??[]);
 expect(publicEvents.map(item=>item.id)).toEqual([first.id]);
 const catalogue=await editorialCatalogue(member,publicEvents,{id:themeId,revision:themeRevision},{offers:[],products:[],recommendations:[]});
 expect(catalogue.offers).toMatchObject([
  {productId:first.id,marketplace:'JP',affiliateUrl:jp},
  {productId:first.id,marketplace:'UK',affiliateUrl:uk},
  {productId:first.id,marketplace:'AU',affiliateUrl:au},
 ]);
 await expect(productManagement(member,knowledge,origin,owner,{action:'detail',themeId,product:second})).resolves.toMatchObject({pending:true,publishable:true,publishedOffers:[]});
 expect(await readHead()).toEqual(original);
 expect((await knowledge.query("SELECT revision,content FROM knowledge75.revisions WHERE kind='theme' AND id=$1",[themeId])).rows).toMatchObject([{revision:themeRevision,content:{title:'製品のテーマ'}}]);
},30000);
