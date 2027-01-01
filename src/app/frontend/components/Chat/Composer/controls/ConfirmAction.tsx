import { LoaderCircle } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "styled-system/css";

import { uiBehavior } from "../../../../presentation/preferences";
import { usePendingAction } from "../../../../services/drafts/useFormSubmission";
import { IconButton } from "../../../ui";
const armed = css({
    _enabled: {
      _hover: { background: "status.error", color: "bg.canvas" },
      background: "status.error",
      color: "bg.canvas",
    },
  }),
  busyIcon = css({ animationStyle: "busy" });
export function ConfirmAction({
  children,
  disabled = false,
  disabledLabel,
  label,
  confirmation,
  onConfirm,
}: {
  children: ReactNode;
  disabled?: boolean;
  disabledLabel?: string;
  label: string;
  confirmation: string;
  onConfirm: () => Promise<void>;
}) {
  const { t } = useTranslation("conversation"),
    [confirming, setConfirming] = useState(false),
    { pending: busy, start } = usePendingAction(onConfirm);
  useEffect(() => {
    if (!confirming) {
      return undefined;
    }
    const timeout = globalThis.setTimeout(() => {
      setConfirming(false);
    }, uiBehavior.confirmWindowMs);
    return () => {
      globalThis.clearTimeout(timeout);
    };
  }, [confirming]);
  const handleClick = useCallback(() => {
      if (busy) {
        return;
      }
      if (!confirming) {
        setConfirming(true);
        return;
      }
      setConfirming(false);
      start();
    }, [busy, confirming, start]),
    resetConfirmation = useCallback(() => setConfirming(false), []),
    description = busy ? t("working") : confirming ? confirmation : label;
  return (
    <IconButton
      aria-busy={busy}
      aria-label={description}
      className={confirming ? armed : undefined}
      disabled={disabled || busy}
      onBlur={resetConfirmation}
      onClick={handleClick}
      title={disabled && disabledLabel ? disabledLabel : description}
      type="button"
      visual="ghost"
    >
      {busy ? <LoaderCircle aria-hidden className={busyIcon} size={16} /> : children}
    </IconButton>
  );
}
