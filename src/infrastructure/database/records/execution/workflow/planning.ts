import type { Database } from "bun:sqlite";

import { readToolOutput } from "../../../../../domain/execution/hookOutputs";
import type { HookPlanning } from "../../../../../domain/execution/runStore";
import { outcomeSchema } from "../../../../../domain/execution/workflow/steps";
import { localize } from "../../../../../i18n/server";
import { cachedQuery } from "../../../sqlite/connection";
import { consumeHookUsage } from "../hookUsage";
import { readOutcome } from "./ledger";

export function planningContext(db: Database, sessionId: string): HookPlanning {
  return {
    consume: (hookId, limit) => consumeHookUsage(db, sessionId, hookId, limit),
    schedule(modelId) {
      const schedule = readOutcome(db, sessionId, modelId);
      if (!("response" in schedule)) throw new Error(localize("hooks:plan.invalid"));
      return schedule;
    },
    outputs(ids) {
      if (!ids.length) return [];
      const rows = cachedQuery<{ value_json: string }>(
        db,
        `SELECT o.value_json
        FROM json_each(?) refs JOIN step_outcomes o ON o.id=refs.value AND o.session_id=?
        ORDER BY refs.key`,
      ).all(JSON.stringify(ids), sessionId);
      if (rows.length !== ids.length) throw new Error(localize("hooks:plan.invalid"));
      return rows.map((row) => {
        const value = outcomeSchema.parse(JSON.parse(row.value_json) as unknown);
        if (!("message" in value)) throw new Error(localize("hooks:plan.invalid"));
        return readToolOutput(value);
      });
    },
  };
}
