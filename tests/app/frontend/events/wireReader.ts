import { EventSourceParserStream } from "eventsource-parser/stream";
export async function* readEventWire(response: Response) {
  if (!response.body) {
    throw new Error("Event stream has no response body");
  }
  const events = response.body
    .pipeThrough(new TextDecoderStream())
    .pipeThrough(new EventSourceParserStream({ onError: "terminate" }));
  for await (const { data, event, id } of events) {
    if (!event || !id) {
      throw new Error("SSE event is missing its name or ID");
    }
    yield new MessageEvent(event, { data, lastEventId: id });
  }
  throw new Error("Event stream ended before the next event");
}
export async function nextWireEvent(wire: ReturnType<typeof readEventWire>) {
  const next = await wire.next();
  if (next.done) {
    throw new Error("Event stream has no next event");
  }
  return next.value;
}
