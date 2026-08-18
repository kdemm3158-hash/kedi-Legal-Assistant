import {
  createLegalWorkflow,
  LocalTextKnowledgeBase,
  UnavailablePublicSearch,
} from "../index.mjs";
import {
  calculateRecallAtK,
  calculateRefusalAccuracy,
  calculateRouteAccuracy,
} from "./metrics.mjs";

function evidenceKey(item) {
  return `${item.title}#${item.locator ?? ""}`;
}

function offlineLlm() {
  return {
    optimizeSearchQuery: async (query) => query,
    classifyLaborScope: async () => { throw new Error("offline evaluation uses heuristic routing"); },
    optimizeKnowledgeQuery: async (query) => query,
    answerFromKnowledge: async (_query, evidence) => `根据证据 ${evidence.map((item) => `[${item.id}]`).join("、")} 回答。`,
    answerFromWeb: async (_query, evidence) => `根据网页证据 ${evidence.map((item) => `[${item.id}]`).join("、")} 回答。`,
  };
}

export async function runOfflineEvaluation(cases, options = {}) {
  const topK = options.topK ?? 6;
  const knowledgeBase = options.knowledgeBase ?? new LocalTextKnowledgeBase();
  const workflow = createLegalWorkflow({
    llm: options.llm ?? offlineLlm(),
    knowledgeBase,
    webSearch: options.webSearch ?? new UnavailablePublicSearch(),
  }, { topK, allowWebFallbackOnKbError: false });

  const evaluatedCases = [];
  for (const item of cases) {
    const result = await workflow.consult(item.question, {
      traceId: `eval-${item.id}`,
      allowWebFallbackOnKbError: false,
    });
    evaluatedCases.push({
      id: item.id,
      question: item.question,
      expectedRoute: item.expectedRoute,
      actualRoute: result.route,
      evaluateRoute: item.evaluateRoute !== false,
      goldEvidence: item.goldEvidence ?? [],
      retrievedEvidence: result.evidence.map(evidenceKey),
      expectedRefusal: item.shouldRefuse,
      actualRefusal: result.evidence.length === 0,
      degraded: result.degraded,
    });
  }

  const routeRecords = evaluatedCases
    .filter((item) => item.evaluateRoute)
    .map((item) => ({ expected: item.expectedRoute, actual: item.actualRoute }));
  const retrievalRecords = evaluatedCases
    .filter((item) => item.goldEvidence.length > 0)
    .map((item) => ({ gold: item.goldEvidence, retrieved: item.retrievedEvidence }));
  const refusalRecords = evaluatedCases
    .filter((item) => typeof item.expectedRefusal === "boolean")
    .map((item) => ({ expected: item.expectedRefusal, actual: item.actualRefusal }));

  return {
    generatedAt: new Date().toISOString(),
    mode: options.mode ?? "offline-local-corpus-with-heuristic-routing",
    datasetSize: evaluatedCases.length,
    route: calculateRouteAccuracy(routeRecords),
    retrieval: calculateRecallAtK(retrievalRecords, topK),
    refusal: calculateRefusalAccuracy(refusalRecords),
    cases: evaluatedCases,
  };
}
