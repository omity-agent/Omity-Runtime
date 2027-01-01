import { transcriptWindow } from "../../../presentation/preferences";
function consumesScroll(element: HTMLElement, delta: number) {
  const maximum = element.scrollHeight - element.clientHeight;
  if (maximum <= 0) return false;
  const { overflowY, overscrollBehaviorY } = getComputedStyle(element);
  if (overflowY !== "auto" && overflowY !== "scroll") return false;
  return (
    overscrollBehaviorY !== "auto" ||
    (delta < 0 ? element.scrollTop > 0 : element.scrollTop < maximum)
  );
}
function ownsScroll(viewport: HTMLElement, target: EventTarget | null, delta: number) {
  if (viewport.scrollHeight <= viewport.clientHeight) return false;
  let element = target instanceof Element ? target : null;
  while (element && element !== viewport) {
    if (element instanceof HTMLElement && consumesScroll(element, delta)) return false;
    element = element.parentElement;
  }
  return element === viewport;
}
function isScrollbarPointer(viewport: HTMLElement, event: MouseEvent) {
  if (event.target !== viewport) {
    return false;
  }
  const bounds = viewport.getBoundingClientRect(),
    scrollbarWidth = Math.max(
      viewport.offsetWidth - viewport.clientWidth,
      transcriptWindow.minimumScrollbarWidthPx,
    );
  return (
    event.clientX >= bounds.right - scrollbarWidth &&
    event.clientY >= bounds.top &&
    event.clientY < bounds.bottom
  );
}
export function observeScrollIntent(
  viewport: HTMLElement,
  onDirection: (delta: number) => void,
  onDrag: (active: boolean) => void,
) {
  let dragging = false,
    touchY: number | undefined;
  const document = viewport.ownerDocument,
    input = (event: Event, delta: number) => {
      if (delta !== 0 && ownsScroll(viewport, event.target, delta)) {
        onDirection(delta);
      }
    },
    wheel = (event: WheelEvent) => {
      if (!event.ctrlKey) {
        input(event, event.deltaY);
      }
    },
    touchStart = (event: TouchEvent) => {
      touchY = event.touches[0]?.clientY;
    },
    touchMove = (event: TouchEvent) => {
      const next = event.touches[0]?.clientY;
      if (next !== undefined && touchY !== undefined) {
        input(event, touchY - next);
      }
      touchY = next;
    },
    keyDown = (event: KeyboardEvent) => {
      const { target } = event;
      if (
        event.defaultPrevented ||
        (target instanceof HTMLElement &&
          (target.isContentEditable ||
            target.closest("input, textarea, select") ||
            (event.key === " " && target.closest("button, a[href], [role='button']"))))
      ) {
        return;
      }
      if (["ArrowUp", "PageUp", "Home"].includes(event.key)) {
        input(event, -1);
      } else if (["ArrowDown", "PageDown", "End", " "].includes(event.key)) {
        input(event, event.key === " " && event.shiftKey ? -1 : 1);
      }
    },
    beginDrag = (event: MouseEvent) => {
      if (
        !dragging &&
        viewport.scrollHeight > viewport.clientHeight &&
        isScrollbarPointer(viewport, event)
      ) {
        dragging = true;
        onDrag(true);
      }
    },
    pointerUp = () => {
      if (dragging) {
        dragging = false;
        onDrag(false);
      }
    };
  const controller = new AbortController(),
    options = { passive: true, signal: controller.signal };
  viewport.addEventListener("wheel", wheel, options);
  viewport.addEventListener("touchstart", touchStart, options);
  viewport.addEventListener("touchmove", touchMove, options);
  viewport.addEventListener("keydown", keyDown, options);
  viewport.addEventListener("mousedown", beginDrag, options);
  viewport.addEventListener("pointerdown", beginDrag, options);
  document.addEventListener("pointerup", pointerUp, options);
  document.addEventListener("pointercancel", pointerUp, options);
  document.addEventListener("mouseup", pointerUp, options);
  return () => controller.abort();
}
