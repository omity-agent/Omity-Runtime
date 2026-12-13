import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "styled-system/css";

import { reportError } from "../../../services/errors";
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
interface DiagramResult {
  code: string;
  language: DiagramLanguage;
  mount?: (host: HTMLDivElement) => () => void;
}
export function Diagram({ code, language }: { code: string; language: DiagramLanguage }) {
  const { t } = useTranslation("conversation"),
    [result, setResult] = useState<DiagramResult>(),
    label = language === "svg" ? "SVG" : "Mermaid";
  useEffect(() => {
    const controller = new AbortController(),
      { signal } = controller,
      render = async () => {
        try {
          const mount =
            language === "svg"
              ? prepareSvg(code)
              : await (await import("./inlineMermaid")).prepareMermaid(code, signal);
          if (!signal.aborted) {
            setResult({ code, language, mount });
          }
        } catch (error: unknown) {
          if (!signal.aborted) {
            reportError(error, { language });
            setResult({ code, language });
          }
        }
      };
    void render();
    return () => controller.abort();
  }, [code, language]);
  if (result?.code !== code || result.language !== language) {
    return <output className={pendingText}>{t("diagram.rendering", { language: label })}</output>;
  }
  const { mount } = result;
  if (!mount) {
    return <p className={errorText}>{t("diagram.invalid", { language: label })}</p>;
  }
  return (
    <figure aria-label={t("diagram.label", { language: label })} className={viewport}>
      <div ref={mount} />
    </figure>
  );
}
