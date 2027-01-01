import { isEqual } from "es-toolkit";
import { type MouseEvent, startTransition, useCallback, useEffect, useRef, useState } from "react";

import { forkMaterializationBody, type ForkPoint } from "../../contracts/commands";
import type { SessionInfo } from "../../contracts/events";
export function navigateLink(
  event: Pick<
    MouseEvent<HTMLAnchorElement>,
    "altKey" | "button" | "ctrlKey" | "defaultPrevented" | "metaKey" | "preventDefault" | "shiftKey"
  >,
  navigate: () => void,
) {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return;
  }
  event.preventDefault();
  navigate();
}
export interface ForkPage {
  point: ForkPoint;
  kind: "fork";
  sourceSessionId: string;
}
export type Page =
  ForkPage | { kind: "new"; initialWorkspace?: string } | { kind: "session"; id: string };
const newPage: Extract<Page, { kind: "new" }> = { kind: "new" },
  forkPrefix = "/fork/",
  sessionPrefix = "/sessions/";
function readPage(): Page {
  return pageFromHash(globalThis.location.hash);
}
function pageFromHash(hash: string): Page {
  const path = hash.startsWith("#") ? hash.slice(1) : hash;
  if (path === "/new") {
    return newPage;
  }
  if (path.startsWith(sessionPrefix)) {
    const id = decodeURIComponent(path.slice(sessionPrefix.length));
    if (id) {
      return { id, kind: "session" };
    }
  }
  if (path.startsWith(forkPrefix)) {
    const [source, id, edge, extra] = path.slice(forkPrefix.length).split("/"),
      point = forkMaterializationBody.safeParse(
        edge === "queued"
          ? { inputId: Number(id), side: "before" }
          : { messageId: Number(id), side: edge ?? "before" },
      );
    if (source && extra === undefined && edge !== "before" && point.success) {
      return forkPage(decodeURIComponent(source), point.data);
    }
  }
  return newPage;
}
export function pagePath(page: Page) {
  if (page.kind === "new") {
    return "#/new";
  }
  if (page.kind === "fork") {
    const { point } = page,
      target =
        "inputId" in point
          ? `${point.inputId.toString()}/queued`
          : `${point.messageId.toString()}${point.side === "after" ? "/after" : ""}`;
    return `#/fork/${encodeURIComponent(page.sourceSessionId)}/${target}`;
  }
  return `#/sessions/${encodeURIComponent(page.id)}`;
}
function writePage(page: Page, replace = false) {
  const path = pagePath(page);
  if (globalThis.location.hash === path) {
    return;
  }
  const method = replace ? "replaceState" : "pushState";
  globalThis.history[method](null, "", path);
}
export function sessionPage(id: string): Page {
  return { id, kind: "session" };
}
export function forkPage(sourceSessionId: string, point: ForkPoint): ForkPage {
  return { kind: "fork", point, sourceSessionId };
}
export type Navigation = Pick<ReturnType<typeof usePageRouting>, "captureNavigation" | "navigate">;
export function usePageRouting(sessions: SessionInfo[], ready: boolean) {
  "use no memo";
  const [requestedPage, setRequestedPage] = useState(readPage),
    revision = useRef<symbol>(undefined),
    sourceId =
      requestedPage.kind === "session"
        ? requestedPage.id
        : requestedPage.kind === "fork"
          ? requestedPage.sourceSessionId
          : undefined,
    source = sourceId ? sessions.find(({ id }) => id === sourceId) : undefined,
    page = ready && sourceId && !source ? newPage : requestedPage,
    navigate = useCallback((nextPage: Page, replace: boolean | "history" = false) => {
      if (replace !== "history") {
        writePage(nextPage, replace);
      }
      revision.current = Symbol();
      startTransition(() => setRequestedPage(nextPage));
    }, []),
    selectSession = useCallback((id: string) => navigate(sessionPage(id)), [navigate]),
    captureNavigation = useCallback((expectedPage?: Page) => {
      const currentRevision = revision.current,
        { hash } = globalThis.location,
        matchesPage = expectedPage === undefined || isEqual(pageFromHash(hash), expectedPage);
      return () =>
        matchesPage && revision.current === currentRevision && globalThis.location.hash === hash;
    }, []);
  useEffect(() => {
    const syncPage = () => navigate(readPage(), "history");
    globalThis.addEventListener("popstate", syncPage);
    return () => {
      globalThis.removeEventListener("popstate", syncPage);
    };
  }, [navigate]);
  useEffect(() => {
    if (requestedPage !== page && isEqual(readPage(), requestedPage)) {
      navigate(page, true);
    }
  }, [navigate, page, requestedPage]);
  return { captureNavigation, navigate, page, selectSession, source };
}
