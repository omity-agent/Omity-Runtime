import { clamp } from "es-toolkit";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
export type InputDirection = "next" | "previous";
interface CandidateCursor {
  content: string;
  draft: string;
  position: number;
}
const empty: readonly string[] = [];
function candidateText(
  position: number,
  draft: string,
  messages: readonly string[],
  predictions: readonly string[],
) {
  return position < 0 ? messages.at(position) : position > 0 ? predictions[position - 1] : draft;
}
function currentCandidate(
  cursor: CandidateCursor | undefined,
  draft: string,
  messages: readonly string[],
  predictions: readonly string[] = empty,
): CandidateCursor {
  return cursor?.draft === draft &&
    candidateText(cursor.position, draft, messages, predictions) === cursor.content
    ? cursor
    : { content: draft, draft, position: 0 };
}
function editCandidate(
  cursor: CandidateCursor,
  content: string,
  set: (cursor: CandidateCursor) => void,
  onChange: (content: string) => void,
) {
  if (content !== cursor.content) {
    set({ content, draft: content, position: 0 });
    onChange(content);
  }
}
function navigateCandidate(
  cursor: CandidateCursor,
  direction: InputDirection,
  set: (cursor: CandidateCursor) => void,
  messages: readonly string[],
  predictions: readonly string[] = empty,
) {
  const position = clamp(
      cursor.position + (direction === "previous" ? -1 : 1),
      -messages.length,
      predictions.length,
    ),
    content = candidateText(position, cursor.draft, messages, predictions);
  if (content !== undefined) {
    set({ ...cursor, content, position });
  }
  return content;
}
export function useMessageCandidates(
  value: string,
  onChange: (content: string) => void,
  messages: readonly string[],
  predictions: readonly string[] = empty,
) {
  const [snapshot, setSnapshot] = useState({ content: value, draft: value, position: 0 }),
    stateRef = useRef(snapshot),
    contentRef = useRef(value),
    current = currentCandidate(snapshot, value, messages, predictions);
  if (current !== snapshot) {
    setSnapshot(current);
  }
  const set = useCallback((next: CandidateCursor) => {
    stateRef.current = next;
    contentRef.current = next.content;
    setSnapshot(next);
  }, []);
  useLayoutEffect(() => {
    stateRef.current = snapshot;
    contentRef.current = snapshot.content;
  }, [snapshot]);
  return {
    content: current.content,
    contentRef,
    handleChange: (content: string) => editCandidate(stateRef.current, content, set, onChange),
    handleNavigate: (direction: InputDirection) =>
      navigateCandidate(stateRef.current, direction, set, messages, predictions),
    reset: (content: string) => set({ content, draft: content, position: 0 }),
  };
}
export interface PreparationInput {
  content: string;
  handleChange: (content: string) => void;
  handleNavigate: (direction: InputDirection) => string | undefined;
  id: string;
}
export function usePreparationCandidates(messages: readonly string[]) {
  const [previews, setPreviews] = useState(() => new Map<string, CandidateCursor>()),
    active = useRef(previews);
  function capture(id: string, cursor?: CandidateCursor) {
    if (!cursor && !active.current.has(id)) {
      return;
    }
    const next = new Map(active.current);
    if (cursor) {
      next.set(id, cursor);
    } else {
      next.delete(id);
    }
    active.current = next;
    setPreviews(next);
  }
  function bind(id: string, draft: string, onChange: (content: string) => void): PreparationInput {
    const current = () => currentCandidate(active.current.get(id), draft, messages),
      set = (next: CandidateCursor) => capture(id, next.position === 0 ? undefined : next);
    return {
      content: currentCandidate(previews.get(id), draft, messages).content,
      handleChange: (content) => editCandidate(current(), content, set, onChange),
      handleNavigate: (direction) => navigateCandidate(current(), direction, set, messages),
      id,
    };
  }
  return { bind, reset: (id: string) => capture(id) };
}
