import { useCallback, useLayoutEffect, useRef } from "react";

import type { Navigation } from "../../route";
import { pickWorkspacePath, type SessionInfo } from "../../services/client";
import type { useNewSessionDraft } from "../../services/preparation/editorState";
import type { AppSettings } from "../../services/queries";
import { recentWorkspaces } from "../../services/recentWorkspaces";
import { chatPage } from "../Chat/layout";
import { useSessionCreation } from "./editor/submission";
import { MessageStack } from "./MessageStack";
import { ModelFields } from "./ModelFields";
import { CapabilityPanels } from "./options/CapabilityPanels";
import { useSessionPreferences } from "./options/preferences";
import { primaryFields, scroll, scrollContent, setup } from "./setupLayout";
import { RecentWorkspaces, WorkspacePicker } from "./WorkspacePicker";
export function NewSessionPage({
  navigation,
  preparation,
  sessions,
  settings,
}: {
  navigation: Navigation;
  preparation: ReturnType<typeof useNewSessionDraft>;
  sessions: SessionInfo[];
  settings: AppSettings;
}) {
  const {
      draft: { pairs, profile },
      update,
      workspace,
    } = preparation,
    selection = useSessionPreferences(preparation),
    { inputs, handleFormSubmit } = useSessionCreation(preparation, selection, navigation),
    disabled = preparation.loading || inputs.submitting,
    changeWorkspace = useCallback((value: string) => update({ workspace: value }), [update]),
    changeProfile = useCallback((value?: string) => update({ profile: value }), [update]),
    scrollRef = useRef<HTMLDivElement>(null),
    previousPairCountRef = useRef(pairs.length);
  useLayoutEffect(() => {
    const appended = pairs.length > previousPairCountRef.current,
      node = scrollRef.current;
    previousPairCountRef.current = pairs.length;
    if (!node || !appended) {
      return undefined;
    }
    const followTail = () => {
      node.scrollTop = node.scrollHeight;
    };
    followTail();
    const frame = requestAnimationFrame(followTail);
    return () => cancelAnimationFrame(frame);
  }, [pairs.length]);
  return (
    <form className={chatPage} onSubmit={handleFormSubmit}>
      <div className={scroll} ref={scrollRef}>
        <div className={scrollContent}>
          <div className={setup}>
            <div className={primaryFields}>
              <WorkspacePicker
                disabled={disabled}
                workspace={workspace}
                onChange={changeWorkspace}
                onPick={pickWorkspacePath}
              />
              <ModelFields
                availableProfiles={settings.profiles.available}
                disabled={disabled}
                onProfileChange={changeProfile}
                profile={profile}
                selection={selection}
              />
              <RecentWorkspaces
                disabled={disabled}
                items={recentWorkspaces(sessions)}
                onChange={changeWorkspace}
                workspace={workspace}
              />
            </div>
            <CapabilityPanels disabled={disabled} selection={selection} />
          </div>
          <MessageStack disabled={disabled} {...inputs} />
        </div>
      </div>
    </form>
  );
}
