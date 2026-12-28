import { type ConversationMessage } from "../agent/messages/conversation";
export interface ReasoningStreamState {
  hasText: boolean;
  itemId?: string;
  lastCharacter: string;

  pendingAsterisks: string;
  trailingNewlines: number;
}
export function messageReasoning(message: ConversationMessage) {
  if (message.role !== "assistant") {
    return "";
  }
  const state = createReasoningStreamState();
  let text = "";
  for (const [index, part] of message.content.entries()) {
    if (part.type === "reasoning") {
      text += appendReasoningDelta(index.toString(), part.text, state);
    }
  }
  return text + flushReasoning(state);
}
export function createReasoningStreamState(): ReasoningStreamState {
  return {
    hasText: false,
    lastCharacter: "",
    pendingAsterisks: "",
    trailingNewlines: 0,
  };
}
export function appendReasoningDelta(id: string, text: string, state: ReasoningStreamState) {
  const changed = id !== state.itemId;

  state.itemId = id;
  const prefix =
    state.hasText && changed
      ? flushReasoning(state) + missingNewlines(state.trailingNewlines, leadingNewlines(text))
      : "";
  updateStreamTail(state, prefix);
  return prefix + appendReasoningText(text, state);
}
function appendReasoningText(text: string, state: ReasoningStreamState) {
  const combined = state.pendingAsterisks + text,
    pending = /\**$/.exec(combined)?.[0] ?? "",
    complete = combined.slice(0, combined.length - pending.length);
  state.pendingAsterisks = pending;
  const context = state.lastCharacter + complete,
    normalized = context
      .replaceAll(/(?<character>\S)\*{4}(?=\S)/g, "$<character>**\n\n**")
      .slice(state.lastCharacter.length);
  updateStreamTail(state, normalized);
  return normalized;
}
export function flushReasoning(state: ReasoningStreamState) {
  const pending = state.pendingAsterisks;
  state.pendingAsterisks = "";
  updateStreamTail(state, pending);
  return pending;
}
function missingNewlines(trailing: number, leading: number) {
  return "\n".repeat(Math.max(0, 1 - trailing - leading));
}
function leadingNewlines(value: string) {
  return /^\n*/.exec(value)?.[0].length ?? 0;
}
function updatedTrailingNewlines(previous: number, appended: string) {
  const trailing = /\n*$/.exec(appended)?.[0].length ?? 0;
  return trailing === appended.length ? previous + trailing : trailing;
}
function updateStreamTail(state: ReasoningStreamState, appended: string) {
  if (!appended) {
    return;
  }
  state.hasText = true;
  state.lastCharacter = appended.at(-1) ?? state.lastCharacter;
  state.trailingNewlines = updatedTrailingNewlines(state.trailingNewlines, appended);
}
