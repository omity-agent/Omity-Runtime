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
  optional = objectParameters({ text }, []);
type Provider = "openai" | "anthropic" | "gemini";
const all: Provider[] = ["openai", "anthropic", "gemini"];
function parameter(name: string, schema: ParameterSchema, eligible: Provider[] = []) {
  return { eligible, name, schema };
}
function field(name: string, schema: ParameterSchema, eligible?: Provider[]) {
  return parameter(name, objectParameters({ text: schema }), eligible);
}
const array = (items: ParameterSchema, minItems?: number) =>
    objectParameters({ list: { items, type: "array", ...(minItems ? { minItems } : {}) } }),
  recursive = objectParameters({ child: { anyOf: [{ $ref: "#" }, { type: "null" }] } }),
  reference = { ...objectParameters({ text: { $ref: "#/$defs/a~1~0" } }), $defs: { "a/~": text } };
export const parameterCases = [
  parameter("closed", closed, all),
  parameter("empty", objectParameters({}), all),
  parameter("optional", optional, ["anthropic", "gemini"]),
  parameter("open", { properties: { text }, type: "object" }, ["gemini"]),
  parameter("nested_optional", objectParameters({ child: optional }), ["anthropic", "gemini"]),
  parameter("open_array_item", array({ type: "object" }), ["gemini"]),
  parameter("number_bounds", objectParameters({ number: { minimum: 1, type: "number" } }), [
    "openai",
    "gemini",
  ]),
  field("string_length", { ...text, minLength: 1 }, ["openai"]),
  parameter("array_count", array(text, 2), ["openai", "gemini"]),
  field("nullable", { type: ["string", "null"] }, all),
  field("exclusive_union", { oneOf: [text, { type: "null" }] }),
  field("intersection", { allOf: [text] }, ["anthropic"]),
  parameter("reference", reference, all),
  parameter("recursive", recursive, ["openai"]),
  field("missing_reference", { $ref: "#/$defs/missing" }),
  field("external_reference", { $ref: "https://example.invalid/schema" }),
  field("unconstrained", {}),
  field("negation", { ...text, not: text }),
  field("literal_pattern", { ...text, pattern: String.raw`\(?=` }, ["openai", "anthropic"]),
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
