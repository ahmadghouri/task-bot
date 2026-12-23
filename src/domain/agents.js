// The name people know, from the name an MCP client reports about itself.
const KNOWN = [[/^claude[-_ ]?(?:code|vscode)/i, "Claude Code"], [/codex/i, "Codex"], [/cursor/i, "Cursor"]];
export const agentName = (client) => KNOWN.find(([re]) => re.test(client))?.[1] || client || "unknown";
