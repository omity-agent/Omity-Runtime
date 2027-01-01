import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";

import { loadPredictions, loadUserMessages, stateEvents } from "./client";
import { subscribeStateEvents } from "./events/reception";
import { predictionKey, sessionDirectory } from "./events/sessionDirectory";
const bootstrapKey = ["bootstrap"] as const,
  userMessagesKey = ["user-messages"] as const;
export type AppSettings = NonNullable<ReturnType<typeof useBootstrap>["data"]>;
const emptyMessages: readonly string[] = [];
export function useUserMessages() {
  const { data } = useQuery({
    queryFn: ({ signal }) => loadUserMessages(signal),
    queryKey: userMessagesKey,
    select: ({ messages }) => messages.map(({ content }) => content),
    staleTime: Infinity,
  });
  return data ?? emptyMessages;
}
export function usePredictions(sessionId?: string) {
  const { data, isFetching, isError } = useQuery({
    enabled: sessionId !== undefined,
    queryFn: ({ signal }) => loadPredictions(sessionId!, signal),
    queryKey: predictionKey(sessionId ?? ""),
  });
  return sessionId && !isFetching && !isError ? data?.predictions : undefined;
}
export function useBootstrap() {
  const queryClient = useQueryClient(),
    directory = sessionDirectory(queryClient),
    sessions = useSyncExternalStore(directory.subscribe, directory.list),
    { data } = useQuery({
      queryFn: ({ signal }) => directory.load(signal),
      queryKey: bootstrapKey,
    });
  useEffect(
    () =>
      subscribeStateEvents(stateEvents(), {
        deleted(change) {
          directory.apply(change);
        },
        session(change) {
          if (directory.apply(change)) {
            void queryClient.invalidateQueries({ queryKey: predictionKey(change.session.id) });
          }
        },
        sessions(snapshot) {
          directory.synchronize(snapshot);
          refreshUserMessages(queryClient);
        },
        userMessages: () => refreshUserMessages(queryClient),
      }),
    [directory, queryClient],
  );
  return { data, sessions };
}
function refreshUserMessages(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: userMessagesKey }, { cancelRefetch: false });
}
