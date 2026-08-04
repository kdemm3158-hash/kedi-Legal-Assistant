# Workflow contract

## Input

`consult_legal_question({ query, allow_web_fallback_on_kb_error? })`

- `query` is the complete non-empty user question.
- `allow_web_fallback_on_kb_error` applies only to an actual knowledge-base exception. A normal empty knowledge-base result preserves the original workflow and does not silently switch branches.

## Routing

1. Optimize the original question for general search.
2. Classify the original question as labor/labor-contract law or other.
3. Labor branch: optimize again for the legal knowledge base, retrieve evidence, and answer only from that evidence.
4. Other branch: run configured public search with the outer optimized query and answer only from returned pages.

## Result

- `route`: `knowledge_base` or `public_web`.
- `intent_source`: `model` or explicit `heuristic` fallback.
- `evidence`: normalized source records.
- `citations`: available law locators or web URLs.
- `degraded`: whether any normal step used a fallback.
- `fallback_reasons`: exact failed steps.
- `warnings`: legal-information and source-freshness boundaries.
- `outputs.output1`: labor knowledge-base compatibility output.
- `outputs.output2`: public-search compatibility output.

## Environment

- `DEEPSEEK_API_KEY`: live model credential.
- `DEEPSEEK_BASE_URL`: defaults to `https://api.deepseek.com`.
- `DEEPSEEK_MODEL`: defaults to `deepseek-v4-flash`.
- `DEEPSEEK_THINKING`: defaults to `disabled` for low-latency routing.
- `LEGAL_KB_URL` / `LEGAL_KB_API_KEY`: optional remote knowledge base. Without a URL, use the bundled labor-law snapshot.
- `PUBLIC_SEARCH_PROVIDER`: use `baidu` for the built-in Baidu AI Search adapter.
- `PUBLIC_SEARCH_URL`: defaults by configuration to `https://qianfan.baidubce.com/v2/ai_search/web_summary`.
- `PUBLIC_SEARCH_API_KEY`: the separate Baidu AI Search API Key.
- `LEGAL_HTTP_TIMEOUT_MS`, `LEGAL_MAX_RETRIES`, `LEGAL_TOP_K`: resilience controls.

HTTP evidence adapters accept a top-level array or `results`, `data`, `items`, `references`, or Wenxin-style `outputList`. The Baidu adapter sends the official `messages`/`resource_type_filter` request and reads `references`. Knowledge content may use `content`, `text`, or `output`; public web evidence must include an HTTP(S) URL.
