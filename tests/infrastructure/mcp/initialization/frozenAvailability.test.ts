import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";

import { Logger } from "../../../../src/infrastructure/logging/logger";
import { loadMcp, loadSessionMcp } from "../../../../src/infrastructure/mcp/tools/catalog";
import { snapshotMcpTools } from "../../../../src/infrastructure/mcp/tools/sessionTools";
import { createTestDirectory } from "../../../support/artifacts";
import { fixtureTools } from "../../../support/builtins";
import { testProfiles, writeFixtureYaml } from "../../../support/configuration";
import { ping } from "./isolatedCatalog";
const serverScript = join(import.meta.dir, "../../../app/http/preferences/argumentServer.ts");
function server(name: string) {
  return { args: [serverScript, name], command: process.execPath };
}
function catalogFixture() {
  const root = createTestDirectory("frozen-catalog"),
    logger = new Logger("error", true),
    { context, profileDirectory } = testProfiles(root),
    configure = (value: unknown) => writeFixtureYaml(profileDirectory, "toolbox", value),
    load = (serverOverrides?: Record<string, boolean>) =>
      loadMcp(root, logger, context, { serverOverrides }),
    restore = (snapshot: ReturnType<typeof snapshotMcpTools>) =>
      loadSessionMcp(logger, context, snapshot);
  async function freeze(overrides?: Record<string, boolean>) {
    const initial = await load(overrides);
    try {
      return snapshotMcpTools(initial, { cwd: root, session: root }, overrides);
    } finally {
      await initial.close();
    }
  }
  async function check(
    snapshot: Awaited<ReturnType<typeof freeze>>,
    active: string,
    name: string,
    input: string,
  ) {
    const restored = await restore(snapshot);
    try {
      expect(Object.keys(restored.configuration.mcpServers)).toEqual([active]);
      expect(restored.tools.map((t) => t.name)).toEqual(snapshot.tools.map((t) => t.name));
      const tool = restored.tools.find((t) => t.name === name)!;
      expect(await ping(tool, input)).toContain(input);
      return { deferred: tool.deferLoading, freeform: restored.freeformToolParameters.has(name) };
    } finally {
      await restored.close();
    }
  }
  return {
    configure,
    freeze,
    load,
    restore,
    check,
    [Symbol.dispose]() {
      rmSync(root, { force: true, recursive: true });
    },
  };
}
test.each([true, false])(
  "session tools remain callable after configuration disables them (server prefix: %s)",
  async (prefix) => {
    using fixture = catalogFixture();
    const active = {
        ...server("original"),
        defer_loading: prefix,
        enabled: true,
        freeformToolInputs: prefix ? [] : ["original"],
        prefixToolNameWithServerName: prefix,
      },
      { choice, update_title } = fixtureTools,
      configuration = {
        mcpServers: { active },
        toolNameOverrides: { [prefix ? "active__original" : "original"]: "frozen_tool" },
        toolboxes: { choice, update_title: { ...update_title, enabled: false } },
      };
    fixture.configure(configuration);
    const snapshot = await fixture.freeze(),
      disabled = { ...active, defer_loading: false, enabled: false };
    fixture.configure({
      ...configuration,
      mcpServers: { active: disabled },
      toolboxes: { choice: { ...choice, enabled: false }, update_title },
    });
    const fresh = await fixture.load();
    try {
      expect(Object.keys(fresh.configuration.mcpServers)).toEqual([]);
      expect(fresh.tools.map((t) => t.name)).toEqual([update_title.name]);
    } finally {
      await fresh.close();
    }
    const result = await fixture.check(snapshot, "active", "frozen_tool", "after restart");
    expect(result).toEqual({ deferred: prefix, freeform: !prefix });
    fixture.configure({
      ...configuration,
      mcpServers: { active: { ...active, ...server("replacement"), enabled: false } },
    });
    await rejects(fixture.restore(snapshot), (error: unknown) => {
      const failure = {
        error: { message: "会话冻结的 MCP 工具不存在：frozen_tool" },
        stage: "customization",
      };
      expect(error).toMatchObject({ code: "MCP_LOAD_FAILED", details: { failures: [failure] } });
      return true;
    });
  },
  15_000,
);
test("session server selections override changed configuration activation flags", async () => {
  using fixture = catalogFixture();
  const configure = (enabled: boolean) =>
    fixture.configure({
      mcpServers: {
        excluded: { command: "${OMITY_FROZEN_EXCLUDED_COMMAND}", enabled: !enabled },
        selected: { ...server("identity"), enabled },
      },
    });
  configure(true);
  const snapshot = await fixture.freeze({ excluded: false, selected: true });
  configure(false);
  await fixture.check(snapshot, "selected", "selected__identity", "selected session");
}, 15_000);
