import type { MermaidConfig } from "mermaid";
import { token } from "styled-system/tokens";

import rendering from "#settings/interface/rendering.yaml";
const root = getComputedStyle(document.documentElement),
  canvas = root.getPropertyValue("--colors-bg-default").trim(),
  panel = root.getPropertyValue("--colors-bg-panel").trim(),
  node = root.getPropertyValue("--colors-bg-emphasized").trim(),
  text = root.getPropertyValue("--colors-fg-default").trim(),
  muted = root.getPropertyValue("--colors-fg-muted").trim();
export const appearance = {
  flowchart: rendering.mermaid.flowchart,
  fontFamily: token.var("fonts.body"),
  look: "classic",
  theme: rendering.mermaid.theme,
  themeVariables: {
    actorLineColor: muted,
    arrowheadColor: muted,
    background: canvas,
    darkMode: true,
    dropShadow: "none",
    edgeLabelBackground: canvas,
    fontSize: getComputedStyle(document.body).fontSize,
    lineColor: muted,
    noteBkgColor: panel,
    noteBorderColor: panel,
    noteTextColor: muted,
    primaryBorderColor: node,
    primaryColor: node,
    primaryTextColor: text,
    secondaryBorderColor: panel,
    secondaryColor: panel,
    secondaryTextColor: text,
    tertiaryBorderColor: panel,
    tertiaryColor: panel,
    tertiaryTextColor: muted,
    useGradient: false,
  },
} satisfies MermaidConfig;
export const diagramStyles = new CSSStyleSheet();
diagramStyles.replaceSync(`
  .node > rect, .cluster > rect, rect.actor { rx: ${token.var("radii.md")}; }
  .edgeLabel rect { opacity: 1; }
  .edgeLabel text { fill: ${token.var("colors.fg.muted")}; }
  ::selection { background: ${token.var("colors.bg.selection")}; }
`);
