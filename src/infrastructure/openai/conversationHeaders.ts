export function conversationHeaders({
  promptCacheKey,
  sessionId,
  turnId,
}: {
  promptCacheKey: string;
  sessionId: string;
  turnId?: string;
}) {
  return {
    "session-id": promptCacheKey,
    "thread-id": sessionId,
    "x-client-request-id": sessionId,
    "x-codex-window-id": sessionId,
    ...(turnId
      ? {
          "x-codex-turn-metadata": JSON.stringify({
            session_id: sessionId,
            thread_id: sessionId,
            turn_id: turnId,
          }),
        }
      : {}),
  };
}
