import { limitAsync } from "es-toolkit";
import { findExistingPaths, MAX_LEVEL } from "pathprobe";
import { z } from "zod";

import transcript from "#settings/runtime/transcript.yaml";

import type { FilePathMatch } from "../../contracts/fileLinks";

const { fileLinks } = z
  .object({ fileLinks: z.object({ maxConcurrentProbes: z.number().int().positive() }) })
  .parse(transcript);

export const probeFileLinks = limitAsync(
  async (text: string, workspace: string, signal: AbortSignal): Promise<FilePathMatch[]> => {
    signal.throwIfAborted();
    return findExistingPaths({
      directories: [workspace],
      level: MAX_LEVEL - 1,
      respectIgnore: true,
      searchHidden: false,
      text,
    });
  },
  fileLinks.maxConcurrentProbes,
);
