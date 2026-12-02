/** Dry-run by default. Uses the same explicitly configured deployment as the web. */
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { Pool } from "pg";
import { knowledgeDeployment } from "../lib/server/knowledge-deployment";
import { knowledgeReadConfiguration } from "../lib/server/knowledge-read-runtime";
import { classificationPlanSchema, backfillThemeClassifications, inventoryThemeClassifications } from "../lib/server/theme-classification-backfill";

async function main() {
  const { values } = parseArgs({ options: {
    "confirm-origin": { type: "string" }, "confirm-database": { type: "string" },
    "inventory": { type: "boolean" }, "plan": { type: "string" }, "apply": { type: "boolean" },
  } });
  const profile = knowledgeDeployment();
  if (!profile?.capabilities.includes("operator") || values["confirm-origin"] !== profile.origin ||
    values["confirm-database"] !== profile.database.database || Boolean(values.inventory) === Boolean(values.plan) ||
    (values.apply && !values.plan)) throw new Error("Confirm the deployment and select inventory or a plan.");
  const memberUrl = process.env.MEMBER_DATABASE_URL;
  if (!memberUrl || !values.inventory && process.env.MEMBER_ORIGIN !== profile.origin)
    throw new Error("The matching member database configuration is required.");
  const configuration = knowledgeReadConfiguration();
  const knowledge = new Pool({ connectionString: configuration.databaseUrl, max: 2, statement_timeout: 15000 });
  const member = new Pool({ connectionString: memberUrl, max: 1, statement_timeout: 15000 });
  try {
    if ((await knowledge.query("SELECT current_database() AS name")).rows[0].name !== profile.database.database)
      throw new Error("The connected database differs from the confirmed deployment.");
    if (values.inventory) {
      console.log(JSON.stringify(await inventoryThemeClassifications(knowledge), null, 2));
      return;
    }
    const plan = classificationPlanSchema.parse(JSON.parse(await readFile(values.plan!, "utf8")));
    if (plan.origin !== profile.origin) throw new Error("The plan was prepared for a different origin.");
    console.log(JSON.stringify(await backfillThemeClassifications(member, knowledge, plan, Boolean(values.apply)), null, 2));
  } finally {
    await member.end();
    await knowledge.end();
  }
}
main().catch(error => {
  console.error("Theme classification batch stopped.", error?.code ?? "", error?.message ?? "");
  process.exitCode = 1;
});
