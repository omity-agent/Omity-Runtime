import { markdown } from "@codemirror/lang-markdown";
import { indentUnit } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { indentationMarkers } from "@replit/codemirror-indentation-markers";
import CodeMirror from "@uiw/react-codemirror";
import { useLayoutEffect, useState } from "react";
import { token } from "styled-system/tokens";

import { type EditorHandlers, editorInteractions } from "./interactions";
import { editorFrame, editorTheme } from "./presentation";
import { markdownSyntax } from "./syntax";
const basicSetup = {
  autocompletion: false,
  foldGutter: false,
  highlightActiveLine: true,
  highlightActiveLineGutter: true,
  lineNumbers: true,
};
interface EditorProps extends EditorHandlers {
  label?: string;
  placeholder: string;
  value: string;
}

function createEditorBindings(handlers: EditorHandlers) {
  return {
    update(next: EditorHandlers) {
      handlers = next;
    },
    onChange: (text: string) => handlers.onChange(text),
    extensions: [
      markdown(),
      EditorState.tabSize.of(2),
      indentUnit.of("  "),
      EditorView.lineWrapping,
      indentationMarkers({
        colors: {
          activeDark: token.var("colors.fg.muted"),
          dark: token.var("colors.border.default"),
        },
        hideFirstIndent: false,
        markerType: "fullScope",
      }),
      markdownSyntax,
      editorTheme,
      ...editorInteractions(() => handlers),
    ],
  };
}

export function MarkdownEditor(props: EditorProps) {
  const { disabled, label, placeholder, value } = props,
    [bindings] = useState(() => createEditorBindings(props));
  useLayoutEffect(() => {
    bindings.update(props);
  }, [bindings, props]);
  return (
    <div className={editorFrame} data-disabled={disabled ? "" : undefined}>
      <CodeMirror
        aria-label={label ?? placeholder}
        basicSetup={basicSetup}
        editable={!disabled}
        extensions={bindings.extensions}
        indentWithTab
        onChange={bindings.onChange}
        placeholder={placeholder}
        readOnly={disabled}
        theme="none"
        value={value}
      />
    </div>
  );
}
