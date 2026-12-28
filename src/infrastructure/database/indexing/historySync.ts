import type { Database } from "bun:sqlite";

import { type ConversationMessage } from "../../../domain/conversation/messages";
import { type MessageDelta, type ProgressUpdate } from "../../../domain/execution/cursor";
import { saveProgress } from "../records/execution/runs/progress";
import { clearCompletedCancellations } from "../records/execution/toolCancellations";
import { touchSessionRecord } from "../records/session/metadata";
import {
  clearMessageLinks,
  clearStreamLinks,
  writeFileLinkSets,
} from "../records/transcript/matchedFiles";
import { prepareMessageDelta, prepareMessageSync } from "../records/transcript/messages/sync";
import { finishToolStreams } from "../records/transcript/toolCompletion";
import { runTransaction } from "../sqlite/connection";
import { messageFileLinkSources } from "./messageSources";
import type { FileLinkIndexer } from "./surfaceIndexer";
export async function syncIndexedHistory(options: {
  db: Database;
  fileLinks: FileLinkIndexer;
  messages: ConversationMessage[];
  sessionId: string;
  workspace: string;
  change?: MessageDelta & ProgressUpdate;
}) {
  const { change } = options,
    history = change
      ? prepareMessageDelta(options.db, options.sessionId, options.messages, change)
      : prepareMessageSync(options.db, options.sessionId, options.messages),
    prepared = await options.fileLinks.prepareHistory({ ...options, updated: history.updated }),
    obsoleteOwners = messageFileLinkSources(history.previous).map((source) => source.ownerId),
    finished = runTransaction(options.db, () => {
      history.commit();
      clearMessageLinks(
        options.db,
        options.sessionId,
        prepared.replaceAll ? undefined : obsoleteOwners,
      );
      const clearedLinks = clearStreamLinks(options.db, options.sessionId);
      writeFileLinkSets(options.db, options.sessionId, prepared.links);
      const streams = finishToolStreams(
        options.db,
        options.sessionId,
        change ? history.updated : options.messages,
      );
      clearCompletedCancellations(
        options.db,
        options.sessionId,
        change ? history.updated : options.messages,
      );
      if (history.changed || streams.changed || clearedLinks > 0) {
        touchSessionRecord(options.db, options.sessionId);
      }
      if (change) {
        saveProgress(options.db, options.sessionId, change);
      }
      return streams.events;
    });
  prepared.commit();
  return {
    finished,
    position: history.changed ? history.position : undefined,
    userMessagesChanged:
      history.previous.some((message) => message?.role === "user") ||
      history.updated.some((message) => message?.role === "user"),
  };
}
