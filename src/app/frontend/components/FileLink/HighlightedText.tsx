import { chunkBy } from "es-toolkit";
import { Fragment } from "react";
import { css } from "styled-system/css";

import type { FilePathMatch } from "../../../../contracts/fileLinks";
import type { HighlightToken } from "../HighlightedCode/background/tokenization";
import { FileLinkMenu } from "./Menu";
const pathText = css({ textStyle: "pathUnderline" });
interface HighlightPiece extends HighlightToken {
  link?: FilePathMatch;
  start?: number;
}
export function HighlightedText({
  tokens,
  matches,
}: {
  tokens: HighlightToken[];
  matches: FilePathMatch[];
}) {
  if (matches.length === 0) {
    return tokens.map((token, index) => (token.style ? tokenNode(token, index) : token.text));
  }
  const pieces = splitTokens(tokens, matches);
  return chunkBy(pieces, ({ link }) => link).map((group) => {
    const { link, start } = group[0]!,
      children = group.map(tokenNode);
    return link ? (
      <FileLinkMenu decoration="tokens" key={start} kind={link.kind} path={link.path}>
        {children}
      </FileLinkMenu>
    ) : (
      <Fragment key={start}>{children}</Fragment>
    );
  });
}
function splitTokens(tokens: HighlightToken[], matches: FilePathMatch[]) {
  const links = nonOverlapping(matches),
    pieces: HighlightPiece[] = [];
  let index = 0,
    offset = 0;
  for (const token of tokens) {
    const tokenEnd = offset + token.text.length;
    let start = offset;
    while (start < tokenEnd) {
      const match = links[index];
      if (match && match.position.end <= start) {
        index += 1;
        continue;
      }
      const link = match && match.position.start <= start ? match : undefined,
        end = Math.min(tokenEnd, link?.position.end ?? match?.position.start ?? tokenEnd);
      pieces.push({
        link,
        start,
        style: token.style,
        text: token.text.slice(start - offset, end - offset),
      });
      start = end;
    }
    offset = tokenEnd;
  }
  return pieces;
}
function nonOverlapping(matches: FilePathMatch[]) {
  let end = -1;
  return matches
    .toSorted(
      (left, right) =>
        left.position.start - right.position.start || right.position.end - left.position.end,
    )
    .filter((match) => {
      if (match.position.start < end) {
        return false;
      }
      ({ end } = match.position);
      return true;
    });
}
function tokenNode(token: HighlightPiece, index: number) {
  return (
    <span
      className={token.link ? pathText : undefined}
      key={token.start ?? index}
      style={token.style}
    >
      {token.text}
    </span>
  );
}
