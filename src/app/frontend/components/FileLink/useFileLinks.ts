import { useContext, useEffect, useRef, useState } from "react";

import { type FilePathMatch, relativeMatch } from "../../../../contracts/fileLinks";
import { reportError } from "../../services/errors";
import { SessionContext } from "./context";
import { probeFileLinks } from "./requests";
interface Source {
  sessionId: string;
  text: string;
}
type Result = Source & { matches: FilePathMatch[] };
type Pending = Source & { controller: AbortController };
function applies(source: Source, sessionId: string | undefined, text: string) {
  return (
    source.sessionId === sessionId &&
    (source.text === text || (/[\r\n]$/u.test(source.text) && text.startsWith(source.text)))
  );
}
export function useFileLinks(content: string, streaming = false) {
  const sessionId = useContext(SessionContext),
    text = streaming
      ? content.slice(0, Math.max(content.lastIndexOf("\n"), content.lastIndexOf("\r")) + 1)
      : content,
    pending = useRef<Pending | undefined>(undefined),
    [result, setResult] = useState<Result>(),
    prefix = result && applies(result, sessionId, text) ? result : undefined;
  useEffect(
    () => () => {
      pending.current?.controller.abort();
      pending.current = undefined;
    },
    [],
  );
  useEffect(() => {
    if (pending.current && applies(pending.current, sessionId, text)) {
      return;
    }
    pending.current?.controller.abort();
    pending.current = undefined;
    if (!sessionId || !text || prefix?.text === text) {
      return;
    }
    const controller = new AbortController(),
      offset = prefix?.text.length ?? 0,
      source = { sessionId, text };
    pending.current = { ...source, controller };
    void resolve();
    async function resolve() {
      const { signal } = controller;
      let matches = prefix?.matches ?? [];
      try {
        const found = await probeFileLinks(source.sessionId, text.slice(offset), signal);
        if (found.length > 0) {
          matches = [...matches, ...found.map((match) => relativeMatch(match, -offset))];
        }
      } catch (error) {
        if (!signal.aborted) {
          reportError(error);
        }
      }
      if (!signal.aborted) {
        pending.current = undefined;
        setResult({ ...source, matches });
      }
    }
  }, [prefix, sessionId, text]);
  return prefix?.matches.length ? prefix.matches : undefined;
}
