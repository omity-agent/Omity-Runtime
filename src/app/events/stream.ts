import { encode } from "eventsource-encoder";

export interface OutboundEvent {
  data: unknown;
  event: string;
  id: string;
}
type EventWriter = (event: OutboundEvent) => void;
const encoder = new TextEncoder();

export function eventStream(request: Request, subscribe: (write: EventWriter) => () => void) {
  let unsubscribe: () => void;
  const events = new ReadableStream<OutboundEvent>({
      cancel() {
        unsubscribe();
      },
      start(controller) {
        unsubscribe = subscribe((event) => controller.enqueue(event));
      },
    }),
    frames = new TransformStream<OutboundEvent, Uint8Array>({
      transform({ data, event, id }, controller) {
        controller.enqueue(encoder.encode(encode({ data: JSON.stringify(data), event, id })));
      },
    });
  return new Response(events.pipeThrough(frames, { signal: request.signal }), {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "x-accel-buffering": "no",
    },
  });
}
