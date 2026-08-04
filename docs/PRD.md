# AI 法律咨询智能助手 — 产品需求文档（PRD）

| 项 | 内容 |
| --- | --- |
| 版本 | 1.0 |
| 日期 | 2026-08-04 |
| 状态 | 评审稿 |
| 产品名 | 法律法规智能查询 / AI 法律咨询智能助手 |
| 适用项目 | `labor-law-knowledge-agent`（工作目录 `AI搜索智能体`） |
| 关联文档 | [README.md](../README.md)、[workflow-spec.md](workflow-spec.md)、[AGENTS.md](../AGENTS.md)、[workflow-contract.md](../.agents/skills/consult-chinese-labor-law/references/workflow-contract.md) |

---

## 1. 产品概述

### 1.1 背景

本项目复刻了原文心（Wenxin）智能体的法律咨询工作流，形成一套独立的、**证据驱动（evidence-grounded）** 的中国劳动法律咨询链路。网站与 MCP 复用同一套 Node.js 工作流实现，另有等价的 Python 实现可供脚本/服务直接调用。

### 1.2 产品定位

证据优先的法律咨询 MVP（Minimum Viable Product）。核心原则：

- **劳动法 / 劳动合同法问题**使用法律知识库检索，基于法条证据回答。
- **非劳动法问题**仅在配置公网搜索后，基于网页证据回答。
- **不把模型记忆当作法律事实来源**；知识库与公网均无证据时必须拒绝猜测。
- 任何降级、资料不足或服务异常都必须向用户明示，不得补写法律结论。

### 1.3 产品目标

| 编号 | 目标 | 衡量方式 |
| --- | --- | --- |
| G1 | 提供有法条依据的劳动法回答 | 回答包含法律名称 + 条文号，知识库证据可溯源 |
| G2 | 区分劳动法与非劳动法问题并分流 | 意图识别准确，路由结果稳定（`knowledge_base` / `public_web`） |
| G3 | 全程可审计、可降级 | 输出 `trace_id`、`fallback_reasons`、`warnings` |
| G4 | 网站与 MCP/插件共用同一套核心逻辑 | 单点实现（Node 核心模块），Python 等价实现 |
| G5 | 不因服务异常而“编造”答案 | 无证据时给出明确的“无法回答”提示 |

---

## 2. 目标用户与使用场景

### 2.1 目标用户

| 用户 | 说明 |
| --- | --- |
| 普通劳动者 | 咨询工时、加班工资、拖欠工资、辞退、社保、劳动合同等劳动权益问题 |
| 中小企业 HR / 用工方 | 查询劳动合同订立、解除、补偿等合规问题 |
| 研发/维护人员 | 通过 MCP、Skill 或函数接口在 Codex 中复用工作流，或扩展知识库/搜索适配器 |

### 2.2 核心使用场景

| 场景 | 描述 | 期望结果 |
| --- | --- | --- |
| S1 网页咨询 | 用户在网站输入劳动法问题 | 返回带法条引用的回答 |
| S2 非劳动法咨询 | 用户输入非劳动法问题（如交通事故） | 返回基于公网证据的回答（需配置搜索 Key） |
| S3 无证据场景 | 知识库或公网无结果 | 明确提示无法可靠回答，不猜测 |
| S4 服务降级 | 模型或知识库异常 | 返回原始依据/启发式意图，并标记降级原因 |
| S5 开发集成 | 在 Codex 中调用 `consult_legal_question` | 返回结构化 JSON，含引用与降级信息 |

---

## 3. 术语表

| 术语 | 含义 |
| --- | --- |
| 证据（Evidence） | 知识库法条或公网网页片段，用于支撑回答，含 `id/title/locator/content/url/source` |
| 引用（Citation） | 回答中指向证据的条目，保留法条号或网页 URL |
| 意图识别 | 判断问题是否属于劳动法/劳动合同法范畴（模型输出“是/否”） |
| 启发式降级 | 模型识别失败时，用关键词规则判断意图并标记 `heuristic` |
| 降级原因 | `fallback_reasons`，记录各步骤失败的具体信息 |
| 外层工作流 | 查询优化 + 意图识别 + 路由分流 |
| 内层工作流 | 知识库二次优化 + 检索 + 证据化回答 |
| trace_id | 一次咨询的唯一追踪标识 |
| 本地法条快照 | `public/劳动法.txt`、`public/劳动合同法.txt` 生成的项目内语料 `config/law-corpus.json` |

