import { CircleStop, LoaderCircle } from "lucide-react";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "styled-system/css";

import { reportPromiseErrors } from "../../services/errors";
import type { ToolCallPhase } from "../../timeline";
import { Badge, IconButton } from "../ui";
const accessory = css({ alignItems: "center", display: "flex", gap: "2" }),
  stopButton = css({
    borderWidth: "0",
    color: "status.tool",
    height: "6",
    minWidth: "6",
    padding: "0",
  });
export function useToolAccessory({
  callId,
  cancellable,
  onCancel,
  phase,
}: {
  callId: string;
  cancellable: boolean;
  onCancel?: (toolCallId: string) => Promise<void>;
  phase: ToolCallPhase;
}) {
  const { t } = useTranslation("conversation"),
    [cancelling, setCancelling] = useState(false),
    handleCancel = useCallback(() => {
      if (!onCancel) return;
      setCancelling(true);
      reportPromiseErrors(cancelTool(callId, onCancel, setCancelling));
    }, [callId, onCancel, setCancelling]);
  return phase === "streaming" || (onCancel && cancellable) ? (
    <span className={accessory}>
      {phase === "streaming" ? <Badge>{t("streaming")}</Badge> : null}
      {onCancel && cancellable ? (
        <IconButton
          aria-label={t("stopTool")}
          className={stopButton}
          disabled={cancelling}
          onClick={handleCancel}
          title={t("stopTool")}
          type="button"
          visual="ghost"
        >
          {cancelling ? (
            <LoaderCircle aria-hidden size={14} />
          ) : (
            <CircleStop aria-hidden size={14} />
          )}
        </IconButton>
      ) : null}
    </span>
  ) : undefined;
}
async function cancelTool(
  callId: string,
  onCancel: (toolCallId: string) => Promise<void>,
  setCancelling: (cancelling: boolean) => void,
) {
  try {
    await onCancel(callId);
  } catch (error: unknown) {
    setCancelling(false);
    throw error;
  }
}
