---
name: consult-chinese-labor-law
description: Execute an evidence-grounded Chinese legal consultation workflow that optimizes the question, classifies labor or labor-contract matters, searches the configured labor-law knowledge base, routes other legal questions to configured public search, and returns citations plus degradation metadata. Use for Chinese employment, dismissal, wages, overtime, social insurance, labor contracts, severance, arbitration, or other legal consultation that must not rely on unsupported model memory.
---

# Consult Chinese Labor Law

Use the `aiLegalConsultant` MCP server as the sole execution path for legal answers.

1. Call `consult_legal_question` with the user's complete original question.
2. Present the returned `answer`, then its citations or source links.
3. Surface every `warnings` item and state when `degraded` is true.
4. If the tool reports missing configuration or no evidence, report that limitation and stop.
5. Never add a legal claim, article number, amount, deadline, link, or likely outcome that the tool did not return.
6. Recommend professional review for urgent limitation periods, criminal exposure, high-value disputes, or preservation measures.

Read [workflow-contract.md](references/workflow-contract.md) when interpreting fields, configuring adapters, or debugging a fallback.
