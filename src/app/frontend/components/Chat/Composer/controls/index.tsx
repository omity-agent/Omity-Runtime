import { BrushCleaning, Trash2 } from "lucide-react";
import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";

import { isRunningStatus } from "../../../../../../domain/session/control";
import { clearTemporaryFiles, type SessionInfo } from "../../../../services/client";
import { ContextUsage } from "../../ContextUsage";
import type { ComposerProps } from "../props";
import { ActionPanel } from "./ActionPanel";
import { ConfirmAction } from "./ConfirmAction";
import { ProfileAction } from "./ProfileAction";
import { RuntimeControl } from "./RuntimeControl";
import { SubmitButton } from "./SubmitButton";
export function Actions({
  session,
  settings,
  usage,
  disabled,
  busy,
  submitDisabled,
  submitLabel,
  onDelete,
  onControl,
}: Pick<ComposerProps, "settings" | "usage"> & {
  session?: SessionInfo;
  disabled: boolean;
  busy: boolean;
  submitDisabled: boolean;
  submitLabel: string;
  onDelete: ComposerProps["actions"]["remove"];
  onControl: ComposerProps["actions"]["control"];
}) {
  const { t } = useTranslation("conversation"),
    sessionId = session?.id,
    running = isRunningStatus(session?.status),
    { cacheHitWarningRatio } = settings.frontend,
    cleanup = useCallback(async () => {
      if (sessionId) {
        const { skipped } = await clearTemporaryFiles(sessionId);
        if (skipped.length > 0) {
          console.warn(t("cleanupSkipped", { count: skipped.length }), skipped);
        }
      }
    }, [sessionId, t]),
    footer = useMemo(
      () => <ContextUsage cacheHitWarningRatio={cacheHitWarningRatio} usage={usage} />,
      [cacheHitWarningRatio, usage],
    );
  return (
    <ActionPanel footer={footer}>
      <ConfirmAction
        confirmation={t("confirmDelete")}
        disabled={busy || running}
        disabledLabel={t("pauseBeforeDelete")}
        label={t("deleteSession")}
        onConfirm={onDelete}
      >
        <Trash2 aria-hidden size={16} />
      </ConfirmAction>
      {sessionId ? (
        <ConfirmAction
          confirmation={t("confirmCleanup")}
          label={t("clearTemporaryFiles")}
          onConfirm={cleanup}
        >
          <BrushCleaning aria-hidden size={16} />
        </ConfirmAction>
      ) : null}
      <RuntimeControl
        controlDisabled={disabled}
        onControl={onControl}
        sessionStatus={session?.status ?? "paused"}
        stepAvailable={session?.stepAvailable}
      />
      {session ? (
        <ProfileAction
          sessionId={session.id}
          availableProfiles={settings.profiles.available}
          currentProfile={session.profile}
          disabled={disabled || running}
        />
      ) : null}
      <SubmitButton disabled={submitDisabled} label={submitLabel} />
    </ActionPanel>
  );
}
