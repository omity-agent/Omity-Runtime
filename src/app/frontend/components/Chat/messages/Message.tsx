import { type ComponentProps, memo } from "react";

import { Body } from "../../Transcript/Body";
import { CopyButton } from "./CopyButton";
import { ForkButton } from "./ForkButton";
import { messageRow } from "./messageRow";
function MessageRow({
  canFork,
  emphasized,
  item,
  ...body
}: ComponentProps<typeof Body> & { canFork: boolean; emphasized: boolean }) {
  const { role } = item,
    { partIndex } = body,
    first = partIndex === undefined || partIndex === 0,
    last = partIndex === undefined || partIndex === item.parts.length - 1,
    copyable = role === "user" || role === "system",
    classes = messageRow({ emphasized, pending: role === "user" && item.pending, role });
  return (
    <article className={classes.root}>
      <div className={classes.inner} data-last={last}>
        <div className={classes.content} data-first={first}>
          <Body item={item} {...body} />
        </div>
        {first && (canFork || copyable) ? (
          <div className={classes.actions}>
            {canFork ? (
              <ForkButton
                className={classes.action}
                messageId={item.id > 0 ? item.id : undefined}
                queuedInputId={item.queuedInputId}
                source="user"
              />
            ) : null}
            {copyable ? (
              <CopyButton className={classes.action} value={item.copyContent ?? item.content} />
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}
export const Message = memo(MessageRow);
