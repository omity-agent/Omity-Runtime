import { lastTextGroup } from "../../../domain/conversation/content";
import type { TimelinePart } from "./projection";
export function lastContentGroup(parts: readonly TimelinePart[]) {
  return lastTextGroup(parts, (part) => (part.type === "content" ? part.content : undefined));
}
export function allContent(parts: readonly TimelinePart[]) {
  return parts.flatMap((part) => (part.type === "content" ? [part.content] : [])).join("");
}
