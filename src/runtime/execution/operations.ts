import type { Operation } from "../../domain/execution/workflow/dispatch";
import type { HostContext } from "../context";
import { createStreamLogState, discardActiveStream } from "../stream";
import { recordHookToolStarted, recordToolStarted } from "../stream/invocations";
import { recordModelStreamPart } from "../stream/model";
import { TextStreamWriter } from "../stream/textWriter";

export async function performOperation(ctx: HostContext, inputId: number, operation: Operation) {
  using execution = ctx.notifications.startOperation(ctx.controller.signal);
  const { signal } = execution,
    after = ctx.db.transcriptRevision(ctx.sessionId);
  try {
    signal.throwIfAborted();
    const result = await operation(
      {
        async model(messages) {
          const state = createStreamLogState();
          using writer = new TextStreamWriter(ctx, signal);
          const response = await ctx.agent.requestModel(
            messages,
            writer.signal,
            () => state.activity.waiting(ctx),
            (event) => {
              if (event.replacePrevious) {
                writer.flush();
                discardActiveStream(ctx, state, inputId, after);
              }
              recordModelStreamPart(ctx, inputId, event, state, writer);
            },
          );
          writer.flush();
          return response;
        },
        startTools: (calls) => recordToolStarted(ctx, inputId, calls),
        startHook: (call) => recordHookToolStarted(ctx, inputId, call),
        toolActivity: () => ctx.observer?.activity?.(ctx.sessionId, "tool"),
        invoke: (call, parent) => ctx.agent.invokeTool(call, parent),
      },
      signal,
    );
    signal.throwIfAborted();
    return result;
  } catch (error) {
    ctx.db.discardStreamSegment(inputId, after);
    if (!execution.interrupted()) throw error;
    return undefined;
  }
}
