import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";

import { loadPredictions, loadUserMessages, stateEvents } from "./client";
import { subscribeStateEvents } from "./events/reception";
import { predictionKey, sessionDirectory } from "./events/sessionDirectory";

const bootstrapKey = ["bootstrap"] as const,
  userMessagesKey = ["user-messages"] as const;
export function useUserMessages() {
  return useQuery({
    queryFn: ({ signal }) => loadUserMessages(signal),
    queryKey: userMessagesKey,
    select: ({ messages }) => messages.map(({ content }) => content),
    staleTime: Infinity,
  });
}
export function usePredictions(sessionId: string | undefined, idle: boolean) {
  return useQuery({
    enabled: sessionId !== undefined && idle,
    queryFn: ({ signal }) => loadPredictions(sessionId!, signal),
    queryKey: predictionKey(sessionId ?? ""),
  });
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
