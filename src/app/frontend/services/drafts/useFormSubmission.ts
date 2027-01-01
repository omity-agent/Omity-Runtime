import type { SubmitEvent } from "react";

import { reportPromiseErrors } from "../errors";
import { useLiveState } from "./liveState";

export function usePendingAction(action: () => Promise<void>) {
  const [pending, state] = useLiveState(() => false);
  async function run() {
    if (state.read()) return;
    state.set(true);
    try {
      await action();
    } finally {
      state.set(false);
    }
  }
  return { pending, start: () => reportPromiseErrors(run()) };
}

export function useFormSubmission(ready: boolean, send: () => Promise<void>) {
  const { pending: submitting, start } = usePendingAction(send),
    handleSubmit = () => {
      if (ready) start();
    };
  return {
    handleSubmit,
    handleFormSubmit: (event: SubmitEvent<HTMLFormElement>) => {
      event.preventDefault();
      handleSubmit();
    },
    submitDisabled: submitting || !ready,
    submitting,
  };
}
