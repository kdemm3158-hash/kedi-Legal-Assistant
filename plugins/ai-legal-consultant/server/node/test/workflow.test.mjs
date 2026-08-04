import assert from "node:assert/strict";
import test from "node:test";
import { BaiduPublicSearch, createLegalWorkflow } from "../index.mjs";

function mockLlm(overrides = {}) {
  return {
    optimizeSearchQuery: async () => "优化后的通用问题",
    classifyLaborScope: async () => "labor",
    optimizeKnowledgeQuery: async () => "优化后的知识库问题",
    answerFromKnowledge: async () => "根据《中华人民共和国劳动合同法》第三十九条……",
    answerFromWeb: async () => "根据网页证据……",
    ...overrides,
  };
}

const kbEvidence = [{
  id: "KB-1",
  title: "中华人民共和国劳动合同法",
  locator: "第三十九条",
  content: "测试证据",
  url: null,
  source: "mock-kb",
}];
const webEvidence = [{
  id: "WEB-1",
  title: "测试网页",
  locator: null,
  content: "网页测试证据",
  url: "https://example.com/legal",
  source: "public-web",
}];

test("routes labor questions through the nested knowledge-base workflow", async () => {
  let webCalls = 0;
  const workflow = createLegalWorkflow({
    llm: mockLlm(),
    knowledgeBase: { search: async (query) => { assert.equal(query, "优化后的知识库问题"); return kbEvidence; } },
    webSearch: { search: async () => { webCalls += 1; return webEvidence; } },
  });
  const result = await workflow.consult("老板找理由把我开除了怎么办？", { traceId: "trace-labor" });
  assert.equal(result.route, "knowledge_base");
  assert.equal(result.outputs.output2, null);
  assert.equal(result.outputs.output1, result.answer);
  assert.equal(result.citations[0].locator, "第三十九条");
  assert.equal(result.degraded, false);
  assert.equal(webCalls, 0);
});

test("routes non-labor questions through public search", async () => {
  const workflow = createLegalWorkflow({
    llm: mockLlm({ classifyLaborScope: async () => "other" }),
    knowledgeBase: { search: async () => { throw new Error("KB should not run"); } },
    webSearch: { search: async () => webEvidence },
  });
  const result = await workflow.consult("开车撞到人进医院了怎么办？");
  assert.equal(result.route, "public_web");
  assert.equal(result.outputs.output1, null);
  assert.equal(result.citations[0].url, "https://example.com/legal");
});

test("uses an explicit heuristic and evidence-only answer when model steps fail", async () => {
  const failing = async () => { throw new Error("model offline"); };
  const workflow = createLegalWorkflow({
    llm: mockLlm({
      optimizeSearchQuery: failing,
      classifyLaborScope: failing,
      optimizeKnowledgeQuery: failing,
      answerFromKnowledge: failing,
    }),
    knowledgeBase: { search: async () => kbEvidence },
    webSearch: { search: async () => [] },
  });
  const result = await workflow.consult("公司拖欠工资怎么办？");
  assert.equal(result.intent, "labor");
  assert.equal(result.intent_source, "heuristic");
  assert.equal(result.degraded, true);
  assert.match(result.answer, /原始依据/);
  assert.ok(result.fallback_reasons.length >= 4);
});

test("falls back to public search only for a knowledge-base error", async () => {
  const workflow = createLegalWorkflow({
    llm: mockLlm(),
    knowledgeBase: { search: async () => { throw new Error("KB unavailable"); } },
    webSearch: { search: async () => webEvidence },
  });
  const result = await workflow.consult("公司违法辞退我怎么办？");
  assert.equal(result.route, "public_web");
  assert.equal(result.degraded, true);
  assert.match(result.fallback_reasons.join("\n"), /knowledge_base/);
});

test("preserves the source workflow when the knowledge base returns no result", async () => {
  let webCalls = 0;
  const workflow = createLegalWorkflow({
    llm: mockLlm(),
    knowledgeBase: { search: async () => [] },
    webSearch: { search: async () => { webCalls += 1; return webEvidence; } },
  });
  const result = await workflow.consult("劳动合同问题");
  assert.equal(result.route, "knowledge_base");
  assert.match(result.answer, /未检索到/);
  assert.equal(webCalls, 0);
});

test("calls the official Baidu AI Search request contract", async () => {
  let captured;
  const adapter = new BaiduPublicSearch({
    apiKey: "test-key",
    timeoutMs: 1_000,
    maxRetries: 0,
    fetchImpl: async (url, init) => {
      captured = { url, init, body: JSON.parse(init.body) };
      return new Response(JSON.stringify({
        result: "测试摘要",
        references: [{
          id: 1,
          title: "百度测试结果",
          content: "可核验的网页摘要",
          url: "https://example.com/baidu-result",
        }],
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    },
  });

  const evidence = await adapter.search("测试百度公网搜索", { topK: 3 });
  assert.equal(captured.url, "https://qianfan.baidubce.com/v2/ai_search/web_summary");
  assert.equal(captured.init.headers.Authorization, "Bearer test-key");
  assert.equal(captured.body.messages[0].content, "测试百度公网搜索");
  assert.deepEqual(captured.body.resource_type_filter, [{ type: "web", top_k: 3 }]);
  assert.equal(captured.body.search_source, undefined);
  assert.equal(captured.body.safe_search, undefined);
  assert.equal(evidence[0].url, "https://example.com/baidu-result");
});
