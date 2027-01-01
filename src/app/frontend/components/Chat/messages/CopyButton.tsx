import { Check, Copy } from "lucide-react";
import { memo, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { css, cx } from "styled-system/css";

import { uiBehavior } from "../../../presentation/preferences";
import { reportPromiseErrors } from "../../../services/errors";
import { IconButton } from "../../ui";
const button = css({
  borderWidth: "0",
  flexShrink: 0,
});
function CopyAction({ className, value }: { className?: string; value: string }) {
  const { t } = useTranslation("conversation"),
    [copied, setCopied] = useState(0),
    label = t(copied ? "copied" : "copy"),
    handleCopy = useCallback(() => {
      async function copy() {
        await navigator.clipboard.writeText(value);
        setCopied((count) => count + 1);
      }
      reportPromiseErrors(copy());
    }, [setCopied, value]);
  useEffect(() => {
    if (!copied) return undefined;
    const timeout = setTimeout(() => setCopied(0), uiBehavior.copyFeedbackMs);
    return () => clearTimeout(timeout);
  }, [copied]);
  return (
    <IconButton
      aria-label={label}
      className={cx(button, className)}
      disabled={!value}
      onClick={handleCopy}
      title={label}
      type="button"
      visual="ghost"
    >
      {copied ? <Check size={14} /> : <Copy size={14} />}
    </IconButton>
  );
}
export const CopyButton = memo(CopyAction);
