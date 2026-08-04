# 劳动法知识库助手开发指南

## 产品边界

- 这是一个证据优先的法律咨询 MVP：劳动法问题使用法律知识库，其他问题仅在配置公网搜索后使用网页证据。
- 不把模型记忆当作法律事实来源；知识库和公网搜索都无证据时必须拒绝猜测。
- 资料不足、服务异常或使用启发式降级时必须明确说明，不能补写法律结论。
- 所有回答都要保留“仅供法律信息参考，不构成正式法律意见”的边界。

## 架构

- `app/page.tsx`：问答界面和会话状态管理，不执行检索。
- `app/api/query/route.ts`：在自定义 DeepSeek 工作流和文心兼容适配器之间路由。
- `plugins/ai-legal-consultant/server/node/`：网站与 MCP 共用的 Node.js 深模块。
- `plugins/ai-legal-consultant/server/python/`：等价的 Python 函数实现。
- `public/劳动法.txt` 与 `public/劳动合同法.txt` 会生成项目内法条快照，作为未配置远程知识库时的降级知识源。

产品需求与验收标准见 `docs/PRD.md`；工作流复刻规格见 `docs/workflow-spec.md`。

## 开发与验证

- 使用 TypeScript，避免 `any`，保持接口输入校验和错误信息可读。
- DeepSeek、文心、知识库和公网搜索凭据只能来自环境变量，不得写入源码或提交。
- 修改工作流调用逻辑后，至少验证工时、加班工资、解除劳动合同、非劳动法公网分支和知识库无答案五类问题。
- 完成修改后运行构建和测试；不得用真实 API 调用作为自动化测试前提。

## Agent skills

### Issue tracker

Issues and specs are tracked as local Markdown under `.scratch/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the five default Matt Pocock triage roles without aliases. See `docs/agents/triage-labels.md`.

### Domain docs

Use a single-context layout with root `CONTEXT.md` and repository-wide ADRs under `docs/adr/`. See `docs/agents/domain.md`.
