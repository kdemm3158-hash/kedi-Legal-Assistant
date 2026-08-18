import { readFile } from "node:fs/promises";
import { DeepSeekLlmAdapter } from "../index.mjs";
import { runOfflineEvaluation } from "./runner.mjs";

const cases = JSON.parse(await readFile(new URL("./cases.json", import.meta.url), "utf8"));
const liveRouting = process.argv.includes("--live-routing");
let llm;

if (liveRouting) {
  const classifier = new DeepSeekLlmAdapter({
    apiKey: process.env.DEEPSEEK_API_KEY,
    baseUrl: process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com",
    model: process.env.DEEPSEEK_MODEL || "deepseek-v4-flash",
    thinking: process.env.DEEPSEEK_THINKING || "disabled",
    timeoutMs: 30_000,
    maxRetries: 1,
  });
  llm = {
    optimizeSearchQuery: async (query) => query,
    classifyLaborScope: (query) => classifier.classifyLaborScope(query),
    optimizeKnowledgeQuery: async (query) => query,
    answerFromKnowledge: async (_query, evidence) => `评测占位回答：${evidence.length} 条证据。`,
    answerFromWeb: async (_query, evidence) => `评测占位回答：${evidence.length} 条证据。`,
  };
}

const report = await runOfflineEvaluation(cases, {
  topK: 6,
  llm,
  mode: liveRouting
    ? "local-corpus-with-live-deepseek-routing"
    : "offline-local-corpus-with-heuristic-routing",
});
const failedCases = report.cases.filter((item) => (
  (item.evaluateRoute && item.actualRoute !== item.expectedRoute)
  || (item.goldEvidence.length > 0 && !item.goldEvidence.some((key) => item.retrievedEvidence.slice(0, 6).includes(key)))
  || (typeof item.expectedRefusal === "boolean" && item.expectedRefusal !== item.actualRefusal)
));

console.log(JSON.stringify({
  generatedAt: report.generatedAt,
  mode: report.mode,
  datasetSize: report.datasetSize,
  route: report.route,
  retrieval: report.retrieval,
  refusal: report.refusal,
  failedCases,
}, null, 2));
