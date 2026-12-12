import { ShikiStreamTokenizer } from "@shikijs/stream";
import wasmURL from "@yorganci/magika-burn/magika_bg.wasm" with { type: "file" };
import init, { MagikaModel } from "@yorganci/magika-burn/web";
import { once, toCamelCaseKeys } from "es-toolkit";
import type { CSSProperties } from "react";
import { type BundledLanguage, bundledLanguages, createHighlighter, type Highlighter } from "shiki";
import { getTokenStyleObject, type ThemedToken } from "shiki/core";

import { syntaxTheme, syntaxThemeName } from "./palette";
export interface HighlightInput {
  code: string;
  language?: string;
  streamId: string;
}
export interface HighlightToken {
  style?: CSSProperties;
  text: string;
}
export interface HighlightResult {
  language: string;
  lines: HighlightToken[][];
}
type LanguageDetector = (code: string) => Promise<string>;
type SyntaxLanguage = BundledLanguage | "text";
interface StreamState {
  code: string;
  language: SyntaxLanguage;
  lines: HighlightToken[][];
  requestedLanguage?: string;
  stableLines: HighlightToken[][];
  tokenizer: ShikiStreamTokenizer;
}
const languageAliases: Record<string, BundledLanguage> = {
  autohotkey: "ahk",
  h: "c",
  hpp: "cpp",
  objectivec: "objective-c",
};
let highlighterPromise: Promise<Highlighter> | undefined;
export function createCodeHighlighter(detect: LanguageDetector = detectWithMagika) {
  const streams = new Map<string, StreamState>();
  return {
    async highlight(input: HighlightInput): Promise<HighlightResult> {
      const previous = streams.get(input.streamId),
        requestedLanguage = normalizeLanguage(input.language),
        language = await resolveLanguage(input.code, requestedLanguage, previous, detect);
      if (
        previous?.language === language &&
        previous.requestedLanguage === requestedLanguage &&
        input.code.startsWith(previous.code)
      ) {
        if (input.code !== previous.code) {
          previous.lines = await appendCode(previous, input.code.slice(previous.code.length));
          previous.code = input.code;
        }
        return { language, lines: previous.lines };
      }
      const highlighter = await loadHighlighter(language),
        tokenizer = new ShikiStreamTokenizer({
          highlighter,
          lang: language,
          theme: syntaxThemeName,
        }),
        state: StreamState = {
          code: input.code,
          language,
          lines: [],
          requestedLanguage,
          stableLines: [[]],
          tokenizer,
        };
      state.lines = await appendCode(state, input.code);
      streams.set(input.streamId, state);
      return { language, lines: state.lines };
    },
    release(streamId: string) {
      streams.delete(streamId);
    },
  };
}
async function resolveLanguage(
  code: string,
  requested: string | undefined,
  previous: StreamState | undefined,
  detect: LanguageDetector,
): Promise<SyntaxLanguage> {
  const explicit = shikiLanguage(requested);
  if (explicit) {
    return explicit;
  }
  if (
    previous &&
    previous.requestedLanguage === requested &&
    code.startsWith(previous.code) &&
    previous.code.trim()
  ) {
    return previous.language;
  }
  return code.trim() ? (shikiLanguage(await detect(code)) ?? "text") : "text";
}
function shikiLanguage(language?: string): SyntaxLanguage | undefined {
  if (!language) {
    return undefined;
  }
  if (["plain", "plaintext", "text", "txt", "txtascii", "txtutf16", "txtutf8"].includes(language)) {
    return "text";
  }
  if (isBundledLanguage(language)) {
    return language;
  }
  return languageAliases[language];
}
async function loadHighlighter(language: BundledLanguage | "text") {
  const highlighter = await (highlighterPromise ??= createHighlighter({
    langs: [],
    themes: [syntaxTheme],
  }));
  if (language !== "text" && !highlighter.getLoadedLanguages().includes(language)) {
    await highlighter.loadLanguage(language);
  }
  return highlighter;
}
const loadDetector = once(async () => {
  await init({ module_or_path: wasmURL });
  return new MagikaModel();
});
async function detectWithMagika(code: string) {
  const detector = await loadDetector();
  return detector.identifyBytes(new TextEncoder().encode(code)).output.label;
}
async function appendCode(state: StreamState, code: string) {
  const { stable, unstable } = await state.tokenizer.enqueue(code);
  appendTokens(state.stableLines, stable);
  const lines = [...state.stableLines];
  lines[lines.length - 1] = [...lines.at(-1)!];
  appendTokens(lines, unstable);
  return lines;
}
function appendTokens(lines: HighlightToken[][], tokens: ThemedToken[]) {
  let line = lines.at(-1)!;
  for (const token of tokens) {
    const style =
      token.fontStyle || token.bgColor
        ? toCamelCaseKeys(getTokenStyleObject(token))
        : { color: token.color };
    for (const [index, text] of token.content.split("\n").entries()) {
      if (index > 0) {
        line = [];
        lines.push(line);
      }
      if (text) {
        line.push({ style, text });
      }
    }
  }
}
function normalizeLanguage(language?: string) {
  return language
    ?.replace(/^language-/, "")
    .trim()
    .toLowerCase();
}
function isBundledLanguage(language: string): language is BundledLanguage {
  return Object.hasOwn(bundledLanguages, language);
}
