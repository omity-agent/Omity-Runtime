import { localize } from "../../i18n";
import { lineBreakPattern } from "../../lineBreaks";
const markerPattern =
  /(?:[{[<(@%]+[\t\p{Zs}]*)?lnbrk[\t\p{Zs}]*[-_:./\\]*[\t\p{Zs}]*(?<index>\d+)(?:[\t\p{Zs}]*[}\]>)@%]+)?/giu;
function marker(index: number) {
  return ` {{lnbrk_${index.toString()}}} `;
}
function markerId(match: RegExpExecArray) {
  return Number(match.groups?.["index"]);
}
export function encodeTranslationLineBreaks(source: string) {
  const occupied = new Set([...source.matchAll(markerPattern)].map(markerId)),
    generated = new Set<number>();
  let next = 0;
  const encoded = source.replaceAll(lineBreakPattern, () => {
    while (occupied.has(next)) next += 1;
    generated.add(next);
    return marker(next++);
  });
  return { encoded, restore: (translated: string) => restoreLineBreaks(translated, generated) };
}
function restoreLineBreaks(text: string, generated: ReadonlySet<number>) {
  const missing = new Set(generated);
  let cursor = 0,
    previous = -1,
    result = "";
  for (const match of text.matchAll(markerPattern)) {
    const index = markerId(match);
    if (!generated.has(index)) continue;
    if (!missing.delete(index))
      throw new Error(localize("translation:duplicateMarker", { marker: marker(index) }));
    if (index < previous)
      throw new Error(localize("translation:markerOrderInvalid", { marker: marker(index) }));
    previous = index;
    const start = match.index - Number(isHorizontalSpace(text[match.index - 1])),
      end = match.index + match[0].length;
    result += text.slice(cursor, Math.max(cursor, start)) + "\n";
    cursor = end + Number(isHorizontalSpace(text[end]));
  }
  if (missing.size)
    console.warn(localize("translation:markerMissing"), { markers: [...missing].map(marker) });
  return result + text.slice(cursor);
}
function isHorizontalSpace(value: string | undefined) {
  return value !== undefined && /[\t\p{Zs}]/u.test(value);
}
