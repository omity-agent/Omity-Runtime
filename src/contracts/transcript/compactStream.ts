import type { TFunction } from "i18next";

import type { StreamEvent } from "../../domain/execution/streamEvent";

export function compactStream(
  deltas: readonly StreamEvent[],
  t: TFunction<"diagnostics">,
  previous: readonly StreamEvent[] = [],
) {
  const result: StreamEvent[] = [],
    positions = new Map<string, Map<string, number>>();
  function append(event: StreamEvent) {
    if (event.kind === "user_appended") positions.clear();
    if (
      event.kind === "tool_started" ||
      event.kind === "tool_finished" ||
      event.kind === "user_appended"
    ) {
      result.push(event);
      return;
    }
    const parts = positions.getOrInsertComputed(event.messageId, () => new Map<string, number>()),
      index = parts.getOrInsert(event.partId, result.length),
      first = result[index];
    if (!first) {
      result.push(event);
    } else if (first.kind === "tool_call_delta" && event.kind === "tool_call_delta") {
      const a = first.value,
        b = event.value;
      if (a.index !== b.index) throw new Error(t("transcript.streamPartIndexChanged"));
      result[index] = {
        ...first,
        value: {
          index: a.index,
          inputComplete: a.inputComplete ?? b.inputComplete,
          idDelta: (a.idDelta ?? "") + (b.idDelta ?? ""),
          nameDelta: (a.nameDelta ?? "") + (b.nameDelta ?? ""),
          argumentsText:
            b.argumentsText ??
            (a.argumentsText ?? a.argumentsDelta ?? "") + (b.argumentsDelta ?? ""),
          freeform: a.freeform ?? b.freeform,
          providerExecuted: a.providerExecuted ?? b.providerExecuted,
        },
      };
    } else if (
      first.kind === event.kind &&
      event.kind !== "tool_call_delta" &&
      first.kind !== "tool_call_delta"
    ) {
      result[index] = { ...first, value: first.value + event.value };
    } else {
      throw new Error(t("transcript.streamPartTypeChanged", { partId: event.partId }));
    }
  }
  for (const event of previous) append(event);
  for (const event of deltas) append(event);
  return result;
}
