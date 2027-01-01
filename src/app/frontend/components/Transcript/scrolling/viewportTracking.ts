import { useCallback, useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";
import type { VirtualizerHandle } from "virtua";

import { localize } from "../../../i18n";
import { updateOverflowCues } from "./cues";
import { observeLayout } from "./observeLayout";
import { ReadingAnchor } from "./ReadingAnchor";
export function useTranscriptScroll() {
  const scrollRef = useRef<HTMLElement>(null),
    contentRef = useRef<HTMLDivElement>(null),
    handleRef = useRef<VirtualizerHandle>(null),
    copies = useRef<() => void>(null),
    details = useRef(new Set<HTMLDivElement>()),
    tracking = useRef<ReturnType<typeof observeLayout>>(null);
  useLayoutEffect(() => {
    const element = scrollRef.current,
      content = contentRef.current,
      handle = handleRef.current,
      windowElement = content?.firstElementChild;
    if (!element || !content || !handle || !windowElement) {
      throw new Error(localize("diagnostics:transcript.scrollContainerMissing"));
    }
    const afterScroll = (action: () => void) =>
        queueMicrotask(() => {
          if (tracking.current === layout) action();
        }),
      anchor = new ReadingAnchor(element, content, handle, details.current, () =>
        afterScroll(() => {
          if (handle.scrollOffset !== element.scrollTop) {
            flushSync(() => element.dispatchEvent(new Event("scroll")));
          }
        }),
      ),
      refresh = () => {
        anchor.stabilize();
        updateOverflowCues(element);
        copies.current?.();
      },
      layout = observeLayout(element, content, refresh, windowElement),
      scroll = () => {
        layout.schedule();
        if (anchor.scroll()) {
          afterScroll(() => {
            anchor.capture();
            copies.current?.();
          });
        }
      },
      stop = anchor.observe();
    tracking.current = layout;
    for (const detail of details.current) layout.observer.observe(detail);
    element.addEventListener("scroll", scroll, { passive: true });
    refresh();
    return () => {
      tracking.current = null;
      layout.disconnect();
      stop();
      anchor.release();
      element.removeEventListener("scroll", scroll);
    };
  }, []);
  const registerDetail = useCallback((element: HTMLDivElement) => {
      details.current.add(element);
      tracking.current?.observer.observe(element);
      return () => {
        details.current.delete(element);
        tracking.current?.observer.unobserve(element);
      };
    }, []),
    onResize = useCallback(() => tracking.current?.schedule(), []);
  return { contentRef, copies, handleRef, onResize, registerDetail, scrollRef };
}
