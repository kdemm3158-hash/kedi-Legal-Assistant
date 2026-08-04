import workflowDefinition from "../../config/workflow.json" with { type: "json" };
import bundledLawCorpus from "../../config/law-corpus.json" with { type: "json" };

const DISCLAIMER = "仅供法律信息参考，不构成正式法律意见。";
const SNAPSHOT_WARNING = "本地法条来自项目内归档文本，使用前应核对最新有效版本和适用地区。";
const URGENT_WARNING = "涉及诉讼时效、刑事风险、重大金额或紧急保全时，请尽快寻求执业律师复核。";
const LABOR_TERMS = [
  "劳动", "用人单位", "雇主", "老板", "工资", "薪资", "加班", "工时", "上班",
  "下班", "休假", "年假", "产假", "辞退", "解雇", "开除", "离职", "劳动合同",
  "社保", "社会保险", "工伤", "仲裁", "经济补偿", "赔偿金", "试用期", "劳务派遣",
];
const EXPANSIONS = new Map([
  ["加班", ["延长工作时间", "休息日", "法定休假日", "工资报酬"]],
  ["工时", ["工作时间", "休息时间"]],
  ["辞退", ["解除劳动合同", "经济补偿", "赔偿"]],
  ["开除", ["解除劳动合同", "经济补偿", "赔偿"]],
  ["解雇", ["解除劳动合同", "经济补偿", "赔偿"]],
  ["工资", ["劳动报酬", "最低工资"]],
  ["欠薪", ["工资", "劳动报酬", "支付"]],
  ["社保", ["社会保险"]],
  ["合同", ["劳动合同", "订立", "解除", "终止"]],
]);

export class WorkflowConfigurationError extends Error {
  constructor(message) {
    super(message);
    this.name = "WorkflowConfigurationError";
  }
}

export class WorkflowInputError extends Error {
  constructor(message) {
    super(message);
    this.name = "WorkflowInputError";
  }
}

function cleanQuestion(value) {
  if (typeof value !== "string") throw new WorkflowInputError("query 必须是字符串。");
  const query = value.replace(/\s+/g, " ").trim();
  if (!query) throw new WorkflowInputError("query 不能为空。");
  if (query.length > 2_000) throw new WorkflowInputError("query 不能超过 2000 个字符。");
  return query;
}

function envBoolean(value, fallback) {
  if (value == null || value === "") return fallback;
  return /^(1|true|yes|on)$/i.test(String(value).trim());
}

function envInteger(value, fallback, minimum, maximum) {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(parsed) ? Math.min(maximum, Math.max(minimum, parsed)) : fallback;
}

function fillPrompt(template, query, evidence = []) {
  const compactEvidence = evidence.map(({ id, title, locator, content, url }) => ({
    id,
    title,
    locator: locator ?? null,
    content: String(content).slice(0, 2_000),
    url: url ?? null,
  }));
  return template
    .replaceAll("{query}", query)
    .replaceAll("{search_result}", JSON.stringify(compactEvidence));
}

function retryDelay(attempt) {
  return new Promise((resolve) => setTimeout(resolve, Math.min(2_000, 250 * 2 ** attempt)));
}

async function requestJson(url, init, { timeoutMs, maxRetries, fetchImpl = fetch }) {
  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await response.text();
      if (!response.ok) {
        const error = new Error(`远程服务返回 HTTP ${response.status}。`);
        error.status = response.status;
        error.responseText = text.slice(0, 500);
        throw error;
      }
      return text ? JSON.parse(text) : {};
    } catch (error) {
      lastError = error;
      const retryable = error?.status === 429 || error?.status >= 500 || error?.name === "TimeoutError" || error?.name === "AbortError" || error instanceof TypeError;
      if (!retryable || attempt === maxRetries) break;
      await retryDelay(attempt);
    }
  }
  throw lastError ?? new Error("远程服务请求失败。");
}

export class DeepSeekLlmAdapter {
  constructor({ apiKey, baseUrl = "https://api.deepseek.com", model = "deepseek-v4-flash", thinking = "disabled", timeoutMs = 20_000, maxRetries = 2, fetchImpl = fetch, prompts = workflowDefinition.prompts }) {
    this.apiKey = apiKey?.trim() ?? "";
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.model = model;
    this.thinking = thinking === "enabled" ? "enabled" : "disabled";
    this.timeoutMs = timeoutMs;
    this.maxRetries = maxRetries;
    this.fetchImpl = fetchImpl;
    this.prompts = prompts;
  }

