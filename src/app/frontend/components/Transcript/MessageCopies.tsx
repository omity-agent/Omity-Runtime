import { isEqual } from "es-toolkit";
import {
  type Ref,
  type RefObject,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useState,
} from "react";
import { css } from "styled-system/css";
import type { VirtualizerHandle } from "virtua";

import { conversationLane } from "../Chat/layout";
import { CopyButton } from "../Chat/messages/CopyButton";
import type { MessageSpan } from "./segments";

const boundary = css({
    insetBlockStart: "0",
    insetInlineStart: "0",
    pointerEvents: "none",
    position: "absolute",
    width: "full",
    zIndex: "pinned",
  }),
  inset = css(conversationLane, { height: "full", paddingBlock: "2" }),
  toolbar = css({
    display: "flex",
    insetBlockStart: "2",
    justifyContent: "flex-end",
    position: "sticky",
  }),
  button = css({ color: "speaker.assistant", pointerEvents: "auto" });
interface Placement {
  key: string;
  style: { height: number; top: number };
  value: string;
}

function visibleCopies(handle: VirtualizerHandle, rows: MessageSpan[]) {
  const copies: Placement[] = [],
    { scrollOffset, viewportSize } = handle,
    end = handle.findItemIndex(scrollOffset + viewportSize);
  for (let index = handle.findItemIndex(scrollOffset); index <= end;) {
    const span = rows[index];
    if (!span) break;
    const {
      first,
      last,
      props: { item },
    } = span;
    if (item.role === "assistant") {
      const top = handle.getItemOffset(first),
        height = handle.getItemOffset(last) + handle.getItemSize(last) - top;
      copies.push({
        key: item.key,
        style: { height, top },
        value: item.copyContent ?? item.content,
      });
    }
    index = last + 1;
  }
  return copies;
}

export function MessageCopies({
  handleRef,
  ref,
  rows,
}: {
  handleRef: RefObject<VirtualizerHandle | null>;
  ref: Ref<() => void>;
  rows: MessageSpan[];
}) {
  const [copies, setCopies] = useState<Placement[]>([]),
    update = useCallback(() => {
      const handle = handleRef.current;
      if (!handle) return;
      const next = visibleCopies(handle, rows);
      setCopies((current) => (isEqual(current, next) ? current : next));
    }, [handleRef, rows, setCopies]);
  useImperativeHandle(ref, () => update, [update]);
  useLayoutEffect(update, [update]);
  return copies.map(({ key, style, value }) => (
    <div className={boundary} data-message-actions={key} key={key} style={style}>
      <div className={inset}>
        <div className={toolbar}>
          <CopyButton className={button} value={value} />
        </div>
      </div>
    </div>
  ));
}
