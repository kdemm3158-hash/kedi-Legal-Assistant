import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

test("MCP server exposes and executes the legal consultation tool", { timeout: 15_000 }, async () => {
  const serverFile = fileURLToPath(new URL("../mcp.mjs", import.meta.url));
  const serverDirectory = fileURLToPath(new URL("..", import.meta.url));
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverFile],
    cwd: serverDirectory,
    env: {
      ...process.env,
      DEEPSEEK_API_KEY: "",
      LEGAL_PUBLIC_SEARCH_URL: "",
      PUBLIC_SEARCH_URL: "",
    },
    stderr: "pipe",
  });
  const client = new Client({ name: "ai-legal-consultant-test", version: "0.1.0" });

  try {
    await client.connect(transport);
    const tools = await client.listTools();
    assert.ok(tools.tools.some((tool) => tool.name === "consult_legal_question"));

    const result = await client.callTool({
      name: "consult_legal_question",
      arguments: { query: "公司拖欠工资，我应该如何依法维权？" },
    });

    assert.equal(result.isError, undefined);
    assert.equal(result.content[0]?.type, "text");
    const payload = JSON.parse(result.content[0].text);
    assert.equal(payload.route, "knowledge_base");
    assert.equal(payload.intent, "labor");
    assert.ok(payload.evidence.length > 0);
    assert.ok(payload.answer.length > 0);
  } finally {
    await client.close();
  }
});
