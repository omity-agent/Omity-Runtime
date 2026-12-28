import { z } from "zod";

import { composerDraftBody } from "../../contracts/commands";
import { createPreparationParser } from "../../contracts/composition/preparation";
import { serverI18n } from "../../i18n/server";
const t = serverI18n.getFixedT(null, "drafts");
export const parsePreparation = createPreparationParser(t);
const preparationContentSchema = z.string().superRefine((content, context) => {
  try {
    parsePreparation(content);
  } catch (error) {
    context.addIssue({
      code: "custom",
      message: t("invalidDraft", {
        message: error instanceof Error ? error.message : String(error),
      }),
    });
  }
});

export const preparationDraftBody = composerDraftBody.extend({
  content: preparationContentSchema,
});