---

## 4. 产品范围

### 4.1 本期范围（In Scope）

- 网页问答界面（单页应用，Next.js App Router）。
- 自定义证据工作流（DeepSeek 查询优化 / 意图识别 / 知识库 / 公网搜索 / 证据化回答）。
- 文心智能体兼容适配器（`LEGAL_WORKFLOW_MODE=wenxin` 时使用）。
- 本地法条知识库与远程 HTTP 知识库适配器。
- 百度 AI 搜索与通用 HTTP 公网搜索适配器。
- 降级、重试、超时、错误归一化等可靠性机制。
- 输出兼容字段：`answer`、`citations`、`warnings`、`fallback_reasons`、`trace_id`、`outputs.output1/output2`。
- MCP 服务器、Codex Skill、可分发插件。
- Node.js 与 Python 双实现。

### 4.2 非本期范围（Out of Scope）

- 完整的多轮对话记忆（当前会话仅透传 `threadId`，不实现长期状态）。
- 用户账户、登录鉴权、多租户。
- 收费、配额、限流计费。
- 劳动法以外的领域知识库（如税法、刑法）。
- 实时法条更新；本地快照需要人工/脚本重建。
- 移动端原生应用。
- 正式法律意见书或律师服务替代。

---

## 5. 功能需求

> 优先级：P0 = 核心必需，P1 = 重要，P2 = 增强。每个需求给出对应代码位置，便于实现与验收对齐。

### 5.1 网页问答界面（前端）

| 编号 | 需求 | 优先级 |
| --- | --- | --- |
| FR-01 | 首页提供聊天式问答界面，用户可输入 1–500 字问题并发送 | P0 |
| FR-02 | 展示预设示例问题（工时、加班工资、解除劳动合同） | P2 |
| FR-03 | 回答按 Markdown 风格渲染：标题、有序/无序列表、引用块、加粗；`【引用】` 高亮显示 | P1 |
| FR-04 | 请求期间显示“正在优化问题并检索证据”的加载状态 | P1 |
| FR-05 | 请求失败时提示“外部知识库暂时无法返回回答”，不展示空白 | P0 |
| FR-06 | 输入校验与友好错误提示；服务端校验问题长度/openId 并返回 400，前端对失败统一展示“外部知识库暂时无法返回回答” | P1 |
| FR-07 | 每个会话生成 `openId`（`web_<uuid>`），透传 `threadId` 以保持上下文 | P1 |

实现位置：`app/page.tsx`、`app/page.module.css`、`app/api/query/route.ts`。

### 5.2 服务端路由

| 编号 | 需求 | 优先级 |
| --- | --- | --- |
| FR-08 | `POST /api/query` 接收 `{ question, openId, threadId }` | P0 |
| FR-09 | 按 `LEGAL_WORKFLOW_MODE`（`custom` / `wenxin` / `auto`）决定走自定义工作流还是文心适配器 | P0 |
| FR-10 | 路由逻辑：`custom` 强制自定义；`wenxin` 强制文心；`auto` 有 DeepSeek Key 走自定义，否则有文心凭据走文心 | P0 |
| FR-11 | 自定义工作流结果附加免责声明（若答案未包含“不构成正式法律意见”） | P0 |
| FR-12 | 返回结构含 `answer`、`threadId`、`workflow` 元数据（provider、route、intent、degraded、traceId、citations、fallbackReasons） | P1 |

实现位置：`app/api/query/route.ts`、`app/api/query/wenxin.ts`。

### 5.3 查询优化（外层）

