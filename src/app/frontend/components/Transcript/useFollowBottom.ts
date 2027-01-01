import { type RefObject, type UIEventHandler, useCallback, useLayoutEffect, useRef } from "react";

import { BottomFollower } from "./scrolling/BottomFollower";
import { observeLayout } from "./scrolling/observeLayout";
export function useFollowBottom<T extends HTMLElement>({
  contentRef,
  enabled = true,
  ref,
}: {
  contentRef?: RefObject<Element | null>;
  enabled?: boolean;
  ref: RefObject<T | null>;
}) {
  const active = useRef<{ follower: BottomFollower; schedule: () => void }>(null);
  useLayoutEffect(() => {
    const element = ref.current,
      content = contentRef?.current ?? element?.firstElementChild;
    if (!enabled || !element || !content) return undefined;
    const follower = new BottomFollower(),
      stop = follower.observe(element),
      align = () => follower.align(element),
      layout = observeLayout(element, content, align);
    active.current = { follower, schedule: layout.schedule };
    align();
    return () => {
      layout.disconnect();
      stop();
      active.current = null;
    };
  }, [contentRef, enabled, ref]);
  const onScroll = useCallback<UIEventHandler<T>>(({ target, currentTarget }) => {
      const current = active.current;
      if (!current || target !== currentTarget) return;
      current.follower.update(currentTarget);
      current.follower.align(currentTarget);
      current.schedule();
    }, []),
    onResize = useCallback(() => active.current?.schedule(), []);
  return { onResize, onScroll };
}
