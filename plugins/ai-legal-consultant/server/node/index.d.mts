export type LegalIntent = "labor" | "other";
export type LegalRoute = "knowledge_base" | "public_web";

export interface Evidence {
  id: string;
  title: string;
  locator: string | null;
  content: string;
  url: string | null;
  source: string;
  score?: number | null;
}

export interface ConsultationResult {
  trace_id: string;
  original_query: string;
  optimized_query: string;
  knowledge_query: string | null;
  intent: LegalIntent;
  intent_source: "model" | "heuristic";
  route: LegalRoute;
  answer: string;
  evidence: Evidence[];
  citations: Array<Omit<Evidence, "content" | "score">>;
  degraded: boolean;
  fallback_reasons: string[];
  warnings: string[];
  outputs: { output1: string | null; output2: string | null };
}

export interface LlmPort {
  optimizeSearchQuery(query: string): Promise<string>;
  classifyLaborScope(query: string): Promise<LegalIntent>;
  optimizeKnowledgeQuery(query: string): Promise<string>;
  answerFromKnowledge(query: string, evidence: Evidence[]): Promise<string>;
  answerFromWeb(query: string, evidence: Evidence[]): Promise<string>;
}

export interface EvidencePort {
  search(query: string, options?: { topK?: number }): Promise<Evidence[]>;
}

export function createLegalWorkflow(
  dependencies: { llm: LlmPort; knowledgeBase: EvidencePort; webSearch: EvidencePort },
  defaults?: { topK?: number; allowWebFallbackOnKbError?: boolean },
): { consult(input: string | { query: string }, options?: { traceId?: string; allowWebFallbackOnKbError?: boolean }): Promise<ConsultationResult> };

export function createWorkflowFromEnv(env?: NodeJS.ProcessEnv, overrides?: Partial<{ llm: LlmPort; knowledgeBase: EvidencePort; webSearch: EvidencePort; fetchImpl: typeof fetch }>): ReturnType<typeof createLegalWorkflow>;
export function consultLegalQuestion(query: string, options?: { env?: NodeJS.ProcessEnv; overrides?: object; traceId?: string; allowWebFallbackOnKbError?: boolean }): Promise<ConsultationResult>;

export class DeepSeekLlmAdapter implements LlmPort {}
export class LocalTextKnowledgeBase implements EvidencePort {}
export class HttpKnowledgeBase implements EvidencePort {}
export class HttpPublicSearch implements EvidencePort {}
export class BaiduPublicSearch implements EvidencePort {}
export class UnavailablePublicSearch implements EvidencePort {}
export class WorkflowConfigurationError extends Error {}
export class WorkflowInputError extends Error {}
