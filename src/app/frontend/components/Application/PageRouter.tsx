import { useTranslation } from "react-i18next";

import { pagePath, type usePageRouting } from "../../route";
import type { SessionInfo } from "../../services/client";
import { useNewSessionDraft } from "../../services/preparation/editorState";
import type { AppSettings } from "../../services/queries";
import { ForkPage } from "../Chat/ForkPage";
import { chatPage, emptyChat } from "../Chat/layout";
import { SessionPage } from "../Chat/SessionPage";
import { NewSessionPage } from "../NewSession";

interface PageProps {
  routing: ReturnType<typeof usePageRouting>;
  settings: AppSettings;
  sessions: SessionInfo[];
}

export function PageRouter({
  routing,
  settings,
  sessions,
}: Omit<PageProps, "settings"> & { settings?: AppSettings }) {
  const { t } = useTranslation("shell");
  return settings ? (
    <PageContent routing={routing} settings={settings} sessions={sessions} />
  ) : (
    <div className={chatPage}>
      <div className={emptyChat}>{t("empty")}</div>
    </div>
  );
}

function PageContent({ routing, settings, sessions }: PageProps) {
  const { page, source } = routing,
    preparation = useNewSessionDraft(
      settings,
      page.kind === "new" ? page.initialWorkspace : undefined,
    );
  if (page.kind === "new" || !source) {
    return (
      <NewSessionPage
        settings={settings}
        navigation={routing}
        preparation={preparation}
        sessions={sessions}
      />
    );
  }
  return page.kind === "session" ? (
    <SessionPage key={source.id} session={source} navigation={routing} settings={settings} />
  ) : (
    <ForkPage
      key={pagePath(page)}
      page={page}
      readOnly={Boolean(source.parentId)}
      navigation={routing}
      settings={settings}
    />
  );
}
