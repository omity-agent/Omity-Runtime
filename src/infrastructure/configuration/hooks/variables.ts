import { isPlainObject as isRecord } from "es-toolkit";
import { z } from "zod";

import type { HookToolOutput } from "../../../domain/execution/hookOutputs";
import type { HookRule } from "../../../domain/settings/hookPolicy";
import { localize } from "../../../i18n/server";
import { formatPlaceholder, resolvePlaceholders } from "../placeholders";
interface HookVariables {
  cwd: string;
  temp?: string;
  toolOutputs: readonly HookToolOutput[];
}
const outputVariablePrefix = "toolOutputs.",
  outputReference = z.tuple(
    [
      z.enum(["fromEnd", "fromStart"]),
      z.string().regex(/^[1-9]\d*$/u),
      z.enum(["output", "structuredOutput"]),
    ],
    z.string().min(1),
  );
export function resolveHookInput(
  { id, input }: Pick<HookRule, "id" | "input">,
  variables: HookVariables,
) {
  return resolvePlaceholders(input, {
    dynamic: (name) => hookVariableValue(name, variables.toolOutputs),
    session: variables,
    source: localize("hooks:variables.inputLabel", { hookId: id }),
  });
}
export function isHookOutputVariable(name: string) {
  return parseOutputReference(name) !== undefined;
}
function parseOutputReference(name: string) {
  if (!name.startsWith(outputVariablePrefix)) {
    return undefined;
  }
  const variable = formatPlaceholder(name),
    result = outputReference.safeParse(name.slice(outputVariablePrefix.length).split("."));
  if (!result.success) {
    throw new Error(localize("hooks:variables.formatInvalid", { variable }));
  }
  const [order, ordinalText, field, ...path] = result.data,
    ordinal = Number(ordinalText);
  if (!Number.isSafeInteger(ordinal)) {
    throw new TypeError(localize("hooks:variables.indexInvalid", { variable }));
  }
  return { field, order, ordinal, path, variable };
}
function hookVariableValue(name: string, outputs: readonly HookToolOutput[]) {
  const reference = parseOutputReference(name);
  if (!reference) {
    return { matched: false };
  }
  const { field, order, ordinal, path, variable } = reference,
    index = order === "fromStart" ? ordinal - 1 : outputs.length - ordinal,
    output = Object.hasOwn(outputs, index) ? outputs[index] : undefined;
  if (!output) {
    throw new Error(
      localize("hooks:variables.indexOutOfRange", {
        outputCount: outputs.length.toString(),
        requestedIndex: ordinal.toString(),
        variable,
      }),
    );
  }
  if (!Object.hasOwn(output, field)) {
    throw new Error(
      field === "structuredOutput"
        ? localize("hooks:variables.structuredOutputMissing", { variable })
        : localize("hooks:variables.pathFieldMissing", { fieldName: field, variable }),
    );
  }
  return {
    matched: true,
    value: path.reduce<unknown>((value, key) => readField(value, key, variable), output[field]),
  };
}
function readField(value: unknown, fieldName: string, variable: string): unknown {
  const array = Array.isArray(value);
  if (array) {
    const index = Number(fieldName);
    if (/^\d+$/u.test(fieldName) && Number.isSafeInteger(index) && Object.hasOwn(value, index)) {
      return value[index];
    }
  } else if (isRecord(value) && Object.hasOwn(value, fieldName)) {
    return value[fieldName];
  }
  throw new Error(
    localize(array ? "hooks:variables.fieldMissing" : "hooks:variables.pathFieldMissing", {
      fieldName,
      variable,
    }),
  );
}
