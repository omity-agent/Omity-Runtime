import { raceSignal } from "race-signal";

import { RunFailure } from "../../../failures/details";
import { sessionNotFound } from "../../../failures/rejections";
import { localize } from "../../../i18n/server";
import type { HostEvents } from "../../hosts/observation";
import type { RegisteredSession } from "../../registry";
interface PendingCall {
  runId: number;
  result: PromiseWithResolvers<string>;
}
export class PendingTurns {
  private readonly pending = new Map<string, PendingCall>();
  constructor(private readonly changed: (parentId: string) => void) {}
  has(id: string) {
    return this.pending.has(id);
  }
  async wait(child: RegisteredSession, runId: number, signal: AbortSignal, start: () => void) {
    signal.throwIfAborted();
    if (this.has(child.id)) {
      throw new Error(localize("toolbox:subagent.busy", { sessionId: child.logicalId! }));
    }
    const result = Promise.withResolvers<string>();
    this.pending.set(child.id, { result, runId });
    try {
      start();
      this.changed(child.parentId!);
      return await raceSignal(result.promise, signal);
    } finally {
      this.pending.delete(child.id);
      this.changed(child.parentId!);
    }
  }
  complete = ({ sessionId, runId, text }: HostEvents["completed"]) => {
    this.match(sessionId, runId)?.resolve(text);
  };
  fail = ({ sessionId, runId, error }: HostEvents["failure"]) => {
    this.match(sessionId, runId)?.reject(new RunFailure(error));
  };
  cancel = ({ sessionId, runId }: HostEvents["canceled"]) => {
    this.match(sessionId, runId)?.reject(new Error(localize("runtime:run.cancelled")));
  };
  remove = (id: string) => {
    this.pending.get(id)?.result.reject(sessionNotFound(id));
  };
  private match(id: string, runId?: number) {
    const call = this.pending.get(id);
    return runId === undefined || call?.runId === runId ? call?.result : undefined;
  }
}
