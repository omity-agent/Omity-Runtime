import { setTimeout as sleep } from "node:timers/promises";

import { raceSignal } from "race-signal";
import { z } from "zod";

import { localize } from "../../i18n/server";
import { codexProtocol } from "./protocol";
const versionSchema = z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u),
  packageMetadataSchema = z.object({ version: versionSchema });
type CodexVersionFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export function createCodexVersionResolver(
  options: { codexVersion: string } | { retryDelayMs: number },
  fetcher: CodexVersionFetch = globalThis.fetch,
) {
  if ("codexVersion" in options) {
    const version = versionSchema.parse(options.codexVersion);
    return () => Promise.resolve(version);
  }
  let pending: { signal?: AbortSignal; result: Promise<string> } | undefined;
  return async (signal?: AbortSignal): Promise<string> => {
    for (;;) {
      signal?.throwIfAborted();
      const lookup = (pending ??= {
        signal,
        result: fetchLatestCodexVersion(fetcher, options.retryDelayMs, signal),
      });
      try {
        return await raceSignal(lookup.result, signal);
      } catch (error) {
        if (pending === lookup && (lookup.signal?.aborted || !signal?.aborted)) {
          pending = undefined;
        }
        if (!lookup.signal?.aborted || signal?.aborted) {
          throw error;
        }
      }
    }
  };
}

async function fetchLatestCodexVersion(
  fetcher: CodexVersionFetch,
  delayMs: number,
  signal?: AbortSignal,
) {
  for (;;) {
    signal?.throwIfAborted();
    let response: Response | undefined;
    try {
      response = await fetcher(codexProtocol.npmLatestUrl, {
        cache: "no-store",
        headers: { accept: "application/json" },
        redirect: "error",
        signal,
      });
      if (response.ok) {
        const metadata: unknown = await response.json();
        return packageMetadataSchema.parse(metadata).version;
      }
      await response.body?.cancel();
      throw new Error(
        localize("network:codex.latestVersionFetchFailed", {
          status: response.status.toString(),
        }),
      );
    } catch (error) {
      signal?.throwIfAborted();
      if (
        error instanceof z.ZodError ||
        error instanceof SyntaxError ||
        (response &&
          !response.ok &&
          response.status !== 408 &&
          response.status !== 429 &&
          response.status < 500)
      ) {
        throw error;
      }
      console.warn(
        localize("network:codex.retryVersionLookup", { delayMs: delayMs.toString() }),
        error,
      );
      await sleep(delayMs, undefined, { signal });
    }
  }
}
