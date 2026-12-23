// Task Bot: development workflow MCP server (stdio). Each tool lives in src/tools/.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { BotError } from "./src/errors.js";
import { redact } from "./src/redact.js";
import * as start from "./src/tools/start.js";
import * as update from "./src/tools/update.js";
import * as finish from "./src/tools/finish.js";
import * as resume from "./src/tools/resume.js";
import * as status from "./src/tools/status.js";
import * as setup from "./src/tools/setup.js";

const server = new McpServer({ name: "task-bot", version: "2.1.0" });

for (const tool of [start, update, finish, resume, status, setup]) {
  server.registerTool(tool.name, tool.config, async (input) => {
    try {
      return { content: [{ type: "text", text: await tool.handler(input) }] };
    } catch (e) {
      const code = e instanceof BotError ? e.code : "INTERNAL";
      return { isError: true, content: [{ type: "text", text: redact(`❌ [${code}] ${e.message}`) }] };
    }
  });
}

await server.connect(new StdioServerTransport());
