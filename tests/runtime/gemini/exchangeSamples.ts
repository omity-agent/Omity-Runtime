import { eventStream } from "../support/modelEndpoint";
import type { GeminiApi } from "./endpointFixture";
const generateUsage = {
    cachedContentTokenCount: 3,
    candidatesTokenCount: 5,
    promptTokenCount: 10,
    thoughtsTokenCount: 2,
    totalTokenCount: 17,
  },
  interactionUsage = {
    total_cached_tokens: 3,
    total_input_tokens: 10,
    total_output_tokens: 5,
    total_thought_tokens: 2,
    total_tokens: 17,
  };
function generatePart(part: Record<string, unknown>, finished = false) {
  const content = { parts: [part], role: "model" };
  return finished
    ? { candidates: [{ content, finishReason: "STOP" }], usageMetadata: generateUsage }
    : {
        candidates: [{ content }],
        modelVersion: "gemini-3-flash-preview",
        responseId: "gemini-response",
      };
}
function step(index: number, initial: Record<string, unknown>, deltas: Record<string, unknown>[]) {
  return [
    { event_type: "step.start", index, step: initial },
    ...deltas.map((delta) => ({ delta, event_type: "step.delta", index })),
    { event_type: "step.stop", index },
  ];
}
function complete(status: string) {
  return { event_type: "interaction.completed", interaction: { status, usage: interactionUsage } };
}
export function toolStream(api: GeminiApi) {
  const text = "Need a tool",
    call = { id: "echo-call", name: "echo" };
  if (api === "generate-content") {
    return eventStream([
      generatePart({ text, thought: true, thoughtSignature: "reasoning-signature" }),
      generatePart(
        { functionCall: { ...call, args: { text: "hello" } }, thoughtSignature: "tool-signature" },
        true,
      ),
    ]);
  }
  return eventStream([
    {
      event_type: "interaction.created",
      interaction: { model: "gemini-3-flash-preview", status: "in_progress" },
    },
    ...step(0, { type: "thought" }, [
      { content: { text, type: "text" }, type: "thought_summary" },
      { signature: "reasoning-signature", type: "thought_signature" },
    ]),
    ...step(1, { ...call, type: "function_call" }, [
      { arguments: '{"text":', type: "arguments_delta" },
      { arguments: '"hello"}', signature: "tool-signature", type: "arguments_delta" },
    ]),
    complete("requires_action"),
  ]);
}
export function replyStream(api: GeminiApi, text = "Finished") {
  return api === "generate-content"
    ? eventStream([generatePart({ text }, true)])
    : eventStream([
        { event_type: "interaction.created", interaction: { status: "in_progress" } },
        ...step(0, { content: [], type: "model_output" }, [{ text, type: "text" }]),
        complete("completed"),
      ]);
}
export function structuredReply(api: GeminiApi) {
  const text = '{"reply":"predicted"}';
  return Response.json(
    api === "generate-content"
      ? generatePart({ text }, true)
      : {
          status: "completed",
          steps: [{ content: [{ text, type: "text" }], type: "model_output" }],
          usage: interactionUsage,
        },
  );
}
