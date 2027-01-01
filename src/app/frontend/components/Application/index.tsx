import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CodeXml, PanelsTopLeft, Plus } from "lucide-react";
import { type MouseEvent, useCallback, useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { navigateLink, pagePath, usePageRouting } from "../../route";
import { useSessionAttention } from "../../services/events/sessionDirectory";
import { useBootstrap } from "../../services/queries";
import { CredentialAction } from "../Access/CredentialAction";
import { MarkdownSourceContext } from "../Markdown/Source";
import { Sidebar } from "../Sidebar";
import { IconButton, LinkButton } from "../ui";
import { usePanelNavigation } from "./navigation";
import { PageRouter } from "./PageRouter";
import { applicationShell } from "./shell";
export function ApplicationShell() {
  const { t } = useTranslation("shell"),
    queryClient = useQueryClient(),
    { data: settings, sessions } = useBootstrap(),
    routing = usePageRouting(sessions, settings !== undefined),
    { page, source, navigate, selectSession } = routing,
    activeSession = page.kind === "session" ? source : undefined,
    createDisabled = page.kind === "new",
    title = source?.title,
    activeId = activeSession?.id,
    { buttonRef, showMain, showSessions, toggle } = usePanelNavigation(pagePath(page)),
    classes = applicationShell({ panel: showSessions ? "sessions" : "main" }),
    sidebarId = useId(),
    [showSource, setShowSource] = useState(false),
    unreadIds = useSessionAttention(queryClient, showSessions ? undefined : activeId),
    sourceLabel = t("markdownSource"),
    toggleLabel = t(showSessions ? "returnToMain" : "sessions"),
    toggleSource = useCallback(() => setShowSource((enabled) => !enabled), [setShowSource]),
    create = useCallback(
      (event: MouseEvent<HTMLAnchorElement>) => {
        navigateLink(event, () => {
          showMain();
          navigate({ kind: "new", initialWorkspace: source?.workspace });
        });
      },
      [navigate, showMain, source],
    ),
    select = useCallback(
      (id: string) => {
        showMain();
        selectSession(id);
      },
      [selectSession, showMain],
    );
  useEffect(() => {
    const brand = t("brand");
    document.title = activeSession
      ? t("sessionWindowTitle", {
          brand,
          status: t(`status.${activeSession.status}`),
          title: activeSession.title,
        })
      : brand;
    return () => {
      document.title = brand;
    };
  }, [activeSession, t]);
  return (
    <div className={classes.root} data-panel={showSessions ? "sessions" : "main"}>
      <header className={classes.toolbar}>
        <IconButton
          aria-controls={sidebarId}
          aria-expanded={showSessions}
          aria-label={toggleLabel}
          className={classes.panelToggle}
          onClick={toggle}
          ref={buttonRef}
          title={toggleLabel}
          visual="ghost"
        >
          {showSessions ? <ArrowLeft aria-hidden /> : <PanelsTopLeft aria-hidden />}
        </IconButton>
        <LinkButton
          aria-disabled={createDisabled || undefined}
          aria-label={t("newSession")}
          data-disabled={createDisabled ? "" : undefined}
          href={createDisabled ? undefined : pagePath({ kind: "new" })}
          iconOnly
          onClick={createDisabled ? undefined : create}
          role={createDisabled ? "link" : undefined}
          title={t("newSession")}
          visual="ghost"
        >
          <Plus aria-hidden size={16} />
        </LinkButton>
        <IconButton
          aria-label={sourceLabel}
          aria-pressed={showSource}
          onClick={toggleSource}
          title={sourceLabel}
          visual={showSource ? "outline" : "ghost"}
        >
          <CodeXml aria-hidden size={16} />
        </IconButton>
        <CredentialAction />
        <span className={classes.caption} title={title}>
          {showSessions ? t("sessions") : (title ?? t("newSession"))}
        </span>
      </header>
      <aside className={classes.sidebar} id={sidebarId}>
        <Sidebar activeId={activeId} sessions={sessions} unreadIds={unreadIds} onSelect={select} />
      </aside>
      <main className={classes.main}>
        <MarkdownSourceContext value={showSource}>
          <PageRouter routing={routing} settings={settings} sessions={sessions} />
        </MarkdownSourceContext>
      </main>
    </div>
  );
}
