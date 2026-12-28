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
  source,
  providerExecuted = false,
}: {
  className?: string;
  providerExecuted?: boolean;
  messageId?: number;
  source: "user" | "input" | "output";
}) {
  const actions = useContext(ForkContext),
    { t } = useTranslation("conversation"),
    handleFork = useCallback(() => {
      if (actions && messageId !== undefined) {
        reportPromiseErrors(
          actions.onFork({ messageId, side: source === "output" ? "after" : "before" }),
        );
      }
    }, [actions, messageId, source]);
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
        : messageId === undefined
          ? t("forkNotReady")
          : label;
  return (
    <IconButton
      aria-label={label}
      className={className}
      disabled={providerExecuted || actions.forkDisabled || messageId === undefined}
      onClick={handleFork}
      title={title}
      type="button"
      visual="ghost"
    >
      <GitFork aria-hidden size={14} />
    </IconButton>
  );
}
