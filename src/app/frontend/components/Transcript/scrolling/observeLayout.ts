import { onNextFrame } from "../../../services/scheduling/onNextFrame";

export function observeLayout(
  viewport: HTMLElement,
  content: Element,
  refresh: () => void,
  mutationRoot = content,
) {
  const frame = onNextFrame(refresh),
    update = () => {
      refresh();
      frame.schedule();
    },
    observer = new ResizeObserver(update),
    mutations = new MutationObserver(update);
  observer.observe(viewport);
  observer.observe(content);
  mutations.observe(mutationRoot, {
    attributeFilter: ["style", "hidden"],
    childList: true,
    subtree: true,
  });
  return {
    observer,
    schedule: frame.schedule,
    disconnect() {
      frame.cancel();
      observer.disconnect();
      mutations.disconnect();
    },
  };
}
