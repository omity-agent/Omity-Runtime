import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "styled-system/css";

import { localize } from "../../../i18n";
import { reportError } from "../../../services/errors";
const viewport = css({
    minWidth: "0",
    overflowX: "auto",
    overscrollBehaviorX: "contain",
    width: "full",
  }),
  image = css({
    display: "block",
    height: "auto",
    justifySelf: "start",
    maxWidth: "full",
  }),
  errorText = css({ color: "status.error" }),
  pendingText = css({ color: "fg.muted" }),
  svgNamespace = "http://www.w3.org/2000/svg";
type DiagramLanguage = "mermaid" | "svg";
interface DiagramResult {
  code: string;
  language: DiagramLanguage;
  mount?: (host: HTMLDivElement) => () => void;
  image?: { alt?: string; src: string; width?: number; height?: number };
}
export function Diagram({ code, language }: { code: string; language: DiagramLanguage }) {
  const { t } = useTranslation("conversation"),
    [result, setResult] = useState<DiagramResult>(),
    label = language === "svg" ? "SVG" : "Mermaid",
    showError = useCallback(() => setResult({ code, language }), [code, language, setResult]);
  useEffect(() => {
    const controller = new AbortController(),
      { signal } = controller,
      render = async () => {
        try {
          if (language === "svg") {
            setResult({ code, image: svgImage(code), language });
            return;
          }
          const { prepareMermaid } = await import("./inlineMermaid"),
            mount = await prepareMermaid(code, signal);
          if (!signal.aborted) {
            setResult({ code, language, mount });
          }
        } catch (error: unknown) {
          if (!signal.aborted) {
            reportError(error, { language });
            showError();
          }
        }
      };
    void render();
    return () => controller.abort();
  }, [code, language, showError]);
  if (result?.code !== code || result.language !== language) {
    return <output className={pendingText}>{t("diagram.rendering", { language: label })}</output>;
  }
  const { mount, image: renderedImage } = result;
  if (mount) {
    return (
      <figure aria-label={t("diagram.label", { language: label })} className={viewport}>
        <div ref={mount} />
      </figure>
    );
  }
  if (!renderedImage) {
    return <p className={errorText}>{t("diagram.invalid", { language: label })}</p>;
  }
  const { alt, height, src, width } = renderedImage;
  return (
    <img
      alt={alt ?? t("diagram.label", { language: label })}
      className={image}
      height={height}
      onError={showError}
      src={src}
      width={width}
    />
  );
}
function svgImage(markup: string) {
  const { documentElement: root } = new DOMParser().parseFromString(markup, "image/svg+xml");
  if (
    root.localName !== "svg" ||
    (root.namespaceURI !== svgNamespace && root.namespaceURI !== null)
  ) {
    throw new Error(localize("diagnostics:markdown.svgInvalid"));
  }
  if (root.namespaceURI === null) {
    root.setAttribute("xmlns", svgNamespace);
  }
  const [, , viewWidth, viewHeight] =
    root
      .getAttribute("viewBox")
      ?.trim()
      .split(/[\s,]+/u) ?? [];
  return {
    alt: root.querySelector(":scope > title")?.textContent.trim() || undefined,
    height: pixelDimension(root.getAttribute("height")) ?? pixelDimension(viewHeight),
    src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(root.outerHTML)}`,
    width: pixelDimension(root.getAttribute("width")) ?? pixelDimension(viewWidth),
  };
}
function pixelDimension(value?: string | null) {
  const size = Number(value?.trim().replace(/px$/u, ""));
  return Number.isFinite(size) && size > 0 ? Math.ceil(size) : undefined;
}
