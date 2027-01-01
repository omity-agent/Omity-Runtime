import { DomainError } from "../../../failures/domain";
import { localize } from "../../../i18n/server";
import type { AssistantMessage } from "../../conversation/messages";
import type { QueuedInput } from "../../session/control";
import { type RunCursor, runCursorSchema } from "../cursor";
import type { Transition } from "./transitions";

export interface BranchContinuation {
  next: RunCursor;
  pending: string[];
}
interface ForkAnchor {
  before: RunCursor | null;
  after: RunCursor | null;
  end: number | null;
  hostedComplete: boolean;
}
export function userAnchor(): ForkAnchor {
  return { before: { kind: "model" }, after: null, end: null, hostedComplete: true };
}
function requestAnchor(
  response: AssistantMessage,
  next: RunCursor,
  position: number,
): ForkAnchor | undefined {
  const local = next.kind === "tools" || next.kind === "hook",
    hosted = response.content.filter((part) => part.type === "tool-call" && part.providerExecuted);
  if (!local && !hosted.length) return undefined;
  const results = new Set(
      response.content.flatMap((part) => (part.type === "tool-result" ? [part.toolCallId] : [])),
    ),
    ready = hosted.every((part) => part.type === "tool-call" && results.has(part.toolCallId));
  return {
    before: local ? next : null,
    after: !local && ready ? next : null,
    end: !local && ready ? position + 1 : null,
    hostedComplete: ready,
  };
}

export function projectTransition(
  { next, messages = [], completedRequestId }: Transition,
  start: number,
) {
  const end = start + messages.length;
  return {
    entries: messages.map((message, offset) => {
      const position = start + offset;
      return {
        position,
        message,
        anchor: message.role === "assistant" ? requestAnchor(message, next, position) : undefined,
        child:
          message.role === "tool" && message.subagent
            ? { callId: message.toolCallId, point: message.subagent }
            : undefined,
      };
    }),
    close: completedRequestId ? { sourceId: completedRequestId, end, after: next } : undefined,
    reply: next.kind === "done" ? { reply: next.reply, end } : undefined,
  };
}

export function forkAtMessage(
  side: "before" | "after",
  position: number,
  draft: string | null,
  anchor: (ForkAnchor & { usage: { hookId: string; usedCount: number }[] }) | null,
) {
  if (!anchor || (draft !== null && side !== "before") || (side === "before" && !anchor.before)) {
    throw new DomainError("FORK_POINT_INVALID", localize("application:fork.invalidTarget"));
  }
  const end = side === "before" ? position + Number(draft === null) : anchor.end;
  if (end === null)
    throw new DomainError("FORK_POINT_INVALID", localize("application:fork.batchIncomplete"));
  return {
    usage: anchor.usage,
    content: draft ?? "",
    end,
    next: runCursorSchema.parse(anchor[side]),
    pending: [],
  };
}

export function forkAtInput(
  pending: QueuedInput[],
  index: number,
  cursor?: RunCursor,
): BranchContinuation {
  return {
    next: cursor && cursor.kind !== "done" ? cursor : { kind: "model" },
    pending: pending.slice(0, index).map((item) => item.content),
  };
}

export function collectOutcomes(ids: Set<string>, cursor: RunCursor) {
  if ("plan" in cursor && cursor.plan.kind === "tools") ids.add(cursor.plan.modelId);
  for (const id of cursor.outputs ?? []) ids.add(id);
}
