import type { TextStreamPart, ToolSet } from "ai";
import { raceSignal } from "race-signal";

import { localize } from "../../../i18n/server";
import { ModelEmptyResponseError } from "../../../runtime/transientErrors";
import type { Settings } from "../../../types";
type Part = TextStreamPart<ToolSet>;
interface Attempt<T> {
  stream: AsyncIterable<Part>;
  finish: () => Promise<T>;
}
export async function raceModelStreams<T>(
  { maxConcurrentRequests, streamIdleTimeoutMs }: Settings["model"],
  signal: AbortSignal | undefined,
  start: (signal: AbortSignal) => Attempt<T>,
  write?: (part: Part, replacePrevious: boolean) => void | Promise<void>,
) {
  signal?.throwIfAborted();
  const active = new Set<AbortController>(),
    completed = Promise.withResolvers<T>();
  let leader: AbortController | undefined,
    timer: ReturnType<typeof setTimeout> | undefined,
    writing = Promise.resolve();
  launch();
  try {
    return await raceSignal(completed.promise, signal);
  } finally {
    clearTimeout(timer);
    for (const controller of active) {
      controller.abort();
    }
    active.clear();
    await writing;
  }
  function emit(part: Part, replace: boolean, owner: AbortSignal) {
    writing = writing.then(() => {
      if (owner.aborted) {
        return undefined;
      }
      return write?.(part, replace);
    });
    return writing;
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(launch, streamIdleTimeoutMs);
  }
  function launch() {
    if (signal?.aborted) {
      return;
    }
    if (active.size >= maxConcurrentRequests) {
      const oldest = active.values().next().value;
      if (oldest) {
        active.delete(oldest);
        oldest.abort();
      }
    }
    const controller = new AbortController();
    active.add(controller);
    schedule();
    void run(controller);
  }
  async function run(controller: AbortController) {
    const abortSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal,
      buffered: Part[] = [];
    try {
      const attempt = start(abortSignal);
      for await (const part of attempt.stream) {
        if (abortSignal.aborted) {
          return;
        }
        if (part.type === "error") {
          throw part.error;
        }
        if (hasModelContent(part)) {
          schedule();
          for (const other of active) {
            if (other !== controller) {
              active.delete(other);
              other.abort(new DOMException(localize("agent:model.otherRequestWon"), "AbortError"));
            }
          }
          if (leader !== controller) {
            let replace = leader !== undefined;
            leader = controller;
            for (const pending of buffered) {
              await emit(pending, replace, abortSignal);
              replace = false;
            }
            buffered.length = 0;
            await emit(part, replace, abortSignal);
            continue;
          }
        }
        if (leader === controller) {
          await emit(part, false, abortSignal);
        } else if (write) {
          buffered.push(part);
        }
      }
      if (abortSignal.aborted) {
        return;
      }
      if (leader !== controller) {
        throw new ModelEmptyResponseError();
      }
      const response = await attempt.finish();
      if (!abortSignal.aborted) {
        active.delete(controller);
        completed.resolve(response);
      }
    } catch (error) {
      if (active.delete(controller) && active.size === 0) {
        completed.reject(error);
      }
    }
  }
}
export function hasModelContent(part: TextStreamPart<ToolSet>) {
  switch (part.type) {
    case "file":
    case "reasoning-file":
    case "tool-call": {
      return true;
    }
    case "reasoning-delta":
    case "text-delta": {
      return part.text.length > 0;
    }
    case "tool-input-delta": {
      return part.delta.length > 0;
    }
    default: {
      return false;
    }
  }
}
