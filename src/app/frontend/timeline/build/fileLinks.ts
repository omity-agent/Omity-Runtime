import {
  type FileLinkSet,
  type FileLinkSurface,
  type FilePathMatch,
  relativeMatch,
} from "../../../../fileLinks/types";
const indexes = new WeakMap<FileLinkSet[], Map<string, FilePathMatch[]>>();
export function linkKey({ ownerId, surface }: Pick<FileLinkSet, "ownerId" | "surface">) {
  return `${ownerId}\0${surface}`;
}
function indexLinks(links: FileLinkSet[]) {
  return new Map(links.map((link) => [linkKey(link), link.matches]));
}
export function linksFor(
  links: FileLinkSet[],
  ownerId: string | undefined,
  surface: FileLinkSurface,
  range?: { content: string; offset: number },
) {
  if (!ownerId || links.length === 0) {
    return {};
  }
  const matches = indexes.getOrInsertComputed(links, indexLinks).get(linkKey({ ownerId, surface }));
  if (!matches?.length) {
    return {};
  }
  if (!range) {
    return { fileLinks: matches };
  }
  return linksInRange(matches, range);
}
export function linksInRange(matches: FilePathMatch[], range: { content: string; offset: number }) {
  const { offset, content } = range,
    fileLinks = matches
      .filter(({ position }) => position.start >= offset && position.end <= offset + content.length)
      .map((match) => relativeMatch(match, offset));
  return fileLinks.length > 0 ? { fileLinks } : {};
}
