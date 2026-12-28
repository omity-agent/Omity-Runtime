// eslint-disable-next-line import/no-unassigned-import -- KaTeX emits global classes that require its stylesheet.
import "katex/dist/katex.min.css";
import type { Root } from "hast";
import { useContext, useMemo } from "react";
import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkBreaks from "remark-breaks";
import remarkCjkFriendlyGfmStrikethrough from "remark-cjk-friendly-gfm-strikethrough/parseOnly";
import remarkCjkFriendly from "remark-cjk-friendly/parseOnly";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { SKIP, visit } from "unist-util-visit";

import type { FilePathMatch } from "../../../../contracts/fileLinks";
import { normalizeCodeMatches, normalizeLineBreaks } from "../../lineBreaks";
import { fileLinkRemark } from "../FileLink/markdown";
import { useFileLinks } from "../FileLink/useFileLinks";
import { region, rendered } from "./proseLayout";
import { blockComponents, inlineComponents, MarkdownContext, noFileLinks } from "./Renderers";
import { MarkdownSource, MarkdownSourceContext } from "./Source";
const markdownPlugins = [
    remarkGfm,
    remarkCjkFriendly,
    remarkCjkFriendlyGfmStrikethrough,
    remarkMath,
  ],
  markdownRehypePlugins = [rehypeKatex];
export function MarkdownView({
  content,
  fileLinks: suppliedLinks,
  streaming,
  preserveLineBreaks = false,
}: {
  content: string;
  fileLinks?: FilePathMatch[];
  streaming?: boolean;
  preserveLineBreaks?: boolean;
}) {
  const detected = useFileLinks(suppliedLinks ? "" : content, streaming),
    fileLinks = suppliedLinks ?? detected ?? noFileLinks,
    normalized = useMemo(() => {
      const result = normalizeCodeMatches(content, fileLinks);
      return {
        content: result.code,
        context: { fileLinks: result.matches, source: result.code },
        remarkPlugins: [
          ...markdownPlugins,
          fileLinkRemark(result.matches),
          ...(preserveLineBreaks ? [remarkBreaks] : []),
        ],
      };
    }, [content, fileLinks, preserveLineBreaks]),
    showSource = useContext(MarkdownSourceContext);
  return (
    <MarkdownContext.Provider value={normalized.context}>
      <div className={region}>
        <div className={rendered} inert={showSource}>
          <ReactMarkdown
            components={blockComponents}
            rehypePlugins={markdownRehypePlugins}
            remarkPlugins={normalized.remarkPlugins}
          >
            {normalized.content}
          </ReactMarkdown>
        </div>
        {showSource ? <MarkdownSource content={normalized.content} /> : null}
      </div>
    </MarkdownContext.Provider>
  );
}
export function MarkdownInline({ content }: { content: string }) {
  const normalized = useMemo(() => {
      const source = normalizeLineBreaks(content);
      return { context: { fileLinks: noFileLinks, source }, source };
    }, [content]),
    showSource = useContext(MarkdownSourceContext);
  if (showSource) {
    return normalized.source;
  }
  return (
    <MarkdownContext.Provider value={normalized.context}>
      <ReactMarkdown
        components={inlineComponents}
        rehypePlugins={inlineRehypePlugins}
        remarkPlugins={markdownPlugins}
      >
        {normalized.source}
      </ReactMarkdown>
    </MarkdownContext.Provider>
  );
}
const inlineElements = new Set(["code", "del", "em", "strong"]),
  inlineRehypePlugins = [inlineMarkdown, ...markdownRehypePlugins];
function inlineMarkdown() {
  return (tree: Root) => {
    visit(tree, "element", (node, index, parent) => {
      if (Array.isArray(node.properties.className)) {
        node.properties.className = node.properties.className.filter(
          (name) => name !== "math-display",
        );
      }
      if (parent && index !== undefined && !inlineElements.has(node.tagName)) {
        parent.children.splice(index, 1, ...node.children);
        return [SKIP, index];
      }
      return undefined;
    });
  };
}
