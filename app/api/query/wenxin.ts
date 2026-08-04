type WenxinContent = {
  dataType?: string;
  data?: { text?: string };
};

type WenxinEvent = {
  status?: number;
  message?: string;
  data?: {
    message?: {
      threadId?: string;
      content?: WenxinContent[];
    };
  };
};

export class WenxinWorkflowError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "WenxinWorkflowError";
  }
}

function parseConversationResponse(body: string) {
  let answer = "";
  let threadId = "";
  let serviceError = "";

  for (const line of body.split(/\r?\n/)) {
    if (!line.startsWith("data:")) continue;
    const value = line.slice(5).trim();
    if (!value) continue;

    let event: WenxinEvent;
    try {
      event = JSON.parse(value) as WenxinEvent;
    } catch {
      continue;
    }

    if (typeof event.status === "number" && event.status !== 0) {
      serviceError = event.message || "文心智能体返回错误";
      continue;
    }

    const message = event.data?.message;
    if (message?.threadId) threadId = message.threadId;
    for (const content of message?.content ?? []) {
      if (content.dataType === "markdown" && typeof content.data?.text === "string") {
        answer += content.data.text;
      }
    }
  }

  return { answer: answer.trim(), threadId, serviceError };
}

export async function queryWenxinWorkflow(input: {
  question: string;
  openId: string;
  threadId?: string;
}) {
  const appId = process.env.WENXIN_APP_ID?.trim();
  const secretKey = process.env.WENXIN_SECRET_KEY?.trim();
  if (!appId || !secretKey) {
    throw new WenxinWorkflowError("尚未配置文心智能体的 AppID 或 Secret Key。", 503);
  }

  const endpoint = new URL("https://agentapi.baidu.com/assistant/conversation");
  endpoint.searchParams.set("appId", appId);
  endpoint.searchParams.set("secretKey", secretKey);

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...(input.threadId ? { threadId: input.threadId } : {}),
        message: {
          content: {
            type: "text",
            value: { showText: input.question },
          },
        },
        source: appId,
        from: "openapi",
        openId: input.openId,
      }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new WenxinWorkflowError("无法连接文心智能体服务，请检查网络后重试。", 503);
  }

  const responseBody = await response.text();
  if (!response.ok) {
    throw new WenxinWorkflowError("文心智能体服务暂时不可用，请稍后重试。", response.status);
  }

  const result = parseConversationResponse(responseBody);
  if (result.serviceError) throw new WenxinWorkflowError(result.serviceError, 502);
  if (!result.answer) {
    throw new WenxinWorkflowError("文心工作流没有返回有效回答，请检查工作流发布状态。", 502);
  }
  return { answer: result.answer, threadId: result.threadId || input.threadId };
}
