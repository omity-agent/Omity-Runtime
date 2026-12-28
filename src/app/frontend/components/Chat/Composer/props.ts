import type { AttachmentSettings } from "../../../../../contracts/composition/attachments";
import type { PendingAttachment } from "../../../../../contracts/composition/submission";
import type { PlaybackControl, SessionStatus } from "../../../../../domain/session/control";
import type { ComposerDraftTarget } from "../../../services/composerDrafts";
import type { OptimisticUser } from "../../../services/transcript/optimistic";
import type { TokenUsage } from "../../../timeline";
import type { AskUserAnswer, AskUserQuestion } from "../toolActions";
export interface ComposerProps {
  disabled: boolean;
  attachmentSettings?: AttachmentSettings;
  cacheHitWarningRatio?: number;
  availableProfiles?: string[];
  currentProfile?: string;
  draft?: string;
  draftSaveDelayMs?: number;
  draftTarget: ComposerDraftTarget;
  userMessages: readonly string[];
  predictions?: readonly string[];
  controlDisabled?: boolean;
  deleteDisabled?: boolean;
  profileChangeDisabled?: boolean;
  profileChangePending?: boolean;
  sessionStatus?: SessionStatus;
  stepAvailable?: boolean;
  usage?: TokenUsage | null;
  askUser?: AskUserQuestion | null;
  onControl?: (control: PlaybackControl) => Promise<void>;
  onDelete?: () => Promise<void>;
  onAnswer?: (callId: string, answer: AskUserAnswer) => Promise<void>;
  onProfileChange?: (profile?: string) => void | Promise<void>;
  onSend: (
    optimistic: OptimisticUser,
    draftRevision: number,
    attachments: PendingAttachment[],
  ) => Promise<void>;
}
