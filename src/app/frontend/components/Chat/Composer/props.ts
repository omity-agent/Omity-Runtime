import type { ControlCommand } from "../../../../../domain/session/control";
import type { ForkPage } from "../../../route";
import type { SessionInfo } from "../../../services/client";
import type { AppSettings } from "../../../services/queries";
import type { Submission } from "../../../services/transcript/submissions";
import type { TokenUsage } from "../../../timeline";

export interface ComposerProps {
  settings: AppSettings;
  target:
    { kind: "session"; session: SessionInfo } | { kind: "fork"; page: ForkPage; draft?: string };
  usage: TokenUsage | null;
  actions: {
    busy: boolean;
    control: (command: ControlCommand) => Promise<void>;
    remove: () => Promise<void>;
    send: (submission: Submission) => Promise<void>;
  };
}
