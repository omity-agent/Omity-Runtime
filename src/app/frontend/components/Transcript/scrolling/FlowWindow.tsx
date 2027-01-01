import { type CSSProperties, useMemo } from "react";
import { css } from "styled-system/css";
import type { CustomContainerComponentProps, CustomItemComponentProps } from "virtua";

import { localize } from "../../../i18n";
const row = css({
  // eslint-disable-next-line @pandacss/no-margin-properties -- This virtual offset represents unmounted rows, not spacing between rendered items.
  "&:first-child": { marginBlockStart: "var(--window-offset)" },
  flexShrink: 0,
});
export function FlowWindow({ children, ref, style }: CustomContainerComponentProps) {
  const layout = useMemo<CSSProperties>(
    () => ({ ...style, display: "flex", flexDirection: "column", pointerEvents: "auto" }),
    [style],
  );
  return (
    <div ref={ref} style={layout}>
      {children}
    </div>
  );
}
export function FlowItem({ children, index, ref, style }: CustomItemComponentProps) {
  const placement = useMemo(() => {
    const { top, ...geometry } = style;
    if (typeof top !== "number") {
      throw new TypeError(localize("diagnostics:transcript.virtualOffsetMissing"));
    }
    return {
      ...geometry,
      "--window-offset": `${top.toString()}px`,
      position: "relative",
    } as const;
  }, [style]);
  return (
    <div className={row} data-transcript-index={index} ref={ref} style={placement}>
      {children}
    </div>
  );
}
