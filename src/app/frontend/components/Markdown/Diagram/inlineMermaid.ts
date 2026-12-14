import purify from "dompurify";
import mermaid from "mermaid";
import { nanoid } from "nanoid";
import { css } from "styled-system/css";

import rendering from "#settings/interface/rendering.yaml";

import { localize } from "../../../i18n";
import { appearance } from "./appearance";
import { layoutSources } from "./directions";
const staging = css({
  height: "0",
  overflow: "hidden",
  position: "fixed",
  visibility: "hidden",
  width: "0",
});
mermaid.initialize({
  htmlLabels: false,
  secure: [
    "arrowMarkerAbsolute",
    "htmlLabels",
    "dompurifyConfig",
    "maxEdges",
    "maxTextSize",
    "secure",
    "securityLevel",
    "startOnLoad",
    "suppressErrorRendering",
    "themeCSS",
  ],
  securityLevel: "strict",
  startOnLoad: false,
  suppressErrorRendering: true,
  ...appearance,
});
async function renderLayout(source: string, container: HTMLElement) {
  const { svg } = await mermaid.render(`omity-diagram-${nanoid()}`, source, container),
    fragment = purify.sanitize(svg, {
      ADD_TAGS: ["foreignObject"],
      HTML_INTEGRATION_POINTS: { foreignobject: true },
      RETURN_DOM_FRAGMENT: true,
    }),
    root = fragment?.firstElementChild;
  if (!(root instanceof SVGSVGElement)) {
    throw new TypeError(localize("diagnostics:markdown.svgInvalid"));
  }
  const { width, height } = root.viewBox.baseVal;
  root.style.display = "block";
  root.style.height = "auto";
  root.style.marginInline = "auto";
  root.style.maxWidth = "100%";
  root.style.userSelect = "text";
  if (width > 0) {
    root.style.width = `${width}px`;
    root.style.minWidth = `${width * rendering.mermaid.minimumScale}px`;
  }
  return { height, root, width };
}
type Layout = Awaited<ReturnType<typeof renderLayout>>;
function preferredLayout(first: Layout, second: Layout, available: number) {
  const readableWidth = available / rendering.mermaid.minimumScale;
  if (Math.max(first.width, second.width) <= readableWidth) {
    return first.height <= second.height ? first : second;
  }
  return first.width <= second.width ? first : second;
}
export async function prepareMermaid(code: string, signal: AbortSignal) {
  const container = document.createElement("div");
  container.className = staging;
  container.setAttribute("aria-hidden", "true");
  document.body.append(container);
  try {
    const layouts: Layout[] = [];
    for (const source of layoutSources(code)) {
      signal.throwIfAborted();
      layouts.push(await renderLayout(source, container));
    }
    return (host: HTMLDivElement) => {
      let displayed: SVGSVGElement | undefined;
      const shadow = host.shadowRoot ?? host.attachShadow({ mode: "open" }),
        display = () => {
          const available = host.clientWidth,
            { root } = layouts.reduce((a, b) => preferredLayout(a, b, available));
          if (displayed !== root) {
            shadow.replaceChildren(root.cloneNode(true));
            displayed = root;
          }
        },
        observer = new ResizeObserver(display);
      display();
      observer.observe(host);
      return () => observer.disconnect();
    };
  } finally {
    container.remove();
  }
}