| 编号 | 需求 | 优先级 |
| --- | --- | --- |
| FR-13 | 将用户口语化问题优化为规范、适合检索的专业法律问题（DeepSeek，`temperature=0.1`） | P0 |
| FR-14 | 优化失败时使用规范化原问题，并记录 `outer_query_optimization` 降级原因 | P0 |
| FR-15 | 优化 Prompt 不产生法律结论、不计算金额、不预测结果 | P1 |

实现位置：`plugins/ai-legal-consultant/config/workflow.json`（prompts.outer_query_optimization）、`server/node/index.mjs`。

### 5.4 意图识别与路由

| 编号 | 需求 | 优先级 |
| --- | --- | --- |
| FR-16 | 基于**原始问题**判断是否属于劳动法范畴，模型只输出“是/否” | P0 |
| FR-17 | 模型输出异常时使用劳动法关键词启发式，标记 `intent_source = "heuristic"` 并记录降级 | P0 |
| FR-18 | 路由规则：劳动法 → 知识库分支；非劳动法 → 公网分支 | P0 |
| FR-19 | 知识库**异常**时按配置（`LEGAL_ALLOW_WEB_FALLBACK_ON_KB_ERROR`，默认 true）转公网；知识库**正常但空结果**时不擅自改道 | P0 |

实现位置：`server/node/index.mjs`（`classifyLaborScope`、`heuristicIntent`、`consult`）。

### 5.5 劳动法知识库检索（内层）

| 编号 | 需求 | 优先级 |
| --- | --- | --- |
| FR-20 | 知识库分支先将原始问题二次优化为适合法条检索的专业表达 | P0 |
| FR-21 | 检索本地法条语料（《劳动法》《劳动合同法》快照），按术语评分取 Top-K（默认 6） | P0 |
| FR-22 | 配置 `LEGAL_KB_URL` 时使用远程 HTTP 知识库适配器；未配置时使用本地快照 | P0 |
| FR-23 | 证据归一化：兼容 `content/text/output/snippet` 等字段，输出 `KB-<n>` 编号 | P1 |

实现位置：`server/node/index.mjs`（`LocalTextKnowledgeBase`、`HttpKnowledgeBase`）、`config/law-corpus.json`。

### 5.6 公网搜索

| 编号 | 需求 | 优先级 |
| --- | --- | --- |
| FR-24 | 非劳动法问题使用外层优化后的问题调用公网搜索 | P0 |
| FR-25 | 支持百度 AI 搜索适配器（`PUBLIC_SEARCH_PROVIDER=baidu`），按官方请求契约调用 | P0 |
| FR-26 | 支持通用 HTTP 搜索适配器；未配置时使用 `UnavailablePublicSearch` 返回空 | P1 |
| FR-27 | 公网证据必须含 HTTP(S) URL，否则丢弃 | P0 |

实现位置：`server/node/index.mjs`（`BaiduPublicSearch`、`HttpPublicSearch`、`UnavailablePublicSearch`）。

### 5.7 证据化回答

| 编号 | 需求 | 优先级 |
| --- | --- | --- |
| FR-28 | 回答模型只能依据检索到的证据组织语言，引用法条时标注法律名称与条文号 | P0 |
| FR-29 | 引用超过三条时使用表格 | P1 |
| FR-30 | 证据为空时输出“未检索到足以支持回答的内容”，不猜测 | P0 |
| FR-31 | 回答生成异常时仅列出已检索的原始依据（evidence-only），不生成新结论 | P0 |
| FR-32 | 回答中保留引用条目与证据 ID，用于前端 `【】` 高亮和来源展示 | P1 |

实现位置：`server/node/index.mjs`（`answerFromKnowledge`、`answerFromWeb`、`noEvidenceAnswer`、`evidenceOnlyAnswer`、`citationFromEvidence`）。

### 5.8 降级与异常处理

