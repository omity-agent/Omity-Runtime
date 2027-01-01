import { type ComponentProps, useDeferredValue, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { css } from "styled-system/css";
import { Virtualizer } from "virtua";

import { transcriptWindow } from "../../presentation/preferences";
import type { TimelineMessage } from "../../timeline";
import { stableScrollbar } from "../Chat/layout";
import { type ForkActions, ForkContext } from "../Chat/messages/ForkButton";
import { Message } from "../Chat/messages/Message";
import { DisclosureProvider } from "./disclosures";
import { MessageCopies } from "./MessageCopies";
import { endShade, startShade } from "./scrolling/cues";
import { FlowItem, FlowWindow } from "./scrolling/FlowWindow";
import { useTranscriptScroll } from "./scrolling/viewportTracking";
import { rowKey, segmentTranscript } from "./segments";
const viewport = css(stableScrollbar, {
    "&[data-overflow-end]": { "--transcript-end": 1 },
    "&[data-overflow-start]": { "--transcript-start": 1 },
    background: "bg.canvas",
    minHeight: "0",
    overflowAnchor: "none",
    overflowY: "auto",
    overscrollBehavior: "contain",
    position: "relative",
  }),
  content = css({ minWidth: "0", overflow: "clip", position: "relative", width: "full" });
export function Transcript({
  fork,
  messages: incomingMessages,
  onCancelTool,
}: {
  fork?: ForkActions;
  onCancelTool?: ComponentProps<typeof Message>["onCancelTool"];
  messages: TimelineMessage[];
}) {
  const { t } = useTranslation("conversation"),
    messages = useDeferredValue(incomingMessages),
    segments = useMemo(() => segmentTranscript(messages), [messages]),
    { contentRef, copies, handleRef, onResize, registerDetail, scrollRef } = useTranscriptScroll();
  return (
    <ForkContext.Provider value={fork}>
      <DisclosureProvider registerDetail={registerDetail}>
        <section
          aria-label={t("conversation")}
          className={viewport}
          ref={scrollRef}
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- The virtual viewport must accept focus for keyboard scrolling.
          tabIndex={0}
        >
          <div aria-hidden className={startShade} />
          <div className={content} ref={contentRef}>
            <Virtualizer
              as={FlowWindow}
              bufferSize={transcriptWindow.bufferSize}
              data={segments}
              item={FlowItem}
              onResize={onResize}
              ref={handleRef}
              scrollRef={scrollRef}
            >
              {({ first, props, split }, index) => {
                const partIndex = split ? index - first : undefined;
                return (
                  <Message
                    key={rowKey(props.item, partIndex)}
                    {...props}
                    onCancelTool={onCancelTool}
                    partIndex={partIndex}
                  />
                );
              }}
            </Virtualizer>
            <MessageCopies handleRef={handleRef} ref={copies} rows={segments} />
          </div>
          <div aria-hidden className={endShade} />
        </section>
      </DisclosureProvider>
    </ForkContext.Provider>
  );
}
