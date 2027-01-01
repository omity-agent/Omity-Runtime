import type { ComponentProps } from "react";
import { useTranslation } from "react-i18next";

import type { FrontendSettings } from "../../services/client";
import { ReasoningTranslations } from "../../services/translation";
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
  const { t } = useTranslation("conversation");
  return messages.length ? (
    <FileLinkProvider sessionId={sessionId}>
      <ReasoningTranslations
        key={sessionId}
        messages={messages}
        sessionId={sessionId}
        settings={translationSettings}
      >
        <Transcript messages={messages} fork={fork} onCancelTool={onCancelTool} />
      </ReasoningTranslations>
    </FileLinkProvider>
  ) : (
    <div className={emptyChat}>{t("noMessages")}</div>
  );
}
