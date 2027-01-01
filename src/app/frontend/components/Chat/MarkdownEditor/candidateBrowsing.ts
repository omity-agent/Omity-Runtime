import { clamp } from "es-toolkit";
import { useCallback, useLayoutEffect } from "react";

import { useLiveState } from "../../../services/drafts/liveState";

export type InputDirection = "next" | "previous";
export interface PreparationInput {
  content: string;
  handleChange: (content: string) => void;
  handleNavigate: (direction: InputDirection) => string | undefined;
  id: string;
}
interface Preview {
  content: string;
  draft: string;
  position: number;
}
const empty: readonly string[] = [];

function useCandidates(messages: readonly string[], predictions: readonly string[] = empty) {
  const [previews, state] = useLiveState(() => new Map<string, Preview>()),
    at = useCallback(
      (position: number) => (position < 0 ? messages.at(position) : predictions[position - 1]),
      [messages, predictions],
    );

  function capture(id: string, preview?: Preview) {
    const current = state.read();
    if (!preview && !current.has(id)) return;
    const next = new Map(current);
    if (preview) next.set(id, preview);
    else next.delete(id);
    state.set(next);
  }
  useLayoutEffect(() => {
    const current = state.read(),
      valid = new Map(
        [...current].filter(([, preview]) => at(preview.position) === preview.content),
      );
    if (valid.size !== current.size) state.set(valid);
  }, [at, state]);

  function bind(id: string, draft: string, onChange: (content: string) => void) {
    function selected(source: Map<string, Preview>, value: string) {
      const preview = source.get(id);
      return preview?.draft === value && at(preview.position) === preview.content
        ? preview
        : undefined;
    }
    return {
      id,
      content: selected(previews, draft)?.content ?? draft,
      read: (value: string) => selected(state.read(), value)?.content ?? value,
      handleChange: (content: string) => {
        capture(id);
        onChange(content);
      },
      handleNavigate: (direction: InputDirection) => {
        const previous = selected(state.read(), draft)?.position ?? 0,
          position = clamp(
            previous + (direction === "previous" ? -1 : 1),
            -messages.length,
            predictions.length,
          ),
          content = position === 0 ? draft : at(position);
        if (content !== undefined && position !== previous) {
          capture(id, position === 0 ? undefined : { content, draft, position });
        }
        return content;
      },
    };
  }
  return { bind, reset: (id: string) => capture(id) };
}

export function useMessageCandidates(
  value: string,
  onChange: (content: string) => void,
  messages: readonly string[],
  predictions?: readonly string[],
) {
  const { bind, reset } = useCandidates(messages, predictions);
  return { ...bind("message", value, onChange), reset: () => reset("message") };
}

export function usePreparationCandidates(messages: readonly string[]) {
  return useCandidates(messages);
}
