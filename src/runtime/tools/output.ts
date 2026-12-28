import { z } from "zod";
export const toolOutputSnapshotSchema = z.object({
  outputTokens: z.number().int().nonnegative().optional(),
  parts: z.array(
    z.discriminatedUnion("type", [
      z.object({ text: z.string(), type: z.literal("text") }),
      z.object({ mimeType: z.string(), src: z.string(), type: z.literal("image") }),
    ]),
  ),
});

export type ToolOutputSnapshot = z.infer<typeof toolOutputSnapshotSchema>;
export const toolContentSchema = z.union([z.string(), toolOutputSnapshotSchema.shape.parts]);
export type ToolContent = z.infer<typeof toolContentSchema>;
export function outputParts(content: ToolContent): ToolOutputSnapshot["parts"] {
  return typeof content === "string" ? [{ text: content, type: "text" }] : content;
}
