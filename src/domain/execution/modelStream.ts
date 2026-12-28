import type { TextStreamPart, ToolSet } from "ai";
export interface ModelStreamEvent {
  replacePrevious?: true;
  freeform?: true;
  part: TextStreamPart<ToolSet>;
}

export function hasModelContent(part: TextStreamPart<ToolSet>) {
  switch (part.type) {
    case "file":
    case "reasoning-file":
    case "tool-call": {
      return true;
    }
    case "reasoning-delta":
    case "text-delta": {
      return part.text.length > 0;
    }
    case "tool-input-delta": {
      return part.delta.length > 0;
    }
    default: {
      return false;
    }
  }
}
