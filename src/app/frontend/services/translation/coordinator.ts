import { AsyncQueuer } from "@tanstack/pacer/async-queuer";

import type { ReasoningTranslation } from "../../../../contracts/transcript/records";
import { localize } from "../../i18n";
import type { TimelineMessage } from "../../timeline";
import { translateReasoning, UnsupportedLanguagePairError } from "./browser";
import { ReasoningTail } from "./candidates";
import type { ReasoningPart, TranslationIndex } from "./lookup";

type TranslationCandidate = ReasoningPart & { messageId: string };
interface TranslationCoordinatorOptions {
  highConfidenceThreshold: number;
  minimumIntervalMs: number;
  onTranslation: (translation: ReasoningTranslation) => void;
  persist: (translation: ReasoningTranslation) => Promise<unknown>;
  reportError: (error: unknown) => void;
  targetLanguage: string;
}
interface TranslationJob {
  candidate: TranslationCandidate;
  persistedSource?: string;
  processedSource?: string;
  queued: boolean;
  skipped: boolean;
  translation?: ReasoningTranslation;
}
export class ReasoningTranslationCoordinator {
  private closed = false;
  private readonly tail = new ReasoningTail();
  private readonly jobs = new Map<string, TranslationJob>();
  private readonly queue: AsyncQueuer<TranslationJob>;
  constructor(private readonly options: TranslationCoordinatorOptions) {
    this.queue = new AsyncQueuer(
      (job) => {
        const signal = this.queue.getAbortSignal();
        if (!signal) {
          throw new Error(localize("translation:abortSignalMissing"));
        }
        return this.translate(job, signal);
      },
      {
        onError: (error, job) => this.handleError(error, job),
        onSettled: (job) => {
          job.queued = false;
          this.enqueue(job);
        },
        wait: options.minimumIntervalMs,
      },
    );
  }
  update(messages: readonly TimelineMessage[], translations: TranslationIndex) {
    if (this.closed) {
      return;
    }
    for (const [messageId, part] of this.tail.read(messages, this.jobs)) {
      const candidate = { ...part, messageId },
        job = this.jobs.getOrInsertComputed(messageId, (): TranslationJob => ({
          candidate,
          queued: false,
          skipped: false,
        })),
        persisted = translations.persisted(messageId, part.content, this.options.targetLanguage);
      job.candidate = candidate;
      if (persisted) {
        job.translation = persisted;
        job.persistedSource = persisted.source;
        job.processedSource = persisted.source;
      }
      this.enqueue(job);
    }
  }
  close() {
    this.closed = true;
    this.queue.stop();
    this.queue.clear();
    this.queue.abort();
  }
  private enqueue(job: TranslationJob) {
    if (
      this.closed ||
      job.queued ||
      job.skipped ||
      (job.processedSource === job.candidate.content &&
        (job.candidate.streaming ||
          job.translation?.source !== job.candidate.content ||
          job.persistedSource === job.candidate.content))
    ) {
      return;
    }
    job.queued = true;
    this.queue.addItem(job);
  }
  private async translate(job: TranslationJob, signal: AbortSignal) {
    const { candidate } = job;
    if (job.processedSource !== candidate.content) {
      job.processedSource = candidate.content;
      const translated = await translateReasoning(
        this.options.targetLanguage,
        candidate.content,
        signal,
      );
      if (translated === null || signal.aborted || this.closed) {
        return;
      }
      if (
        job.persistedSource !== job.candidate.content &&
        job.candidate.content.startsWith(candidate.content)
      ) {
        job.translation = {
          messageId: candidate.messageId,
          source: candidate.content,
          targetLanguage: this.options.targetLanguage,
          translated,
        };
        this.options.onTranslation(job.translation);
      }
    }
    const result = job.translation;
    if (
      !signal.aborted &&
      !job.candidate.streaming &&
      result?.source === job.candidate.content &&
      job.persistedSource !== result.source
    ) {
      await this.options.persist(result);
      job.persistedSource = result.source;
    }
  }
  private handleError(error: unknown, job: TranslationJob) {
    if (this.closed) {
      return;
    }
    if (error instanceof UnsupportedLanguagePairError) {
      const highConfidence = error.confidence >= this.options.highConfidenceThreshold;
      console.warn(
        localize(highConfidence ? "translation:skipReasoning" : "translation:retryDetection", {
          confidence: error.confidence,
          messageId: job.candidate.messageId,
          sourceLanguage: error.sourceLanguage,
          targetLanguage: error.targetLanguage,
          threshold: this.options.highConfidenceThreshold,
        }),
      );
      if (!highConfidence) {
        return;
      }
    } else {
      this.options.reportError(error);
    }
    job.skipped = true;
  }
}
