import {
  deletedEventSchema,
  revisionHeaderSchema,
  sessionFailureSchema,
  sessionInfoSchema,
  sessionsEventSchema,
  stateIdSchema,
  syncEventSchema,
} from "../../../../contracts/events";
import { warningEventSchema } from "../../../../domain/execution/retryWarning";
import { streamEventSchema } from "../../../../domain/execution/streamEvent";
import { localize } from "../../i18n";
import type { z } from "../validation";
export function readSessionsEvent(event: Event) {
  return {
    ...readEventData(event, sessionsEventSchema, event.type),
    stateId: readStateEventId(event, event.type),
  };
}
export function readFailureEvent(event: Event) {
  readStateEventId(event, "failure");
  return readEventData(event, sessionFailureSchema, "failure");
}
export function readSessionEvent(event: Event) {
  return {
    session: readEventData(event, sessionInfoSchema, "session"),
    stateId: readStateEventId(event, "session"),
  };
}
export function readDeletedEvent(event: Event) {
  return {
    deleted: readEventData(event, deletedEventSchema, "deleted").sessionId,
    stateId: readStateEventId(event, "deleted"),
  };
}
export function readWarningEvent(event: Event) {
  readStateEventId(event, "warning");
  return readEventData(event, warningEventSchema, "warning");
}
export function readTranscriptEvent(event: Event) {
  const data = readEventData(event, streamEventSchema, "delta"),
    id = readNumericEventId(event, "delta");
  if (data.id !== id) {
    throw new Error(localize("diagnostics:events.deltaIdMismatch"));
  }
  return data;
}
export function readContentSyncEvent(event: Event) {
  const data = readEventData(event, syncEventSchema, "sync"),
    id = readNumericEventId(event, "sync");
  if (data.transcriptRevision !== id) {
    throw new Error(localize("diagnostics:events.syncCursorMismatch"));
  }
  return data;
}
function readEventData<T>(event: Event, schema: z.ZodType<T>, name: string) {
  if (!("data" in event) || typeof event.data !== "string") {
    throw new Error(localize("diagnostics:events.dataMissing", { eventName: name }));
  }
  let value: unknown;
  try {
    value = JSON.parse(event.data) as unknown;
  } catch (error) {
    throw new Error(localize("diagnostics:events.jsonInvalid", { eventName: name }), {
      cause: error,
    });
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new Error(localize("diagnostics:events.payloadInvalid", { eventName: name }));
  }
  return parsed.data;
}
function readNumericEventId(event: Event, name: string) {
  const result = revisionHeaderSchema.safeParse(readEventId(event, name));
  if (!result.success) {
    throw new Error(localize("diagnostics:events.idInvalid", { eventName: name }));
  }
  return result.data;
}
function readStateEventId(event: Event, name: string) {
  const result = stateIdSchema.safeParse(readEventId(event, name));
  if (!result.success) {
    throw new Error(localize("diagnostics:events.stateIdInvalid", { eventName: name }));
  }
  return result.data;
}
function readEventId(event: Event, name: string) {
  if (!("lastEventId" in event) || typeof event.lastEventId !== "string" || !event.lastEventId) {
    throw new Error(localize("diagnostics:events.idMissing", { eventName: name }));
  }
  return event.lastEventId;
}
