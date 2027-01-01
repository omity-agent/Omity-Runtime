import type { ComponentProps } from "react";
import { useTranslation } from "react-i18next";

import type { FrontendSettings } from "../../services/client";
import { useTranslatedTranscript } from "../../services/translation/useTranslatedTranscript";
import { FileLinkProvider } from "../FileLink/context";
import { Transcript } from "../Transcript";
import { emptyChat } from "./layout";

export function Conversation({
  sessionId,
  translationSettings,
  messages,
  fork,
  onCancelTool,
}: ComponentProps<typeof Transcript> & {
  sessionId: string;
  translationSettings: FrontendSettings["reasoningTranslation"];
}) {
  const { t } = useTranslation("conversation"),
    translated = useTranslatedTranscript(sessionId, messages, translationSettings);
  return messages.length ? (
    <FileLinkProvider sessionId={sessionId}>
      <Transcript key={sessionId} messages={translated} fork={fork} onCancelTool={onCancelTool} />
    </FileLinkProvider>
  ) : (
    <div className={emptyChat}>{t("noMessages")}</div>
  );
}
