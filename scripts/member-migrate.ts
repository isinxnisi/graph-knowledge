import {parseArgs} from "node:util";
import { memberConfig } from "../lib/server/member/config";
import { memberPool } from "../lib/server/member/auth";
import { migrateMemberDatabase } from "../lib/server/member/migrate";

const {values}=parseArgs({options:{"home-popular-themes":{type:"boolean",default:false},"theme-sharing":{type:"boolean",default:false},"theme-x":{type:"boolean",default:false},"theme-product-publication":{type:"boolean",default:false},"theme-media":{type:"boolean",default:false},"theme-work-guides":{type:"boolean",default:false},"theme-automation":{type:"boolean",default:false},"theme-production":{type:"boolean",default:false},"theme-item-retries":{type:"boolean",default:false},"theme-item-amendments":{type:"boolean",default:false},"theme-quality-guide":{type:"boolean",default:false},"theme-editorial":{type:"boolean",default:false},"product-assets":{type:"boolean",default:false},"theme-updates":{type:"boolean",default:false},"featured-themes":{type:"boolean",default:false},"theme-registration":{type:"boolean",default:false},"mission-oauth":{type:"boolean",default:false},"knowledge-missions":{type:"boolean",default:false},"knowledge-organization":{type:"boolean",default:false},"knowledge-import":{type:"boolean",default:false},"translation-generation":{type:"boolean",default:false},"collection-reading":{type:"boolean",default:false},"knowledge-collection":{type:"boolean",default:false},"knowledge-appeals":{type:"boolean",default:false},"knowledge-repair":{type:"boolean",default:false},"knowledge-acceptance":{type:"boolean",default:false},"knowledge-review":{type:"boolean",default:false},"knowledge-submissions":{type:"boolean",default:false},"capsule-post-reports":{type:"boolean",default:false},"capsule-trash":{type:"boolean",default:false},"official-profiles":{type:"boolean",default:false},"google-profile-images":{type:"boolean",default:false},"capsule-publications":{type:"boolean",default:false},"capsule-share-recovery":{type:"boolean",default:false},"capsule-comments":{type:"boolean",default:false},"capsule-documents":{type:"boolean",default:false},"community-capsules":{type:"boolean",default:false},communities:{type:"boolean",default:false},"site-operations":{type:"boolean",default:false},"public-profiles":{type:"boolean",default:false},"confirm-origin":{type:"string"}}});
const config = memberConfig();
if (!config) throw new Error("Member storage must be explicitly configured before migration");
if((values["home-popular-themes"]||values["theme-sharing"]||values["theme-x"]||values["theme-product-publication"]||values["theme-media"]||values["theme-work-guides"]||values["theme-automation"]||values["theme-production"]||values["theme-item-retries"]||values["theme-item-amendments"]||values["theme-quality-guide"]||values["theme-editorial"]||values["product-assets"]||values["theme-updates"]||values["featured-themes"]||values["theme-registration"]||values["mission-oauth"]||values["knowledge-missions"]||values["knowledge-organization"]||values["knowledge-import"]||values["translation-generation"]||values["collection-reading"]||values["knowledge-collection"]||values["knowledge-appeals"]||values["knowledge-repair"]||values["knowledge-acceptance"]||values["knowledge-review"]||values["knowledge-submissions"]||values["capsule-post-reports"]||values["capsule-trash"]||values.communities||values["site-operations"]||(values["public-profiles"]||values["google-profile-images"]||values["official-profiles"])||values["capsule-documents"]||values["community-capsules"]||values["capsule-comments"]||values["capsule-share-recovery"]||values["capsule-publications"])&&values["confirm-origin"]!==config.origin)throw new Error("Migration requires an explicit matching --confirm-origin");
const pool = memberPool(config);
try {
  if(values["home-popular-themes"]) {
    const stages=Array(42).fill(false);
    stages[0]=true; stages[1]=true; stages[37]=true; stages[41]=true;
    await migrateMemberDatabase(pool,...stages);
  } else if(values["theme-sharing"]) {
    const stages=Array(41).fill(false);
    stages[40]=true;
    await migrateMemberDatabase(pool,...stages);
  } else if(values["theme-x"]) {
    const stages=Array(40).fill(false);
    stages[0]=true; stages[1]=true; stages[39]=true;
    await migrateMemberDatabase(pool,...stages);
  } else if(values["theme-product-publication"]) {
    const stages=Array(39).fill(false);
    stages[0]=true; stages[1]=true; stages[38]=true;
    await migrateMemberDatabase(pool,...stages);
  } else if(values["theme-media"]) {
    const stages=Array(38).fill(false);
    stages[0]=true; stages[1]=true; stages[37]=true; // communities, site operations and theme media only
    await migrateMemberDatabase(pool,...stages);
  } else if(values["theme-work-guides"]) {
    await migrateMemberDatabase(pool,...Array(37).fill(true));
  } else if(values["theme-automation"]) {
    await migrateMemberDatabase(pool,...Array(36).fill(true));
  } else if(values["theme-production"]) {
    await migrateMemberDatabase(pool,...Array(35).fill(true));
  } else if(values["theme-item-retries"]) {
    await migrateMemberDatabase(pool,...Array(34).fill(true));
  } else if(values["theme-item-amendments"]) {
    await migrateMemberDatabase(pool,...Array(33).fill(true));
  } else if(values["theme-quality-guide"]) {
    await migrateMemberDatabase(pool,...Array(32).fill(true));
  } else if(values["theme-editorial"]) {
    await migrateMemberDatabase(pool,...Array(31).fill(true));
  } else if(values["product-assets"]) {
    await migrateMemberDatabase(pool,...Array(30).fill(true));
  } else if(values["theme-updates"]) {
    await migrateMemberDatabase(pool, ...Array(29).fill(true));
  } else if(values["featured-themes"]) {
    await migrateMemberDatabase(pool,...Array(28).fill(true));
  } else if(values["theme-registration"]) {
    await migrateMemberDatabase(pool,...Array(27).fill(true));
  } else if(values["mission-oauth"]) {
    await migrateMemberDatabase(pool,...Array(26).fill(true));
  } else if(values["knowledge-missions"]) {
    await migrateMemberDatabase(pool,...Array(25).fill(true));
  } else if(values["knowledge-organization"]) {
    await migrateMemberDatabase(pool,...Array(24).fill(true));
  } else if(values["knowledge-import"]) {
    await migrateMemberDatabase(pool,...Array(23).fill(true));
  } else if(values["translation-generation"]) {
    await migrateMemberDatabase(pool,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true);
  } else if(values["collection-reading"]) {
    await migrateMemberDatabase(pool,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true);
  } else if(values["knowledge-collection"]) {
    await migrateMemberDatabase(pool,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true);
  } else if(values["knowledge-appeals"]) {
    await migrateMemberDatabase(pool,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true);
  } else if(values["knowledge-repair"]) {
    await migrateMemberDatabase(pool,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true);
  } else if(values["knowledge-acceptance"] || values["knowledge-review"] || values["knowledge-submissions"] || values["capsule-post-reports"]) {
    await migrateMemberDatabase(pool,true,true,true,true,true,true,true,true,true,true,true,true,values["knowledge-submissions"]||values["knowledge-review"]||values["knowledge-acceptance"],values["knowledge-review"]||values["knowledge-acceptance"],values["knowledge-acceptance"]);
  } else await migrateMemberDatabase(pool,values.communities||values["site-operations"]||(values["public-profiles"]||values["google-profile-images"]||values["official-profiles"]),values["site-operations"]||(values["public-profiles"]||values["google-profile-images"]||values["official-profiles"]),(values["public-profiles"]||values["google-profile-images"]||values["official-profiles"]),values["capsule-documents"]||values["community-capsules"],values["community-capsules"],values["capsule-comments"],values["capsule-share-recovery"]||values["capsule-publications"],values["capsule-publications"],values["google-profile-images"],values["official-profiles"],values["capsule-trash"]);
  console.log("Member migrations applied");
} catch {
  console.error("Member migration failed; check database availability and migration checksums");
  process.exitCode = 1;
} finally { await pool.end(); }
