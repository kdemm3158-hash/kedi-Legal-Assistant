import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { createWorkflowFromEnv } from "./index.mjs";

const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const projectRoot = path.resolve(pluginRoot, "..", "..");

function parseEnvFile(file) {
  if (!existsSync(file)) return {};
  const entries = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    entries[match[1]] = value;
  }
  return entries;
}

const env = {
  ...parseEnvFile(path.join(projectRoot, ".env.local")),
  ...parseEnvFile(path.join(pluginRoot, ".env")),
  ...process.env,
};
const workflow = createWorkflowFromEnv(env);
const server = new McpServer({ name: "ai-legal-consultant", version: "0.1.0" });

server.registerTool(
  "consult_legal_question",
  {
    title: "咨询中国劳动法律问题",
    description: "优化用户问题，判断劳动法范围，检索知识库或公网证据，并返回带引用和降级信息的回答。",
    inputSchema: {
      query: z.string().min(1).max(2000).describe("用户的完整原始法律问题"),
      allow_web_fallback_on_kb_error: z.boolean().optional().describe("知识库异常时是否允许转用公网搜索"),
    },
  },
  async ({ query, allow_web_fallback_on_kb_error }) => {
    try {
      const result = await workflow.consult(query, {
        allowWebFallbackOnKbError: allow_web_fallback_on_kb_error,
      });
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      };
    } catch (error) {
      return {
        isError: true,
        content: [{ type: "text", text: `法律咨询工作流失败：${error?.message ?? "未知错误"}` }],
      };
    }
  },
);

await server.connect(new StdioServerTransport());
