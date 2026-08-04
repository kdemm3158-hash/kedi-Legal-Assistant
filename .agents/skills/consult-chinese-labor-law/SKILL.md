---
name: consult-chinese-labor-law
description: "Execute the project's evidence-grounded Chinese legal consultation workflow: optimize a user's question, classify labor or labor-contract matters, search the labor-law knowledge base for in-scope questions, route other legal questions to configured public search, and return citations plus degradation metadata. Use for Chinese employment, dismissal, wages, overtime, social insurance, labor contracts, severance, arbitration, or other legal consultation that must not rely on unsupported model memory."
---

# Consult Chinese Labor Law

Run the project workflow; do not answer a legal question directly from model memory.

## Execute

1. Pass the user's complete original question to the `aiLegalConsultant` MCP tool `consult_legal_question`.
2. If that MCP tool is not available, run `node .agents/skills/consult-chinese-labor-law/scripts/consult.mjs "<question>"` from the repository root and parse its JSON output.
3. Present `answer`, followed by the returned citations or source links.
4. Surface every `warnings` item and state when `degraded` is true.
5. If the workflow reports a missing environment variable or no evidence, report that limitation exactly and stop. Do not fill the gap with a guessed conclusion.

## Guardrails

- Never add a law, article number, amount, deadline, link, or likely case outcome that the workflow did not return.
- Preserve the difference between general legal information and advice based on a complete factual record.
- Preserve source URLs and law/article locators exactly.
- Recommend professional review for urgent limitation periods, criminal exposure, high-value disputes, or preservation measures.

Read [workflow-contract.md](references/workflow-contract.md) when interpreting result fields, debugging routing, or configuring another knowledge-base/search adapter.
