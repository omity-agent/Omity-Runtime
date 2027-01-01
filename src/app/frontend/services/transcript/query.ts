import { AsyncQueuer } from "@tanstack/pacer/async-queuer";
import {
  focusManager,
  type QueryClient,
  skipToken,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";

import { uiBehavior } from "../../presentation/preferences";
import { contentEvents, loadTranscript } from "../client";
import { reportError } from "../errors";
import { readContentSyncEvent, readTranscriptEvent } from "../events/data";
import { subscribeEvents } from "../events/subscription";
import { onNextFrame } from "../scheduling/onNextFrame";
import { emptyTranscriptData, TranscriptBuffer, type TranscriptData } from "./buffer";
export const transcriptKey = (sessionId: string) => ["transcript", sessionId] as const;
export function useSessionTranscript<T>(
  sessionId: string,
  snapshotThrottleMs: number,
  select: (data: TranscriptData) => T,
  enabled = true,
) {
  const queryClient = useQueryClient(),
    { data } = useQuery({
      queryFn: skipToken,
      queryKey: transcriptKey(sessionId),
      select,
    });
  useEffect(
    () => (enabled ? followTranscript(queryClient, sessionId, snapshotThrottleMs) : undefined),
    [enabled, queryClient, sessionId, snapshotThrottleMs],
  );
  return data ?? select(emptyTranscriptData);
}
export function latestUsage(view: TranscriptData["view"]) {
  return view.findLast((item) => item.usage !== undefined)?.usage ?? null;
}
function selectUsage(data: TranscriptData) {
  return latestUsage(data.view);
}
export function useTranscriptUsage(sessionId: string) {
  const { data } = useQuery({
    queryKey: transcriptKey(sessionId),
    queryFn: skipToken,
    select: selectUsage,
  });
  return data ?? null;
}
function followTranscript(queryClient: QueryClient, sessionId: string, waitMs: number) {
  const key = transcriptKey(sessionId),
    controller = new AbortController(),
    { signal } = controller,
    buffer = new TranscriptBuffer(),
    read = () => queryClient.getQueryData<TranscriptData>(key),
    snapshots = new AsyncQueuer<"snapshot">(
      async () => {
        const response = await loadTranscript(sessionId, signal, read()?.transcriptRevision);
        if (!signal.aborted) {
          queryClient.setQueryData<TranscriptData>(key, (current) =>
            buffer.reconcile(current, response),
          );
        }
      },
      {
        asyncRetryerOptions: {
          backoff: "exponential",
          baseWait: Math.max(waitMs, uiBehavior.transcriptRetry.minimumWaitMs),
          maxAttempts: uiBehavior.transcriptRetry.maxAttempts,
          maxWait: uiBehavior.transcriptRetry.maxWaitMs,
        },
        concurrency: 1,
        maxSize: 1,
        onError: (error) => {
          if (!signal.aborted) {
            reportError(error);
          }
        },
        wait: () => (signal.aborted ? 0 : waitMs),
      },
    ),
    requestSnapshot = () => {
      if (!snapshots.store.state.isFull) {
        snapshots.addItem("snapshot");
      }
    },
    frame = onNextFrame(() => {
      const current = read(),
        next = buffer.reconcile(current);
      if (next !== current) {
        queryClient.setQueryData(key, next);
      }
      if (buffer.needsSnapshot(next)) {
        requestSnapshot();
      }
    }),
    disconnect = subscribeEvents(contentEvents(sessionId), {
      delta(event) {
        buffer.receive(readTranscriptEvent(event));
        frame.schedule();
      },
      sync(event) {
        buffer.expectRevision(readContentSyncEvent(event).transcriptRevision);
        frame.schedule();
      },
    }),
    unfollowFocus = focusManager.subscribe((focused) => {
      if (focused) {
        requestSnapshot();
      }
    });
  requestSnapshot();
  return () => {
    disconnect();
    unfollowFocus();
    frame.cancel();
    controller.abort();
    snapshots.stop();
    snapshots.clear();
    snapshots.abort();
  };
}
