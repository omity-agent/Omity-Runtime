import type { TimelineMessage } from "../../../timeline";
import { Body } from "../../Transcript/Body";
import { CopyButton } from "./CopyButton";
import { ForkButton } from "./ForkButton";
import { messageRow } from "./messageRow";
export function Message({
  canFork,
  emphasized,
  item,
  latestReasoningIndex,
  latestToolIndex,
  onCancelTool,
  partIndex,
}: {
  canFork: boolean;
  emphasized: boolean;
  item: TimelineMessage;
  latestReasoningIndex?: number;
  latestToolIndex?: number;
  onCancelTool?: (toolCallId: string) => Promise<void>;
  partIndex?: number;
}) {
  const { role } = item,
    first = partIndex === undefined || partIndex === 0,
    last = partIndex === undefined || partIndex === item.parts.length - 1,
    copyable = role === "user" || role === "system",
    classes = messageRow({ emphasized, pending: role === "user" && item.pending, role });
  return (
    <article className={classes.root}>
      <div className={classes.inner} data-last={last}>
        <div className={classes.content} data-first={first}>
          <Body
            item={item}
            latestReasoningIndex={latestReasoningIndex}
            latestToolIndex={latestToolIndex}
            onCancelTool={onCancelTool}
            partIndex={partIndex}
          />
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
