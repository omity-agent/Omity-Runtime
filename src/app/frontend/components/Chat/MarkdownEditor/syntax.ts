import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { css } from "styled-system/css";

const title = css({ color: "syntax.title", fontWeight: "bold" }),
  strong = css({ color: "syntax.number", fontWeight: "bold" }),
  emphasis = css({ color: "syntax.keyword", fontStyle: "italic" }),
  link = css({ color: "syntax.meta", textDecoration: "underline" }),
  url = css({ color: "syntax.string" }),
  monospace = css({ color: "syntax.addition" }),
  quote = css({ color: "fg.muted" }),
  list = css({ color: "syntax.number" }),
  strikethrough = css({ color: "fg.muted", textDecoration: "line-through" }),
  meta = css({ color: "syntax.comment" }),
  separator = css({ color: "syntax.comment" }),
  markdownHighlight = HighlightStyle.define([
    { class: title, tag: tags.heading },
    { class: strong, tag: tags.strong },
    { class: emphasis, tag: tags.emphasis },
    { class: link, tag: tags.link },
    { class: url, tag: tags.url },
    { class: monospace, tag: tags.monospace },
    { class: quote, tag: tags.quote },
    { class: list, tag: tags.list },
    { class: strikethrough, tag: tags.strikethrough },
    { class: meta, tag: tags.meta },
    { class: separator, tag: tags.contentSeparator },
  ]);
export const markdownSyntax = syntaxHighlighting(markdownHighlight);
