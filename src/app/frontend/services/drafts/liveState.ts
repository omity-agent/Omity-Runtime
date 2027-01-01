import { useState, useSyncExternalStore } from "react";

function createState<T>(value: T) {
  const listeners = new Set<() => void>();
  return {
    read: () => value,
    set(next: T) {
      if (Object.is(value, next)) return;
      value = next;
      for (const notify of listeners) notify();
    },
    subscribe: (notify: () => void) => {
      listeners.add(notify);
      return () => {
        listeners.delete(notify);
      };
    },
  };
}

export function useLiveState<T>(initial: () => T) {
  const [state] = useState(() => createState(initial())),
    value = useSyncExternalStore(state.subscribe, state.read, state.read);
  return [value, state] as const;
}
