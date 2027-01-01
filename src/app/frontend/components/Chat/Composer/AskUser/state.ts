import { useState } from "react";

import type { SessionInfo } from "../../../../services/client";

export type AskUserQuestion = NonNullable<SessionInfo["askUser"]>;
interface Answer {
  note: string;
  options: string[];
}
const empty: Answer = { note: "", options: [] };

export function useQuestionAnswerState(callId?: string) {
  const [stored, setStored] = useState<Answer & { callId?: string }>(empty);
  function update(change: Partial<Answer>) {
    setStored((previous) => ({
      ...(previous.callId === callId ? previous : empty),
      callId,
      ...change,
    }));
  }
  const { note, options } = stored.callId === callId ? stored : empty;
  return {
    note,
    options,
    handleNoteChange: (value: string) => update({ note: value }),
    handleOptionsChange: (value: string[]) => update({ options: value }),
    clear: () => setStored((previous) => (previous.callId === callId ? empty : previous)),
  };
}
