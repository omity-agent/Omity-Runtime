import purify from "dompurify";

import { localize } from "../../../i18n";

export function prepareSvg(code: string) {
  const { documentElement } = new DOMParser().parseFromString(code, "image/svg+xml");
  if (
    documentElement.localName !== "svg" ||
    (documentElement.namespaceURI !== null &&
      documentElement.namespaceURI !== "http://www.w3.org/2000/svg")
  ) {
    throw new Error(localize("diagnostics:markdown.svgInvalid"));
  }
  const fragment = purify.sanitize(documentElement.outerHTML, {
      ADD_TAGS: ["use"],
      FORBID_TAGS: ["a", "animateMotion", "animateTransform", "animateColor"],
      RETURN_DOM_FRAGMENT: true,
      USE_PROFILES: { svg: true, svgFilters: true },
    }),
    root = fragment?.firstElementChild;
  if (!(root instanceof SVGSVGElement)) {
    throw new TypeError(localize("diagnostics:markdown.svgInvalid"));
  }
  for (const element of root.querySelectorAll(String.raw`[href], [xlink\:href]`)) {
    for (const name of ["href", "xlink:href"]) {
      if (!element.getAttribute(name)?.startsWith("#")) {
        element.removeAttribute(name);
      }
    }
  }
  const { width, height } = root.viewBox.baseVal;
  if (width > 0 && height > 0) {
    if (!root.hasAttribute("width")) {
      root.setAttribute("width", String(width));
    }
    root.style.height = "auto";
  }
  root.style.display = "block";
  root.style.maxWidth = "100%";
  root.style.userSelect = "text";
  return (host: HTMLDivElement) => {
    const shadow = host.shadowRoot ?? host.attachShadow({ mode: "open" });
    shadow.replaceChildren(root.cloneNode(true));
    return () => shadow.replaceChildren();
  };
}
