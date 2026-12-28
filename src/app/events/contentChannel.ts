import type { Context } from "hono";
import mitt from "mitt";

import type { SyncPoint } from "../../contracts/events";
import type { StreamEvent } from "../../domain/execution/streamEvent";
import { eventStream, type OutboundEvent } from "./stream";
export class ContentChannel {
  private readonly bus = mitt<Record<`session:${string}`, OutboundEvent>>();
  notify(sessionId: string, event: StreamEvent) {
    this.bus.emit(`session:${sessionId}`, delta(event));
  }
  invalidate(sessionId: string, point: SyncPoint) {
    this.bus.emit(`session:${sessionId}`, contentSync(point));
  }
  stream(
    c: Context,
    sessionId: string,
    { point, deltas }: { point: SyncPoint; deltas: StreamEvent[] },
  ) {
    return eventStream(c, (write) => {
      const key = `session:${sessionId}` as const,
        snapshot = contentSync(point);
      this.bus.on(key, write);
      for (const event of deltas) {
        write(delta(event));
      }
      write(snapshot);
      return () => {
        this.bus.off(key, write);
        if (this.bus.all.get(key)?.length === 0) {
          this.bus.all.delete(key);
        }
      };
    });
  }
}
function delta(event: StreamEvent): OutboundEvent {
  return { data: event, event: "delta", id: event.id.toString() };
}
function contentSync(point: SyncPoint): OutboundEvent {
  return {
    data: point,
    event: "sync",
    id: point.transcriptRevision.toString(),
  };
}
