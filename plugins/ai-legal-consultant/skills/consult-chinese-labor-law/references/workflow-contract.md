# Workflow contract

Call `consult_legal_question({ query, allow_web_fallback_on_kb_error? })`.

The workflow performs outer query optimization, labor-law intent classification, a nested knowledge-base query optimization for labor matters, and evidence-grounded answer generation. Other matters use the configured public-search adapter. A normal empty knowledge-base result stays on the knowledge-base branch; an actual knowledge-base exception may use public search when configured.

Important result fields:

- `route`: `knowledge_base` or `public_web`.
- `evidence` and `citations`: the available support for the answer.
- `degraded` and `fallback_reasons`: failed or substituted steps.
- `warnings`: user-visible limitations.
- `outputs.output1` / `outputs.output2`: compatibility with the original two-output workflow.

Required live-model configuration is `DEEPSEEK_API_KEY`; the default endpoint and model are `https://api.deepseek.com` and `deepseek-v4-flash`. The labor branch uses the local corpus when `LEGAL_KB_URL` is empty. The public branch uses `PUBLIC_SEARCH_PROVIDER=baidu`, the official `https://qianfan.baidubce.com/v2/ai_search/web_summary` endpoint, and a separate `PUBLIC_SEARCH_API_KEY`.
