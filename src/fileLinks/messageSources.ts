import { randomUUID } from "node:crypto";

import { AIMessage, type BaseMessage, ToolMessage } from "@langchain/core/messages";

import { localize } from "../i18n/server";
import { contentToText, toolPartText } from "../runtime/content";
import { messageReasoning } from "../runtime/reasoning";
import { freeformCallInput } from "../runtime/tools/arguments";
import { toolOutputParts } from "../runtime/tools/multimodal";
import { formatToolInput } from "./toolInput";
import type { FileLinkSurface } from "./types";
interface FileLinkSource {
  ownerId: string;
  surface: FileLinkSurface;
  text: string;
}
export function messageFileLinkSources(messages: BaseMessage[]) {
  return messages.flatMap(messageSources);
}
function messageSources(message: BaseMessage): FileLinkSource[] {
  message.id ??= randomUUID();
  if (ToolMessage.isInstance(message)) {
    return [
      {
        ownerId: message.tool_call_id,
        surface: "tool_output",
        text: toolOutputParts(message.content).map(toolPartText).join(""),
      },
    ];
  }
  const content = contentToText(message.content);
  return [
    ...(content ? [{ ownerId: message.id, surface: "content", text: content } as const] : []),
    ...(AIMessage.isInstance(message) ? aiSources(message) : []),
  ];
}
function aiSources(message: AIMessage): FileLinkSource[] {
  if (!message.id) {
    throw new Error(localize("errors:fileLinks.ownerIdMissing"));
  }
  const ownerId = message.id,
    reasoning = messageReasoning(message);
  return [
    ...(reasoning ? [{ ownerId, surface: "reasoning", text: reasoning } as const] : []),
    ...(message.tool_calls ?? []).map((call, index): FileLinkSource => ({
      ownerId: call.id ?? `tool-${index.toString()}`,
      surface: "tool_input",
      text: formatToolInput({ input: call.args, rawInput: freeformCallInput(call) }),
    })),
  ];
}