  async complete(system, user, maxTokens) {
    if (!this.apiKey) throw new WorkflowConfigurationError("缺少 DEEPSEEK_API_KEY。");
    const body = await requestJson(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        thinking: { type: this.thinking },
        stream: false,
        temperature: 0.1,
        max_tokens: maxTokens,
      }),
    }, {
      timeoutMs: this.timeoutMs,
      maxRetries: this.maxRetries,
      fetchImpl: this.fetchImpl,
    });
    const content = body?.choices?.[0]?.message?.content?.trim();
    if (!content) throw new Error("DeepSeek 没有返回有效文本。");
    return content;
  }

  optimizeSearchQuery(query) {
    return this.complete(fillPrompt(this.prompts.outer_query_optimization, query), `原始问题：${query}`, 500);
  }

  async classifyLaborScope(query) {
    const value = await this.complete(fillPrompt(this.prompts.intent_classification, query), `用户问题：${query}`, 20);
    const normalized = value.replace(/[\s。.!！"'“”]/g, "");
    if (normalized === "是") return "labor";
    if (normalized === "否") return "other";
    throw new Error(`意图识别返回了无效值：${value.slice(0, 40)}`);
  }

  optimizeKnowledgeQuery(query) {
    return this.complete(fillPrompt(this.prompts.inner_query_optimization, query), `原始问题：${query}`, 500);
  }

  answerFromKnowledge(query, evidence) {
    return this.complete(fillPrompt(this.prompts.knowledge_answer, query, evidence), "请严格依据给定知识库证据回答，并保留证据编号。", 2_400);
  }

  answerFromWeb(query, evidence) {
    return this.complete(fillPrompt(this.prompts.web_answer, query, evidence), "请严格依据给定网页证据回答，并保留可访问链接。", 2_400);
  }
}

function queryTerms(query) {
  const terms = new Set();
  for (const term of LABOR_TERMS) if (query.includes(term)) terms.add(term);
  for (const [trigger, additions] of EXPANSIONS) {
    if (query.includes(trigger)) additions.forEach((item) => terms.add(item));
  }
  const chunks = query.match(/[\p{Script=Han}]{2,12}/gu) ?? [];
  for (const chunk of chunks) {
    if (chunk.length <= 6) terms.add(chunk);
    for (let index = 0; index < chunk.length - 1; index += 1) terms.add(chunk.slice(index, index + 2));
  }
  return [...terms].filter((term) => !["如何", "什么", "怎么", "是否", "可以", "应该", "相关", "问题"].includes(term));
}

export class LocalTextKnowledgeBase {
  constructor(corpus = bundledLawCorpus) {
    this.corpus = corpus;
    this.warning = SNAPSHOT_WARNING;
  }

  async search(query, { topK = 6 } = {}) {
    const terms = queryTerms(query);
    return this.corpus
      .map((article) => {
        const haystack = `${article.title} ${article.locator} ${article.content}`;
        const score = terms.reduce((total, term) => total + (haystack.includes(term) ? Math.max(1, term.length - 1) : 0), 0);
        return { ...article, score };
      })
      .filter((article) => article.score > 0)
      .sort((left, right) => right.score - left.score)
      .slice(0, topK)
      .map((article, index) => ({ ...article, id: `KB-${index + 1}` }));
  }
}

function responseItems(body) {
  if (Array.isArray(body)) return body;
  for (const key of ["results", "data", "items", "outputList", "references"]) {
    if (Array.isArray(body?.[key])) return body[key];
    if (Array.isArray(body?.data?.[key])) return body.data[key];
  }
  // 兼容百度 AI 搜索（web_summary / chat.completions）的 choices 结构：
  // { result, choices: [{ message: { content } }], references: [...] }
  const choiceContent = body?.choices?.[0]?.message?.content
    ?? body?.choices?.[0]?.text
    ?? body?.result;
  if (typeof choiceContent === "string" && choiceContent.trim()) {
    return [{
      title: "百度 AI 搜索",
      content: choiceContent,
      url: body?.references?.[0]?.url ?? null,
      ...(body?.references?.[0] ?? {}),
    }];
  }
  return [];
}

function normalizeEvidence(body, source, requireUrl) {
  const items = responseItems(body);
  if (items.length === 0 && Array.isArray(body?.references)) {
    // 百度 AI 搜索：references 单独携带，与其并列的 choices/result 为回答正文
    return body.references.flatMap((item, index) => {
      const content = item?.content ?? item?.snippet ?? item?.text ?? "";
      const url = item?.url ?? item?.link ?? item?.source_url ?? null;
      if (typeof content !== "string" || !content.trim()) return [];
      if (requireUrl && !/^https?:\/\//i.test(String(url ?? ""))) return [];
      return [{
        id: `${source === "public-web" ? "WEB" : "KB"}-${index + 1}`,
        title: String(item?.title ?? item?.name ?? item?.anchor ?? `${source} result ${index + 1}`),
        locator: item?.locator ?? item?.article ?? item?.article_number ?? null,
        content: content.replace(/\s+/g, " ").trim(),
        url: url ? String(url) : null,
        source,
        score: Number.isFinite(Number(item?.score)) ? Number(item.score) : null,
      }];
    }).slice(0, topKOf(body));
  }
  return items.flatMap((item, index) => {
    const content = item?.content ?? item?.text ?? item?.output ?? item?.snippet ?? item?.description;
    const url = item?.url ?? item?.link ?? item?.source_url ?? null;
    if (typeof content !== "string" || !content.trim()) return [];
    if (requireUrl && !/^https?:\/\//i.test(String(url ?? ""))) return [];
    return [{
      id: `${source === "public-web" ? "WEB" : "KB"}-${index + 1}`,
      title: String(item?.title ?? item?.name ?? item?.law_name ?? item?.anchor ?? `${source} result ${index + 1}`),
      locator: item?.locator ?? item?.article ?? item?.article_number ?? null,
      content: content.replace(/\s+/g, " ").trim(),
      url: url ? String(url) : null,
      source,
      score: Number.isFinite(Number(item?.score)) ? Number(item.score) : null,
    }];
  });
}

function topKOf(body) {
  return Number.isFinite(Number(body?.resource_type_filter?.[0]?.top_k))
    ? Number(body.resource_type_filter[0].top_k)
    : 6;
}

class HttpEvidenceAdapter {
  constructor({ url, apiKey = "", timeoutMs = 20_000, maxRetries = 2, fetchImpl = fetch, source, requireUrl }) {
    this.url = url;
    this.apiKey = apiKey;
    this.timeoutMs = timeoutMs;
    this.maxRetries = maxRetries;
    this.fetchImpl = fetchImpl;
    this.source = source;
    this.requireUrl = requireUrl;
  }

  async search(query, { topK = 6 } = {}) {
    if (!this.url) return [];
    const headers = { "Content-Type": "application/json" };
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
      headers["X-API-Key"] = this.apiKey;
    }
    const body = await requestJson(this.url, {
      method: "POST",
      headers,
      body: JSON.stringify({ query, top_k: topK, max_results: topK }),
    }, {
      timeoutMs: this.timeoutMs,
      maxRetries: this.maxRetries,
      fetchImpl: this.fetchImpl,
    });
    return normalizeEvidence(body, this.source, this.requireUrl).slice(0, topK);
  }
}

export class HttpKnowledgeBase extends HttpEvidenceAdapter {
  constructor(options) {
    super({ ...options, source: "remote-knowledge-base", requireUrl: false });
  }
}

export class HttpPublicSearch extends HttpEvidenceAdapter {
  constructor(options) {
    super({ ...options, source: "public-web", requireUrl: true });
  }
}

export class BaiduPublicSearch extends HttpEvidenceAdapter {
  constructor(options = {}) {
    super({
      ...options,
      url: options.url || "https://qianfan.baidubce.com/v2/ai_search/web_summary",
      source: "public-web",
      requireUrl: true,
    });
  }

  async search(query, { topK = 6 } = {}) {
    if (!this.apiKey) {
      throw new WorkflowConfigurationError("百度公网搜索缺少 PUBLIC_SEARCH_API_KEY。");
    }
    let body;
    try {
      body = await requestJson(this.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
          "X-Appbuilder-Authorization": `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          messages: [{ role: "user", content: query.slice(0, 36) }],
          stream: false,
          resource_type_filter: [{ type: "web", top_k: topK }],
        }),
      }, {
        timeoutMs: this.timeoutMs,
        maxRetries: this.maxRetries,
        fetchImpl: this.fetchImpl,
      });
    } catch (error) {
      const detail = error?.responseText ? `（${error.responseText}）` : "";
      throw new WorkflowConfigurationError(`百度公网搜索请求失败：${error?.message ?? error}${detail}`);
    }
    return normalizeEvidence(body, this.source, this.requireUrl).slice(0, topK);
  }
}

export class UnavailablePublicSearch {
  async search() {
    return [];
  }
}

function heuristicIntent(query) {
  return LABOR_TERMS.some((term) => query.includes(term)) ? "labor" : "other";
}

function evidenceOnlyAnswer(evidence) {
  const rows = evidence.map((item) => {
    const location = item.locator ? ` ${item.locator}` : "";
    const link = item.url ? `（${item.url}）` : "";
    return `- [${item.id}] ${item.title}${location}${link}：${item.content.slice(0, 500)}`;
  });
  return `回答生成服务暂时不可用。以下仅列出已检索到的原始依据，未据此生成法律结论：\n\n${rows.join("\n")}`;
}

function noEvidenceAnswer(route) {
  return route === "knowledge_base"
    ? "当前劳动法知识库未检索到足以支持回答的内容。请补充劳动关系、合同、时间和争议行为等事实，或由专业人士核对。"
    : "当前未检索到可核验的公网来源，无法可靠回答该问题。请配置公网搜索接口或补充更具体的信息。";
}

function citationFromEvidence(item) {
  return {
    id: item.id,
    title: item.title,
    locator: item.locator ?? null,
    url: item.url ?? null,
    source: item.source,
  };
}

export function createLegalWorkflow(dependencies, defaults = {}) {
  const { llm, knowledgeBase, webSearch } = dependencies;
  if (!llm || !knowledgeBase || !webSearch) throw new WorkflowConfigurationError("工作流需要 llm、knowledgeBase 和 webSearch 三个适配器。");
  const topK = defaults.topK ?? 6;
  const defaultWebFallback = defaults.allowWebFallbackOnKbError ?? true;

  return {
    async consult(input, options = {}) {
      const originalQuery = cleanQuestion(typeof input === "string" ? input : input?.query);
      const traceId = options.traceId ?? globalThis.crypto?.randomUUID?.() ?? `legal-${Date.now()}`;
      const fallbackReasons = [];
      const warnings = [DISCLAIMER, URGENT_WARNING];
      let optimizedQuery = originalQuery;
      let intent;
      let intentSource = "model";

      try {
        optimizedQuery = cleanQuestion(await llm.optimizeSearchQuery(originalQuery));
      } catch (error) {
        fallbackReasons.push(`outer_query_optimization:${error?.message ?? "failed"}`);
      }

      try {
        intent = await llm.classifyLaborScope(originalQuery);
        if (intent !== "labor" && intent !== "other") throw new Error("invalid intent");
      } catch (error) {
        intent = heuristicIntent(originalQuery);
        intentSource = "heuristic";
        fallbackReasons.push(`intent_classification:${error?.message ?? "failed"}`);
      }

      let route = intent === "labor" ? "knowledge_base" : "public_web";
      let knowledgeQuery = null;
      let evidence = [];
      let answer;
      const allowWebFallbackOnKbError = options.allowWebFallbackOnKbError ?? defaultWebFallback;

      if (route === "knowledge_base") {
        knowledgeQuery = optimizedQuery;
        try {
          knowledgeQuery = cleanQuestion(await llm.optimizeKnowledgeQuery(originalQuery));
        } catch (error) {
          fallbackReasons.push(`knowledge_query_optimization:${error?.message ?? "failed"}`);
        }

        try {
          evidence = await knowledgeBase.search(knowledgeQuery, { topK });
        } catch (error) {
          fallbackReasons.push(`knowledge_base:${error?.message ?? "failed"}`);
          if (allowWebFallbackOnKbError) {
            route = "public_web";
            try {
              evidence = await webSearch.search(optimizedQuery, { topK });
            } catch (webError) {
              fallbackReasons.push(`public_search:${webError?.message ?? "failed"}`);
            }
          }
        }
      } else {
        try {
          evidence = await webSearch.search(optimizedQuery, { topK });
        } catch (error) {
          fallbackReasons.push(`public_search:${error?.message ?? "failed"}`);
        }
      }

      if (evidence.some((item) => item.source === "bundled-law-snapshot")) warnings.push(SNAPSHOT_WARNING);

      if (!evidence.length) {
        answer = noEvidenceAnswer(route);
      } else {
        try {
          answer = route === "knowledge_base"
            ? await llm.answerFromKnowledge(originalQuery, evidence)
            : await llm.answerFromWeb(originalQuery, evidence);
          answer = cleanQuestion(answer);
        } catch (error) {
          fallbackReasons.push(`answer_generation:${error?.message ?? "failed"}`);
          answer = evidenceOnlyAnswer(evidence);
        }
      }

      return {
        trace_id: traceId,
        original_query: originalQuery,
        optimized_query: optimizedQuery,
        knowledge_query: knowledgeQuery,
        intent,
        intent_source: intentSource,
        route,
        answer,
        evidence,
        citations: evidence.map(citationFromEvidence),
        degraded: fallbackReasons.length > 0,
        fallback_reasons: fallbackReasons,
        warnings: [...new Set(warnings)],
        outputs: {
          output1: route === "knowledge_base" ? answer : null,
          output2: route === "public_web" ? answer : null,
        },
      };
    },
  };
}

export function createWorkflowFromEnv(env = typeof process === "undefined" ? {} : process.env, overrides = {}) {
  const timeoutMs = envInteger(env.LEGAL_HTTP_TIMEOUT_MS, 20_000, 1_000, 120_000);
  const maxRetries = envInteger(env.LEGAL_MAX_RETRIES, 2, 0, 5);
  const topK = envInteger(env.LEGAL_TOP_K, 6, 1, 20);
  const llm = overrides.llm ?? new DeepSeekLlmAdapter({
    apiKey: env.DEEPSEEK_API_KEY,
    baseUrl: env.DEEPSEEK_BASE_URL || "https://api.deepseek.com",
    model: env.DEEPSEEK_MODEL || "deepseek-v4-flash",
    thinking: env.DEEPSEEK_THINKING || "disabled",
    timeoutMs,
    maxRetries,
    fetchImpl: overrides.fetchImpl,
  });
  const knowledgeBase = overrides.knowledgeBase ?? (env.LEGAL_KB_URL
    ? new HttpKnowledgeBase({ url: env.LEGAL_KB_URL, apiKey: env.LEGAL_KB_API_KEY, timeoutMs, maxRetries, fetchImpl: overrides.fetchImpl })
    : new LocalTextKnowledgeBase());
  const searchProvider = String(env.PUBLIC_SEARCH_PROVIDER ?? "").trim().toLowerCase();
  const publicSearchOptions = {
    url: env.PUBLIC_SEARCH_URL,
    apiKey: env.PUBLIC_SEARCH_API_KEY,
    timeoutMs,
    maxRetries,
    fetchImpl: overrides.fetchImpl,
  };
  const usesBaiduSearch = searchProvider === "baidu"
    || /qianfan\.baidubce\.com\/v2\/ai_search\/(web_summary|web_search)/i.test(env.PUBLIC_SEARCH_URL ?? "");
  const webSearch = overrides.webSearch ?? (usesBaiduSearch
    ? new BaiduPublicSearch(publicSearchOptions)
    : env.PUBLIC_SEARCH_URL
      ? new HttpPublicSearch(publicSearchOptions)
      : new UnavailablePublicSearch());

  return createLegalWorkflow({ llm, knowledgeBase, webSearch }, {
    topK,
    allowWebFallbackOnKbError: envBoolean(env.LEGAL_ALLOW_WEB_FALLBACK_ON_KB_ERROR, true),
  });
}

export async function consultLegalQuestion(query, options = {}) {
  return createWorkflowFromEnv(options.env, options.overrides).consult(query, options);
}