| 编号 | 需求 | 优先级 |
| --- | --- | --- |
| FR-33 | 所有远程请求使用超时（默认 20s）、有限重试（默认 2 次）、错误归一化 | P0 |
| FR-34 | 可重试错误（429、5xx、超时、网络错误）退避重试（指数退避，上限 2s） | P1 |
| FR-35 | 每次降级记录精确步骤名（如 `knowledge_base:xxx`）到 `fallback_reasons` | P0 |
| FR-36 | `degraded = fallback_reasons.length > 0`，供前端/调用方标识 | P1 |
| FR-37 | 输入校验：query 非空、≤2000 字符（接口层 ≤500），非法输入抛 `WorkflowInputError` | P0 |

实现位置：`server/node/index.mjs`（`requestJson`、`retryDelay`、`cleanQuestion`、`WorkflowInputError`）。

### 5.9 可观测性

| 编号 | 需求 | 优先级 |
| --- | --- | --- |
| FR-38 | 每次咨询生成 `trace_id`（UUID） | P0 |
| FR-39 | 返回 `original_query`、`optimized_query`、`knowledge_query`、`intent`、`route`、`evidence`、`citations` | P1 |
| FR-40 | 返回 `warnings`（免责声明 + 紧急复核提示 + 本地快照时效提示） | P0 |

实现位置：`server/node/index.mjs`（`consult` 返回值）。

### 5.10 多形态接入

| 编号 | 需求 | 优先级 |
| --- | --- | --- |
| FR-41 | MCP 服务器暴露 `consult_legal_question({ query, allow_web_fallback_on_kb_error? })` 工具 | P0 |
| FR-42 | Codex Skill `consult-chinese-labor-law` 可触发工作流；MCP 不可用时退回项目内脚本 | P1 |
| FR-43 | 可分发插件 `ai-legal-consultant`（plugin.json + .mcp.json + 本地 marketplace） | P2 |
| FR-44 | Python 包 `legal_workflow` 提供等价的 `consult_legal_question` / `create_workflow_from_env` | P1 |

实现位置：`server/node/mcp.mjs`、`.agents/skills/consult-chinese-labor-law/`、`.agents/plugins/marketplace.json`、`server/python/src/legal_workflow/`。

### 5.11 配置管理

| 编号 | 需求 | 优先级 |
| --- | --- | --- |
| FR-45 | 凭据只能来自环境变量 / `.env.local`，不得写入源码或提交 | P0 |
| FR-46 | 未配置 DeepSeek Key 时自定义工作流明确报错“缺少 DEEPSEEK_API_KEY” | P0 |
| FR-47 | 未配置百度搜索 Key 时非劳动法分支明确报告配置缺失，不让模型猜测 | P0 |
| FR-48 | 弹性参数可配置：`LEGAL_HTTP_TIMEOUT_MS`、`LEGAL_MAX_RETRIES`、`LEGAL_TOP_K` | P2 |

实现位置：`.env.example`、`plugins/ai-legal-consultant/.env.example`、`server/node/index.mjs`（`createWorkflowFromEnv`）。

---

## 6. 非功能需求

| 类别 | 需求 | 验收口径 |
| --- | --- | --- |
| 性能 | 单次咨询端到端合理时间内返回；远程请求超时上限可配置（默认 20s，最高 120s） | 配置 `LEGAL_HTTP_TIMEOUT_MS` 生效 |
| 可靠性 | 远程服务异常不导致进程崩溃；有限重试 + 错误归一化 | 测试覆盖 5xx/超时/网络错误路径 |
| 安全 | 不提交真实密钥；`openId` 白名单校验；公网搜索开启 `safe_search` | `.env.local` 在 `.gitignore`；路由校验通过 |
| 合规 | 所有回答附“仅供法律信息参考，不构成正式法律意见”；诉讼时效/刑事风险/大额/保全场景提示专业复核 | 检查 `warnings` 与 `URGENT_WARNING` |
| 可维护性 | Node 与 Python 双实现行为一致；适配器可替换 | 双端测试套件通过 |
| 可观测性 | 每次咨询可追踪（trace_id + 降级原因） | 返回结构含完整元数据 |

---

## 7. 数据与证据源

