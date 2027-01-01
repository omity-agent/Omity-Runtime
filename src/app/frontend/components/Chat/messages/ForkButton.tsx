import { GitFork } from "lucide-react";
import { createContext, useCallback, useContext } from "react";
import { useTranslation } from "react-i18next";

import type { ForkPoint } from "../../../../../contracts/commands";
import { reportPromiseErrors } from "../../../services/errors";
import { IconButton } from "../../ui";
export interface ForkActions {
  forkDisabled: boolean;
  onFork: (point: ForkPoint) => Promise<void>;
}
export const ForkContext = createContext<ForkActions | undefined>(undefined);
export function ForkButton({
  className,
  messageId,
  queuedInputId,
  source,
  providerExecuted = false,
}: {
  className?: string;
  providerExecuted?: boolean;
  messageId?: number;
  queuedInputId?: number;
  source: "user" | "input" | "output";
}) {
  const actions = useContext(ForkContext),
    { t } = useTranslation("conversation"),
    unavailable = messageId === undefined && queuedInputId === undefined,
    handleFork = useCallback(() => {
      if (!actions) return;
      if (queuedInputId !== undefined) {
        reportPromiseErrors(actions.onFork({ inputId: queuedInputId, side: "before" }));
      } else if (messageId !== undefined) {
        reportPromiseErrors(
          actions.onFork({ messageId, side: source === "output" ? "after" : "before" }),
        );
      }
    }, [actions, messageId, queuedInputId, source]);
  if (!actions) {
    return null;
  }
  const label =
      source === "user"
        ? t("fork")
        : source === "input"
          ? t("forkBeforeTools")
          : t("forkAfterTools"),
    title = providerExecuted
      ? t("forkProviderExecuted")
      : actions.forkDisabled
        ? t("pauseBeforeFork")
        : unavailable
          ? t(source === "user" ? "forkAwaitingSubmission" : "forkNotReady")
          : label;
  return (
    <IconButton
      aria-label={label}
      className={className}
      disabled={providerExecuted || actions.forkDisabled || unavailable}
      onClick={handleFork}
      title={title}
      type="button"
      visual="ghost"
    >
      <GitFork aria-hidden size={14} />
    </IconButton>
  );
}
