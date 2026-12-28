import type { ModelStreamEvent } from "../../agent/model/request";
import { hasModelContent } from "../../agent/model/request/race";
import type { HostActivity } from "../../types";
import type { HostContext } from "../context";
type ActivityContext = Pick<HostContext, "observer" | "sessionId">;
export class ModelActivity {
  private readonly hostedTools = new Set<string>();
  private current?: HostActivity;
  waiting(ctx: ActivityContext) {
    if (this.hostedTools.size === 0) {
      this.report(ctx, "waiting");
    }
  }
  receive(ctx: ActivityContext, part: ModelStreamEvent["part"]) {
    if (part.type === "tool-call" && part.providerExecuted && !part.invalid) {
      this.hostedTools.add(part.toolCallId);
      this.report(ctx, "tool");
      return;
    }
    if (
      (part.type === "tool-error" || (part.type === "tool-result" && !part.preliminary)) &&
      part.providerExecuted
    ) {
      this.hostedTools.delete(part.toolCallId);
      this.waiting(ctx);
      return;
    }
    if (this.hostedTools.size === 0 && hasModelContent(part)) {
      this.report(ctx, "streaming");
    }
  }
  private report(ctx: ActivityContext, activity: HostActivity) {
    if (this.current !== activity) {
      this.current = activity;
      ctx.observer?.activity?.(ctx.sessionId, activity);
    }
  }
}
