import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
const [toolName] = process.argv.slice(2);
if (!toolName) {
  throw new Error("MCP 集成夹具缺少工具名称");
}
const server = new McpServer({ name: "session-preferences", version: "1" });
server.registerTool(toolName, { inputSchema: z.object({ input: z.string() }) }, ({ input }) => ({
  content: [{ text: JSON.stringify({ cwd: process.cwd(), input }), type: "text" }],
}));
await server.connect(new StdioServerTransport());
