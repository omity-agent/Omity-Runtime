import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { css } from "styled-system/css";

import { prepareSvg } from "./inlineSvg";
const viewport = css({
    contain: "paint",
    minWidth: "0",
    overflowX: "auto",
    overscrollBehaviorX: "contain",
    width: "full",
  }),
  errorText = css({ color: "status.error" }),
  pendingText = css({ color: "fg.muted" });
type DiagramLanguage = "mermaid" | "svg";
export function Diagram({ code, language }: { code: string; language: DiagramLanguage }) {
  const { t } = useTranslation("conversation"),
    label = language === "svg" ? "SVG" : "Mermaid",
    { data: mount, isPending } = useQuery({
      meta: { diagnosticKey: ["diagram", language] },
      queryFn: async ({ signal }) => {
        if (language === "svg") {
          return prepareSvg(code);
        }
        const { prepareMermaid } = await import("./inlineMermaid");
        signal.throwIfAborted();
        return prepareMermaid(code, signal);
      },
      queryKey: ["diagram", language, code],
      retry: false,
      staleTime: Infinity,
    });
  if (isPending) {
    return <output className={pendingText}>{t("diagram.rendering", { language: label })}</output>;
  }
  if (!mount) {
    return <p className={errorText}>{t("diagram.invalid", { language: label })}</p>;
  }
  return (
    <figure aria-label={t("diagram.label", { language: label })} className={viewport}>
      <div ref={mount} />
    </figure>
  );
}
