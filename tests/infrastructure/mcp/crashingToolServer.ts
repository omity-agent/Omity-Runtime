import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
const server = new McpServer({ name: "crash-recovery", version: "1" });
server.registerTool("identity", {}, () => ({
  content: [{ text: process.pid.toString(), type: "text" }],
}));
server.registerTool("crash", {}, async () => {
  const pending = Promise.withResolvers<never>();
  process.stderr.write("intentional tool process crash", () => process.exit(23));
  return pending.promise;
});
await server.connect(new StdioServerTransport());
