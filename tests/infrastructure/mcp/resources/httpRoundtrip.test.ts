import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { Buffer } from "node:buffer";

import { z } from "zod";

import { toolPartText } from "../../../../src/domain/conversation/content";
import { toolMessage } from "../../../../src/domain/conversation/messages";
import { outputParts } from "../../../../src/domain/conversation/toolContent";
import { createShortId } from "../../../../src/domain/session/shortId";
import { createSettingsContext } from "../../../../src/infrastructure/configuration/settings/context";
import { Logger } from "../../../../src/infrastructure/logging/logger";
import { McpClientPool } from "../../../../src/infrastructure/mcp/client/pool";
import { loadServerTools } from "../../../../src/infrastructure/mcp/loadServers";
import { redirectLargeToolOutput } from "../../../../src/infrastructure/toolbox/largeOutput";
import { fixtureDiagnosticLimits } from "../../../support/builtins";
test.each(["modern", "legacy"] as const)(
  "%s HTTP catalog owns one connection and preserves multimodal results and tool errors",
  async (era) => {
    const methods: string[] = [],
      server = Bun.serve({
        async fetch(request) {
          expect(request.headers.get("authorization")).toBe("Bearer test-secret");
          if (request.method !== "POST") {
            return new Response(null, { status: 405 });
          }
          const body = requestSchema.parse(await request.json());
          methods.push(body.method);
          if (body.method === "tools/call" && body.params?.["name"] === "unavailable") {
            return new Response("upstream unavailable", { status: 503 });
          }
          if (body.id === undefined) {
            return new Response(null, { status: 202 });
          }
          const result = responseFor(era, body);
          return Response.json({ id: body.id, jsonrpc: "2.0", ...result });
        },
        port: 0,
      }),
      remote = {
        freeformToolInputs: [],
        headers: { Authorization: "Bearer test-secret" },
        toolDescriptionOverrides: {},
        url: `http://127.0.0.1:${server.port!.toString()}/mcp`,
      },
      configuration = { remote },
      policy = {
        diagnostics: fixtureDiagnosticLimits,
        stdio: { restart: { delayMs: 0, maxAttempts: 1 } },
      },
      pool = new McpClientPool(configuration, policy, new Logger("error", true), process.cwd());
    try {
      const [first, second] = await Promise.all([
        pool.getClient("remote"),
        pool.getClient("remote"),
      ]);
      expect(first).toBe(second);
      expect(first.getProtocolEra()).toBe(era);
      expect(methods.filter((method) => method === "server/discover")).toHaveLength(1);
      expect(methods.filter((method) => method === "initialize")).toHaveLength(
        era === "legacy" ? 1 : 0,
      );
      expect(methods).not.toContain("tools/list");
      const { tools } = await loadServerTools(pool, configuration, {
        context: createSettingsContext(),
        customize: true,
      });
      expect(methods.filter((method) => method === "tools/list")).toHaveLength(1);
      expect(tools.map(({ name }) => name)).toEqual([
        "remote__echo",
        "remote__reject",
        "remote__unavailable",
      ]);
      const context = { callId: "call-1", sessionId: era, signal: new AbortController().signal },
        result = await tools[0]!.execute({}, context);
      const message = toolMessage(context.callId, tools[0]!.name, result.content),
        limit = (maxTokens: number, maxImagePixels: number) =>
          redirectLargeToolOutput(message, { maxTokens, maxImagePixels, tempKey: createShortId() }),
        original = [text("before"), inline, text("between"), largeInline, text("after")];
      expect(result.content).toEqual(original);
      expect((await limit(3, 4)).content).toEqual(original);
      const mixed = await limit(2, 1);
      expect(mixed.largeOutputTokens).toBe(3);
      expect(mixed.content).toMatchObject([{ type: "text" }, inline, { type: "text" }]);
      const [notice, , imageNotice] = outputParts(mixed.content).map(toolPartText);
      expect(await Bun.file(notice!.split("\n").at(-1)!).text()).toBe("beforebetweenafter");
      const [reason, path] = imageNotice!.split("\n");
      expect(reason?.trim()).toBeTruthy();
      expect((await Bun.file(path!).bytes()).toBase64()).toBe(large.data);
      expect((await limit(2, 4)).content).toMatchObject([{ type: "text" }, inline, largeInline]);
      const retained = outputParts((await limit(3, 1)).content);
      expect(retained.slice(0, 2)).toEqual([text("before"), inline]);
      expect(toolPartText(retained[2]!)).toMatch(/^between\n.+\n.+\.webp\nafter$/u);
      expect(result.structuredOutput).toEqual({ answer: 42 });
      expect(result.resources).toContainEqual(resource);
      const error = await tools[1]!.execute({}, context);
      expect(error).toMatchObject({
        content: [inline, text("tool rejected"), inline],
        status: "error",
      });
      await rejects(tools[2]!.execute({}, context), { message: /upstream unavailable/u });
      expect(methods.filter((method) => method === "tools/call")).toHaveLength(3);
    } finally {
      await pool.close();
      await server.stop(true);
    }
  },
);
const image = {
    data: "UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAUAmJaQAA3AA/vz0AAA=",
    mimeType: "image/webp",
    type: "image",
  },
  largeBytes = await new Bun.Image(Buffer.from(image.data, "base64")).resize(2, 2).webp().bytes(),
  large = { ...image, data: largeBytes.toBase64() },
  inline = {
    mimeType: image.mimeType,
    src: `data:image/webp;base64,${image.data}`,
    type: "image" as const,
  },
  largeInline = { ...inline, src: `data:image/webp;base64,${large.data}` },
  text = (value: string) => ({ text: value, type: "text" as const }),
  failure = [image, text("tool rejected"), image],
  blocks = [text("before"), image, text("between"), large, text("after")],
  resource = {
    resource: { mimeType: "text/plain", text: "resource", uri: "file:///result.txt" },
    type: "resource",
  },
  requestSchema = z.object({
    id: z.union([z.string(), z.number()]).optional(),
    method: z.string(),
    params: z.record(z.string(), z.unknown()).optional(),
  });
function responseFor(era: "modern" | "legacy", request: z.infer<typeof requestSchema>) {
  const serverInfo = { name: "roundtrip", version: "1" },
    capabilities = { tools: {} };
  if (request.method === "server/discover") {
    if (era === "legacy") {
      return { error: { code: -32_601, message: "Method not found" } };
    }
    const metadata = { "io.modelcontextprotocol/serverInfo": serverInfo };
    return {
      result: {
        _meta: metadata,
        capabilities,
        resultType: "complete",
        supportedVersions: ["2026-07-28"],
      },
    };
  }
  if (request.method === "initialize") {
    const protocolVersion = request.params?.["protocolVersion"];
    return { result: { capabilities, protocolVersion, serverInfo } };
  }
  const completion =
    era === "modern" ? { cacheScope: "private", resultType: "complete", ttlMs: 0 } : {};
  if (request.method === "tools/list") {
    const inputSchema = { properties: {}, type: "object" },
      tools = ["echo", "reject", "unavailable"].map((name) => ({ inputSchema, name }));
    return { result: { ...completion, tools } };
  }
  const outcome =
    request.params?.["name"] === "reject"
      ? { content: failure, isError: true }
      : { content: [...blocks, resource], structuredContent: { answer: 42 } };
  return { result: { ...completion, ...outcome } };
}
