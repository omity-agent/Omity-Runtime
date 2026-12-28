import { useEffect, useRef } from "react";

import {
  attachmentIds,
  attachmentPlaceholder,
  type AttachmentSettings,
  validateAttachmentBatch,
} from "../../../../contracts/composition/attachments";
import { type PendingAttachment } from "../../../../contracts/composition/submission";
import { claimShortId } from "../../../../domain/session/shortId";
import { browserI18n } from "../../i18n";
import { reportError } from "../errors";
const t = browserI18n.getFixedT(null, "attachments");
class PendingAttachments {
  private readonly entries = new Map<string, PendingAttachment>();
  constructor(private settings?: AttachmentSettings) {}
  configure(settings?: AttachmentSettings) {
    this.settings = settings;
  }
  paste(files: File[], contents: readonly string[]) {
    try {
      return this.add(files, contents);
    } catch (error) {
      reportError(error);
      return undefined;
    }
  }
  private add(files: File[], contents: readonly string[]) {
    if (!this.settings) {
      return undefined;
    }
    const retained = this.values(contents).map(({ file }) => file);
    validateAttachmentBatch([...retained, ...files], this.settings, t);
    return files
      .map((file) => {
        const id = claimShortId((candidate) => {
          if (this.entries.has(candidate)) {
            return false;
          }
          this.entries.set(candidate, { file, id: candidate });
          return true;
        });
        return attachmentPlaceholder(id, file.name);
      })
      .join("\n");
  }
  values(contents: readonly string[]) {
    const referenced = attachmentIds(contents);
    return [...this.entries.values()].filter(({ id }) => referenced.has(id));
  }
  restore(attachments: PendingAttachment[]) {
    this.entries.clear();
    for (const attachment of attachments) {
      this.entries.set(attachment.id, attachment);
    }
  }
  clear() {
    this.entries.clear();
  }
}
export function usePendingAttachments(settings?: AttachmentSettings) {
  const attachmentsRef = useRef(new PendingAttachments(settings));
  useEffect(() => {
    attachmentsRef.current.configure(settings);
  }, [settings]);
  return attachmentsRef;
}
