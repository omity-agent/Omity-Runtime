import { Prec } from "@codemirror/state";
import { EditorView, type KeyBinding, keymap } from "@codemirror/view";
import { ExternalChange } from "@uiw/react-codemirror";

import type { InputDirection } from "./candidateBrowsing";
export interface EditorHandlers {
  onChange: (value: string) => void;
  disabled: boolean;
  onNavigate?: (direction: InputDirection) => string | undefined;
  onPasteFiles?: (files: File[]) => string | undefined;
  onSubmit: () => void;
}
type ReadHandlers = () => EditorHandlers;
export function editorInteractions(readHandlers: ReadHandlers) {
  return [
    EditorView.domEventHandlers({
      paste: (event, view) => pasteFiles(event, view, readHandlers),
    }),
    Prec.highest(
      keymap.of([
        candidateBinding("ArrowUp", "previous", readHandlers),
        candidateBinding("ArrowDown", "next", readHandlers),
        ...emptyEditorArrowBindings,
        {
          key: "Ctrl-Enter",
          run: (view) => {
            const current = readHandlers();
            if (view.composing || current.disabled) {
              return false;
            }
            current.onSubmit();
            return true;
          },
        },
      ]),
    ),
  ];
}
function candidateBinding(
  key: "ArrowDown" | "ArrowUp",
  direction: InputDirection,
  readHandlers: ReadHandlers,
): KeyBinding {
  return {
    key,
    run: (view) => {
      const { disabled, onNavigate } = readHandlers(),
        { main, ranges } = view.state.selection,
        boundary = direction === "previous" ? 0 : view.state.doc.length;
      if (
        view.composing ||
        disabled ||
        !onNavigate ||
        ranges.length !== 1 ||
        !main.empty ||
        main.head !== boundary
      ) {
        return false;
      }
      const nextValue = onNavigate(direction);
      if (nextValue === undefined) {
        return false;
      }
      view.dispatch({
        annotations: ExternalChange.of(true),
        changes: {
          from: 0,
          insert: nextValue,
          to: view.state.doc.length,
        },
        scrollIntoView: true,
        selection: { anchor: direction === "previous" ? 0 : nextValue.length },
      });
      return true;
    },
  };
}
const emptyEditorArrowBindings: KeyBinding[] = ["ArrowLeft", "ArrowRight"].map((key) => ({
  key,
  run: (view) => view.state.doc.length === 0,
}));
function pasteFiles(event: ClipboardEvent, view: EditorView, readHandlers: ReadHandlers) {
  const current = readHandlers();
  if (current.disabled || !current.onPasteFiles) {
    return false;
  }
  const files = [...(event.clipboardData?.files ?? [])];
  if (files.length === 0) {
    return false;
  }
  event.preventDefault();
  const insert = current.onPasteFiles(files);
  if (!insert) {
    return true;
  }
  const { doc, selection } = view.state,
    { from, to } = selection.main,
    text =
      (doc.lineAt(from).from !== from ? "\n" : "") +
      insert +
      (doc.lineAt(to).to !== to ? "\n" : "");
  view.dispatch({
    changes: { from, insert: text, to },
    selection: { anchor: from + text.length },
  });
  return true;
}
