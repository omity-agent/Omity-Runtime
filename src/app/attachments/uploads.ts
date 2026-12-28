import { rm } from "node:fs/promises";

import {
  attachmentIds,
  type AttachmentSettings,
  fileSuffix,
  replaceAttachmentPlaceholders,
  validateAttachmentBatch,
} from "../../contracts/composition/attachments";
import { type PendingAttachment } from "../../contracts/composition/submission";
import { DomainError } from "../../failures/domain";
import { serverI18n } from "../../i18n/server";
import { ensureTempDirectory } from "../../infrastructure/configuration/storagePaths";
import { writeUniqueFile } from "../../infrastructure/exclusiveCreation";
const t = serverI18n.getFixedT(null, "attachments");
export async function withSavedAttachments<Result>(
  settings: AttachmentSettings,
  tempKey: string,
  contents: readonly string[],
  attachments: PendingAttachment[],
  consume: (rewrite: (content: string) => string) => Result | Promise<Result>,
) {
  await using rollback = new AsyncDisposableStack();
  const referenced = attachmentIds(contents),
    selected = attachments.filter(({ id }) => referenced.has(id)),
    paths = new Map<string, string>();
  validateSelected(selected, referenced, settings);
  if (selected.length > 0) {
    const directory = ensureTempDirectory(`${tempKey}/attachments`);
    for (const { id, file } of selected) {
      const bytes = new Uint8Array(await file.arrayBuffer()),
        path = await writeUniqueFile(directory, fileSuffix(file.name), bytes);
      rollback.defer(() => rm(path, { force: true }));
      paths.set(id, path);
    }
  }
  const result = await consume((content) =>
    replaceAttachmentPlaceholders(content, (id) => {
      const path = paths.get(id);
      if (path === undefined) {
        throw missingAttachment(id);
      }
      return path.replaceAll("\\", "/");
    }),
  );
  rollback.move();
  return result;
}
function validateSelected(
  selected: PendingAttachment[],
  referenced: Set<string>,
  settings: AttachmentSettings,
) {
  const ids = new Set<string>();
  for (const attachment of selected) {
    if (ids.has(attachment.id)) {
      throw new DomainError(
        "ATTACHMENT_INVALID",
        t("duplicateId", { attachmentId: attachment.id }),
      );
    }
    ids.add(attachment.id);
  }
  validateAttachmentBatch(
    selected.map(({ file }) => file),
    settings,
    t,
  );
  for (const id of referenced) {
    if (!ids.has(id)) {
      throw missingAttachment(id);
    }
  }
}
function missingAttachment(attachmentId: string) {
  return new DomainError("ATTACHMENT_INVALID", t("referencedFileMissing", { attachmentId }));
}
