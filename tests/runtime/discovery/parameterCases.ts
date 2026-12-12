import type { ModelToolDefinition } from "../../../src/infrastructure/mcp/tools/definitions";
type ParameterSchema = ModelToolDefinition["inputSchema"];
export function objectParameters(
  properties: NonNullable<ParameterSchema["properties"]>,
  required = Object.keys(properties),
): ParameterSchema {
  return { additionalProperties: false, properties, required, type: "object" };
}
const text = { type: "string" } as const,
  closed = objectParameters({ text }),
  recursive = objectParameters({ child: { anyOf: [{ $ref: "#" }, { type: "null" }] } });
type Provider = "openai" | "anthropic" | "gemini";
const all: Provider[] = ["openai", "anthropic", "gemini"];
function parameter(name: string, schema: ParameterSchema, eligible: Provider[] = []) {
  return { eligible, name, schema };
}
export const parameterCases = [
  parameter("closed", closed, all),
  parameter("empty", objectParameters({}), all),
  parameter("optional", objectParameters({ text }, []), ["anthropic", "gemini"]),
  parameter("open", { properties: { text }, type: "object" }, ["gemini"]),
  parameter("nested_optional", objectParameters({ child: objectParameters({ text }, []) }), [
    "anthropic",
    "gemini",
  ]),
  parameter(
    "open_array_item",
    objectParameters({ list: { items: { type: "object" }, type: "array" } }),
    ["gemini"],
  ),
  parameter("number_bounds", objectParameters({ number: { minimum: 1, type: "number" } }), [
    "openai",
    "gemini",
  ]),
  parameter("string_length", objectParameters({ text: { minLength: 1, type: "string" } }), [
    "openai",
  ]),
  parameter(
    "array_count",
    objectParameters({ list: { items: text, minItems: 2, type: "array" } }),
    ["openai", "gemini"],
  ),
  parameter("nullable", objectParameters({ text: { type: ["string", "null"] } }), all),
  parameter("exclusive_union", objectParameters({ text: { oneOf: [text, { type: "null" }] } })),
  parameter("intersection", objectParameters({ text: { allOf: [text] } }), ["anthropic"]),
  parameter(
    "reference",
    { ...objectParameters({ text: { $ref: "#/$defs/a~1~0" } }), $defs: { "a/~": text } },
    all,
  ),
  parameter("recursive", recursive, ["openai"]),
  parameter("missing_reference", objectParameters({ text: { $ref: "#/$defs/missing" } })),
  parameter(
    "external_reference",
    objectParameters({ text: { $ref: "https://example.invalid/schema" } }),
  ),
  parameter("unconstrained", objectParameters({ text: {} })),
  parameter("negation", objectParameters({ text: { not: text, type: "string" } })),
  parameter(
    "literal_pattern",
    objectParameters({ text: { pattern: String.raw`\(?=`, type: "string" } }),
    ["openai", "anthropic"],
  ),
];
function nestedParameters(depth: number) {
  let schema = closed;
  for (let i = 1; i < depth; i += 1) {
    schema = objectParameters({ child: schema });
  }
  return schema;
}
function propertyBudget(count: number) {
  return objectParameters(
    Object.fromEntries(Array.from({ length: count }, (_, i) => [`p${i}`, text])),
  );
}
function enumBudget(count: number, width = 1) {
  return objectParameters({
    choice: {
      enum: Array.from({ length: count }, (_, i) => String(i).padStart(width, "0")),
      type: "string",
    },
  });
}
function stringBudget(length: number) {
  return objectParameters({ ["s".repeat(length)]: text });
}
export const schemaBoundaries = [
  { name: "nesting", schemas: [nestedParameters(10), nestedParameters(11)] },
  { name: "properties", schemas: [propertyBudget(5000), propertyBudget(5001)] },
  { name: "enums", schemas: [enumBudget(1000), enumBudget(1001)] },
  { name: "strings", schemas: [stringBudget(120_000), stringBudget(120_001)] },
  { name: "large_enum", schemas: [enumBudget(251, 59), enumBudget(251, 60)] },
];