| 数据 | 来源 | 说明 |
| --- | --- | --- |
| 《中华人民共和国劳动法》 | `public/劳动法.txt` | 本地快照，构建脚本生成语料条目（`LABOR-n`） |
| 《中华人民共和国劳动合同法》 | `public/劳动合同法.txt` | 本地快照，生成条目（`CONTRACT-n`） |
| 远程知识库 | `LEGAL_KB_URL` + `LEGAL_KB_API_KEY` | HTTP 适配器，请求 `{ query, top_k, max_results }` |
| 百度 AI 搜索 | `PUBLIC_SEARCH_URL`（默认千帆 web_summary） | 官方契约：`messages` + `resource_type_filter` |
| 通用 HTTP 搜索 | `PUBLIC_SEARCH_URL`（非百度） | 兼容数组或 `results/data/items/outputList/references` 字段 |

语料构建脚本：`plugins/ai-legal-consultant/scripts/build-law-corpus.mjs`。

---

## 8. 验收标准

### 8.1 必须通过的自动化验证

```powershell
npm test                # 工作流测试 + next build
npm run lint            # ESLint
cd plugins/ai-legal-consultant/server/python
python -m unittest discover -s tests -v
```

### 8.2 核心行为用例（人工回归清单）

| 用例 | 期望 |
| --- | --- |
| 工时问题（知识库） | 路由 `knowledge_base`，回答含法条引用，`output1` 有值 |
| 加班工资计算 | 路由 `knowledge_base`，引用《劳动法》条文 |
| 违法辞退 | 路由 `knowledge_base`，含经济补偿/赔偿依据 |
| 非劳动法问题（如交通事故） | 路由 `public_web`，基于公网证据，`output2` 有值；无搜索 Key 时明确报配置缺失 |
| 知识库无答案 | 保持 `knowledge_base` 路由，提示未检索到，不静默转公网 |
| 模型全部失败 | 意图走启发式，回答为 evidence-only，`degraded=true`，`fallback_reasons` 完整 |

---

## 9. 安全与合规边界

- 产品提供一般法律信息整理，**不替代**律师基于完整事实和现行法律作出的专业意见。
- 涉及诉讼时效、刑事风险、重大金额或紧急保全时，应提示用户寻求专业复核。
- 本地法条快照存在时效风险，使用时提示“使用前应核对最新有效版本和适用地区”。
- 公网搜索结果仅作为信息整理来源，不构成法律结论。
- 禁止将模型记忆作为事实来源；禁止编造法条、条文号、金额、链接或案件结果。

---

## 10. 后续规划（Roadmap，非本期承诺）

- 多轮对话长期记忆与持久化会话。
- 更多领域知识库（如劳动仲裁实操、最新司法解释）。
- 法条快照自动更新与版本对比。
- 管理端查看 trace、降级统计与回答质量评估。
- 面向 C 端的多入口接入（小程序、H5）。

---

## 11. 附录

### 11.1 架构要点

```
网页 (app/page.tsx)
  └─ POST /api/query (route.ts)
       ├─ LEGAL_WORKFLOW_MODE=wenxin → 文心适配器 (wenxin.ts)
       └─ 自定义工作流 (server/node/index.mjs 或 python workflow.py)
            ├─ 外层：查询优化 → 意图识别 → 路由
            ├─ 知识库分支：二次优化 → 本地/远程知识库 → 证据化回答
            └─ 公网分支：公网搜索（百度/HTTP）→ 证据化回答
       └─ 输出：answer / citations / warnings / fallback_reasons / trace_id / outputs
```

### 11.2 关联文档索引

| 文档 | 用途 |
| --- | --- |
| [README.md](../README.md) | 启动、配置、调用方式 |
| [workflow-spec.md](workflow-spec.md) | 工作流复刻规格（技术细节） |
| [workflow-contract.md](../.agents/skills/consult-chinese-labor-law/references/workflow-contract.md) | 接口契约与请求/响应 JSON |
| [AGENTS.md](../AGENTS.md) | 开发与验证约定 |
