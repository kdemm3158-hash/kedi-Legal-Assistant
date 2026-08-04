import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createWorkflowFromEnv } from "../../../../plugins/ai-legal-consultant/server/node/index.mjs";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const envFile = path.join(projectRoot, ".env.local");
const fileEnv = {};
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    fileEnv[match[1]] = value;
  }
}

const query = process.argv.slice(2).join(" ").trim();
if (!query) {
  console.error("Usage: node consult.mjs <question>");
  process.exitCode = 2;
} else {
  const result = await createWorkflowFromEnv({ ...fileEnv, ...process.env }).consult(query);
  console.log(JSON.stringify(result, null, 2));
}
