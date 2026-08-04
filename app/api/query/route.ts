import { createWorkflowFromEnv } from "@/plugins/ai-legal-consultant/server/node/index.mjs";
import { queryWenxinWorkflow, WenxinWorkflowError } from "./wenxin";

type QueryBody = {
  question?: string;
  openId?: string;
  threadId?: string;
};

type WorkflowMode = "auto" | "custom" | "wenxin";

function modeFromEnv(): WorkflowMode {
  const value = process.env.LEGAL_WORKFLOW_MODE?.trim().toLowerCase();
  return value === "custom" || value === "wenxin" ? value : "auto";
}

function addLegalDisclaimer(answer: string) {
  const disclaimer = "仅供法律信息参考，不构成正式法律意见。";
  return answer.includes("不构成正式法律意见")
    ? answer
    : `${answer}\n\n${disclaimer}`;
}

function shouldUseCustomWorkflow(mode: WorkflowMode) {
  if (mode === "custom") return true;
  if (mode === "wenxin") return false;
  const hasDeepSeek = Boolean(process.env.DEEPSEEK_API_KEY?.trim());
  const hasWenxin = Boolean(
    process.env.WENXIN_APP_ID?.trim() && process.env.WENXIN_SECRET_KEY?.trim(),
  );
  return hasDeepSeek || !hasWenxin;
}

export async function POST(request: Request) {
  let body: QueryBody;
  try {
    body = (await request.json()) as QueryBody;
  } catch {
    return Response.json({ error: "请求格式不正确。" }, { status: 400 });
  }

  const question = body.question?.trim();
  const openId = body.openId?.trim();
  const threadId = body.threadId?.trim();
  if (!question || question.length > 500) {
    return Response.json({ error: "请输入 1–500 字的问题。" }, { status: 400 });
  }
  if (!openId || !/^[A-Za-z0-9_]{1,100}$/.test(openId)) {
    return Response.json({ error: "用户会话标识不正确。" }, { status: 400 });
  }

  const mode = modeFromEnv();
  if (shouldUseCustomWorkflow(mode)) {
    try {
      const result = await createWorkflowFromEnv().consult(question);
      const visibleWarnings = result.warnings.filter(
        (warning) => !result.answer.includes(warning),
      );
      const answer = addLegalDisclaimer(
        [result.answer, ...visibleWarnings.map((warning) => `提示：${warning}`)]
          .filter(Boolean)
          .join("\n\n"),
      );
      return Response.json({
        answer,
        threadId: threadId || undefined,
        workflow: {
          provider: "deepseek-v4-flash",
          route: result.route,
          intent: result.intent,
          degraded: result.degraded,
          traceId: result.trace_id,
          citations: result.citations,
          fallbackReasons: result.fallback_reasons,
        },
      });
    } catch (error) {
      return Response.json(
        { error: `自定义法律工作流执行失败：${error instanceof Error ? error.message : "未知错误"}` },
        { status: 502 },
      );
    }
  }

  try {
    const result = await queryWenxinWorkflow({ question, openId, threadId });
    return Response.json({
      answer: addLegalDisclaimer(result.answer),
      threadId: result.threadId || undefined,
      workflow: { provider: "wenxin", route: "external_workflow" },
    });
  } catch (error) {
    if (error instanceof WenxinWorkflowError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    return Response.json({ error: "文心智能体服务暂时不可用。" }, { status: 502 });
  }
}
