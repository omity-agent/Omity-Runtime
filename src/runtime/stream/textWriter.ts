import { Batcher } from "@tanstack/pacer/batcher";
import { z } from "zod";

import transcript from "#settings/runtime/transcript.yaml";

import type { TextStreamEventDraft } from "../../domain/execution/streamEvent";
import type { HostContext } from "../context";
const { stream } = z
  .object({
    stream: z.object({
      batchSize: z.number().int().positive(),
      maxWaitMs: z.number().int().positive(),
    }),
  })
  .parse(transcript);
export class TextStreamWriter implements Disposable {
  private readonly batch: Batcher<TextStreamEventDraft>;
  private firstQueuedAt = 0;
  readonly signal: AbortSignal;
  constructor({ db, sessionId }: Pick<HostContext, "db" | "sessionId">, signal: AbortSignal) {
    const failed = new AbortController();
    this.signal = AbortSignal.any([signal, failed.signal]);
    this.batch = new Batcher<TextStreamEventDraft>(
      (drafts) => {
        if (this.signal.aborted) {
          return;
        }
        try {
          db.appendStreams(sessionId, coalesce(drafts));
        } catch (error) {
          failed.abort(error);
        }
      },
      {
        maxSize: stream.batchSize,
        wait: () => Math.max(0, this.firstQueuedAt + stream.maxWaitMs - performance.now()),
      },
    );
  }
  add(event: TextStreamEventDraft) {
    if (!event.value || this.signal.aborted) {
      return;
    }
    if (this.batch.store.state.isEmpty) {
      this.firstQueuedAt = performance.now();
    }
    this.batch.addItem(event);
    this.signal.throwIfAborted();
  }
  flush() {
    this.batch.flush();
    this.signal.throwIfAborted();
  }
  [Symbol.dispose]() {
    this.batch.cancel();
  }
}
function coalesce(drafts: TextStreamEventDraft[]) {
  const events: TextStreamEventDraft[] = [];
  for (const draft of drafts) {
    const last = events.at(-1);
    if (last?.partId === draft.partId && last.kind === draft.kind) {
      last.value += draft.value;
    } else {
      events.push({ ...draft });
    }
  }
  return events;
}
