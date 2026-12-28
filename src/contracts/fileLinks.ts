import { z } from "zod";
const offsetSchema = z.number().int().nonnegative(),
  positionSchema = z.object({
    end: offsetSchema,
    start: offsetSchema,
  });
export const fileLinkActionSchema = z.enum(["open", "reveal"]);
const filePathKindSchema = z.enum(["directory", "file"]);
export const filePathMatchSchema = z.object({
  kind: filePathKindSchema,
  path: z.string(),
  position: positionSchema,
});
export type FileLinkAction = z.infer<typeof fileLinkActionSchema>;
export type FilePathKind = z.infer<typeof filePathKindSchema>;
export type FilePathMatch = z.infer<typeof filePathMatchSchema>;
export function relativeMatch(match: FilePathMatch, offset: number) {
  const { start, end } = match.position;
  return { ...match, position: { end: end - offset, start: start - offset } };
}
