import { del, get, set } from "idb-keyval";

import {
  createPreparationParser,
  emptyPreparation,
  type SessionPreparation,
} from "../../../../contracts/composition/preparation";
import type { PendingAttachment } from "../../../../contracts/composition/submission";
import { browserI18n } from "../../i18n";
import { loadPreparationDraft } from "../client";
import { z } from "../validation";
const key = "omity:session-preparation",
  parsePreparation = createPreparationParser(browserI18n.getFixedT(null, "drafts")),
  snapshotSchema = z.object({ content: z.string(), revision: z.number().int().nonnegative() });
export async function restorePreparation() {
  const [remote, attachments] = await Promise.all([
      loadPreparationDraft(),
      get<PendingAttachment[]>(key),
    ]),
    cached = sessionStorage.getItem(key),
    local = cached === null ? undefined : snapshotSchema.parse(JSON.parse(cached)),
    snapshot = local && local.revision > remote.revision ? local : remote;
  return {
    attachments: attachments ?? [],
    draft: snapshot.content === null ? emptyPreparation() : parsePreparation(snapshot.content),
    revision: snapshot.revision,
  };
}
export function retainPreparation(draft: SessionPreparation, revision: number) {
  const content = JSON.stringify(draft);
  sessionStorage.setItem(key, JSON.stringify({ content, revision }));
  return content;
}
export function retainFiles(attachments: PendingAttachment[]) {
  return attachments.length === 0 ? del(key) : set(key, attachments);
}
