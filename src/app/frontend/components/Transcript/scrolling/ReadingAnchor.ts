import type { VirtualizerHandle } from "virtua";

import { localize } from "../../../i18n";
import { transcriptWindow } from "../../../presentation/preferences";
import { BottomFollower } from "./BottomFollower";
interface FooterSnapshot {
  bottom: number;
  element: HTMLElement;
  height: number;
}
type Geometry = Pick<VirtualizerHandle, "getItemSize" | "scrollSize" | "viewportSize">;
export class ReadingAnchor {
  private readonly following = new BottomFollower();
  private footers = new Map<HTMLElement, FooterSnapshot>();
  private pending?: FooterSnapshot;
  private previousTop: number;
  constructor(
    private readonly viewport: HTMLElement,
    private readonly content: HTMLElement,
    private readonly geometry: Geometry,
    private readonly details: ReadonlySet<HTMLElement>,
    private readonly onJump: () => void,
  ) {
    this.previousTop = viewport.scrollTop;
  }
  observe() {
    return this.following.observe(this.viewport);
  }
  capture(detectResize = false) {
    if (this.details.size === 0) {
      this.previousTop = this.viewport.scrollTop;
      this.footers.clear();
      return;
    }
    const bounds = this.viewport.getBoundingClientRect(),
      footers = new Map<HTMLElement, FooterSnapshot>();
    for (const element of this.details) {
      const { bottom, height, top } = element.getBoundingClientRect(),
        previous = detectResize && this.footers.get(element);
      if (
        previous &&
        previous.height !== height &&
        (!this.pending || previous.bottom > this.pending.bottom)
      ) {
        this.pending = previous;
      }
      if (top < bounds.bottom && bottom > bounds.top) {
        footers.set(element, { bottom: bottom - bounds.top, element, height });
      }
    }
    if (!this.pending) {
      this.previousTop = this.viewport.scrollTop;
      this.footers = footers;
    }
  }
  stabilize() {
    const { content, viewport } = this;
    content.style.translate = "";
    if (!this.pending) this.capture(true);
    if (this.pending?.element.isConnected) {
      const { element, bottom } = this.pending,
        row = element.closest<HTMLElement>("[data-transcript-index]");
      if (!row) {
        throw new Error(localize("diagnostics:transcript.virtualRowMissing"));
      }
      const delta =
        element.getBoundingClientRect().bottom - viewport.getBoundingClientRect().top - bottom;
      if (!this.isMeasured(row)) {
        content.style.translate = `0 ${(-delta).toString()}px`;
        return;
      }
      if (delta !== 0) viewport.scrollTop += delta;
    } else {
      const top = viewport.scrollTop;
      this.following.align(viewport);
      if (viewport.scrollTop - top > transcriptWindow.bufferSize) this.onJump();
      if (!this.pending && top === viewport.scrollTop) return;
    }
    this.pending = undefined;
    this.capture();
  }
  scroll() {
    const userIntent = this.following.consumeUserIntent();
    this.following.update(this.viewport);
    if (!userIntent || this.viewport.scrollTop === this.previousTop) return false;
    this.release();
    return true;
  }
  release() {
    this.pending = undefined;
    this.content.style.translate = "";
  }
  private isMeasured(row: HTMLElement) {
    return (
      this.geometry.getItemSize(Number(row.dataset["transcriptIndex"])) ===
        row.getBoundingClientRect().height &&
      this.geometry.scrollSize ===
        Math.max(this.content.getBoundingClientRect().height, this.geometry.viewportSize)
    );
  }
}
