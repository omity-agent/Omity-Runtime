import { stringify } from "yaml";

import { localize } from "../../i18n/server";
import type { ToolMessage } from "../conversation/messages";
import { outputParts, type ToolOutputSnapshot } from "../conversation/toolContent";
import { isContentBlockArray, unwrapToolContent } from "./blocks";
import { outputTokenCount, toolOutputParts } from "./multimodal";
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
  const seconds = Math.round(durationMs / 100) / 10,
    wholeSeconds = Math.round(durationMs / 1000);
  return seconds < 60
    ? localize("runtime:duration.seconds", {
        seconds: seconds.toString(),
      })
    : localize("runtime:duration.minutesSeconds", {
        minutes: Math.floor(wholeSeconds / 60).toString(),
        seconds: (wholeSeconds % 60).toString(),
      });
}
export function toolOutputSnapshot(message: ToolMessage): ToolOutputSnapshot {
  const parts = outputParts(message.content);
  return { outputTokens: message.largeOutputTokens ?? outputTokenCount(parts), parts };
}
