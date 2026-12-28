import sortedIndex from "es-toolkit/compat/sortedIndex";

import type { FilePathMatch } from "../../contracts/fileLinks";
export const lineBreakPattern = /\r\n|[\r\n\u2028\u2029]/gu;
export function normalizeLineBreaks(code: string, separator = "\n") {
  return code.replaceAll(lineBreakPattern, separator);
}
export function normalizeCodeMatches(code: string, matches: FilePathMatch[]) {
  const normalized = normalizeLineBreaks(code);
  if (normalized.length === code.length || matches.length === 0) {
    return { code: normalized, matches };
  }
  const removed = Array.from(code.matchAll(/\r\n/g), (match) => match.index + 1),
    offset = (position: number) => position - sortedIndex(removed, position);
  return {
    code: normalized,
    matches: matches.map((match) => ({
      ...match,
      position: { end: offset(match.position.end), start: offset(match.position.start) },
    })),
  };
}
