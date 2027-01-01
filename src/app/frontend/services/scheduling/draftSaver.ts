import { Debouncer } from "@tanstack/pacer/debouncer";
import { limitAsync } from "es-toolkit";

import { type ComposerDraftTarget, writeComposerDraft } from "../composerDrafts";

type PersistDraft = (
  target: ComposerDraftTarget,
  content: string,
  revision: number,
) => Promise<unknown>;
export class DraftSaver {
  private readonly debouncer: Debouncer<(content: string, revision: number) => void>;
  private latest: Promise<unknown> = Promise.resolve();
  constructor(
    target: ComposerDraftTarget,
    delayMs: number,
    onError: (error: unknown) => void,
    persist: PersistDraft = writeComposerDraft,
  ) {
    const save = limitAsync(persist, 1);
    this.debouncer = new Debouncer(
      (content: string, revision: number) => {
        this.latest = save(target, content, revision);
        this.latest.catch(onError);
      },
      { wait: delayMs },
    );
  }
  schedule(content: string, revision: number) {
    this.debouncer.maybeExecute(content, revision);
  }
  discardPending() {
    this.debouncer.cancel();
  }
  async flush() {
    this.debouncer.flush();
    await this.latest;
  }
}
