import { expect, test } from "bun:test";

import { aiModelTools } from "../../../src/infrastructure/model/tools";
import { partialObject } from "../../support/asymmetric";
import { geminiApis, geminiWire } from "../gemini/endpointFixture";
import { expectCaptured } from "../support/modelEndpoint";
import { objectParameters, parameterCases, schemaBoundaries } from "./parameterCases";
import { wireModel } from "./wireFixtures";
function toolDefinition({
  name,
  schema,
}: Pick<(typeof parameterCases)[number], "name" | "schema">) {
  return { description: name, freeform: false, inputSchema: schema, name };
}
test("Messages disables strict for unsupported regular-expression features", async () => {
  await using wire = wireModel("messages");
  const definitions = ["a(?=b)", "(?<=a)b", String.raw`(a)\1`, String.raw`\bword\b`].map(
    (pattern, index) =>
      toolDefinition({
        name: `pattern_${index}`,
        schema: objectParameters({ text: { pattern, type: "string" } }),
      }),
  );
  await expectCaptured(wire.requestModel(aiModelTools(definitions, "messages")));
  expect(wire.requests[0]?.body["tools"]).toMatchObject(
    Array.from({ length: 4 }, () => ({ strict: false })),
  );
});
test.each(["completions", "responses", "messages"] as const)(
  "%s enables strict only for eligible schemas without rewriting parameters",
  async (api) => {
    await using wire = wireModel(api);
    const definitions = parameterCases.map(toolDefinition),
      before = JSON.stringify(definitions);
    await expectCaptured(wire.requestModel(aiModelTools(definitions, api)));
    expect(wire.requests).toHaveLength(1);
    expect(wire.requests[0]?.body["tools"]).toEqual(
      parameterCases.map(({ eligible, name, schema }) => {
        const definition = {
          description: name,
          name,
          strict: eligible.includes(api === "messages" ? "anthropic" : "openai"),
        };
        return api === "completions"
          ? { function: { ...definition, parameters: schema }, type: "function" }
          : partialObject({
              ...definition,
              [api === "messages" ? "input_schema" : "parameters"]: schema,
            });
      }),
    );
    expect(JSON.stringify(definitions)).toBe(before);
  },
);
test.each([...geminiApis])(
  "%s validates the complete tool group only when every schema is eligible",
  async (api) => {
    await using wire = geminiWire(api);
    for (const mixed of [false, true]) {
      const definitions = parameterCases
          .filter(({ eligible }) => mixed || eligible.includes("gemini"))
          .map(toolDefinition),
        tools = aiModelTools(definitions, api);
      expect(Object.values(tools).every((tool) => tool.strict === !mixed)).toBe(true);
      await expectCaptured(wire.requestModel(tools, "Use a tool"));
      const body = wire.requests.at(-1)?.body;
      expect(body).toMatchObject(
        api === "interactions"
          ? { generation_config: { tool_choice: mixed ? "auto" : "validated" } }
          : { toolConfig: { functionCallingConfig: { mode: mixed ? "AUTO" : "VALIDATED" } } },
      );
    }
    expect(wire.requests).toHaveLength(2);
  },
);
test.each(schemaBoundaries)("Responses checks the strict $name boundary", async ({ schemas }) => {
  await using wire = wireModel("responses");
  const definitions = schemas.map((schema, index) =>
    toolDefinition({ name: `boundary_${index}`, schema }),
  );
  await expectCaptured(wire.requestModel(aiModelTools(definitions, "responses")));
  expect(wire.requests[0]?.body["tools"]).toMatchObject([{ strict: true }, { strict: false }]);
});
