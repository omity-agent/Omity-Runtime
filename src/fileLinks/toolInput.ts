import { stringify } from "yaml";
interface ToolInputSource {
  input: unknown;
  rawInput?: string;
}
export function formatToolInput(call: ToolInputSource) {
  if (call.rawInput !== undefined) {
    return trimFreeformInput(call.rawInput);
  }
  return call.input === undefined
    ? ""
    : stringify(call.input, { lineWidth: 0 }).replace(/\n$/u, "");
}
export function trimFreeformInput(input: string) {
  const contentEnd = input.trimEnd().length;
  if (contentEnd === 0) {
    return "";
  }
  const lineBreak = input.slice(contentEnd).search(/[\r\n\u2028\u2029]/u);
  return lineBreak === -1 ? input : input.slice(0, contentEnd + lineBreak);
}
