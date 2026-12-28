import { stringify } from "yaml";

import type { ToolMessage } from "../../agent/messages/conversation";
import { localize } from "../../i18n/server";
import type { ToolOutputSnapshot } from "../../types";
import { isContentBlockArray, unwrapToolContent } from "./blocks";
import { outputTokenCount, toolOutputParts } from "./multimodal";
import { outputParts } from "./output";
export type { ToolOutputSnapshot } from "../../types";

function outputSnapshot(content: unknown, tokens?: number): ToolOutputSnapshot {
  const parts = toolOutputParts(content);
  return { outputTokens: tokens ?? outputTokenCount(parts), parts };
}
export function providerOutputSnapshot(value: unknown) {
  const content = unwrapToolContent(value);
  if (typeof content === "string" || isContentBlockArray(content)) {
    return outputSnapshot(content);
  }
  return outputSnapshot(stringify(value, { lineWidth: 0 }).replace(/\n$/u, ""));
}
export function cancellationText(durationMs?: number) {
  return durationMs === undefined
    ? localize("runtime:tool.cancelledBeforeStart")
    : localize("runtime:tool.cancelled", { duration: formatDuration(durationMs) });
}
function formatDuration(durationMs: number) {
  if (durationMs < 1) {
    return localize("runtime:duration.lessThanMillisecond");
  }
  if (durationMs < 1000) {
    return localize("runtime:duration.milliseconds", {
      milliseconds: Math.round(durationMs).toString(),
    });
  }
  const seconds = durationMs / 1000;
  return seconds < 60
    ? localize("runtime:duration.seconds", {
        seconds: Number(seconds.toFixed(1)).toString(),
      })
    : localize("runtime:duration.minutesSeconds", {
        minutes: Math.floor(seconds / 60).toString(),
        seconds: Math.round(seconds % 60).toString(),
      });
}
export function toolOutputSnapshot(message: ToolMessage): ToolOutputSnapshot {
  const parts = outputParts(message.content);
  return { outputTokens: message.largeOutputTokens ?? outputTokenCount(parts), parts };
}
