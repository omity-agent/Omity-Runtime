import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";

import type { ControlCommand } from "../../../domain/session/control";
import { type Navigation, sessionPage } from "../route";
import { deleteSession, setControl, setSessionProfile } from "./client";
import { sessionDirectory } from "./events/sessionDirectory";
import { type Submission, submitMessage } from "./transcript/submissions";

export function useProfileChange(sessionId: string) {
  const client = useQueryClient(),
    mutationKey = ["profile", sessionId],
    pending = useIsMutating({ mutationKey }) > 0,
    { mutateAsync } = useMutation({
      mutationKey,
      retry: false,
      mutationFn: async (profile?: string) => {
        const result = await setSessionProfile(sessionId, profile);
        sessionDirectory(client).apply(result);
      },
    });
  return {
    pending,
    change: async (profile?: string) => {
      if (!client.isMutating({ mutationKey })) await mutateAsync(profile);
    },
  };
}

export function useSessionActions(sessionId: string, { captureNavigation, navigate }: Navigation) {
  const client = useQueryClient(),
    mutationKey = ["delete", sessionId],
    deleting = useIsMutating({ mutationKey }) > 0,
    { mutateAsync } = useMutation({
      mutationKey,
      retry: false,
      mutationFn: async () => {
        const deletion = await deleteSession(sessionId);
        sessionDirectory(client).apply(deletion);
      },
    });
  return {
    busy: deleting,
    control: async (value: ControlCommand) => {
      await setControl(sessionId, value);
    },
    send: (submission: Submission) => submitMessage(client, sessionId, submission),
    remove: async () => {
      if (client.isMutating({ mutationKey })) return;
      const canNavigate = captureNavigation(sessionPage(sessionId));
      await mutateAsync();
      if (canNavigate()) navigate({ kind: "new" });
    },
  };
}
