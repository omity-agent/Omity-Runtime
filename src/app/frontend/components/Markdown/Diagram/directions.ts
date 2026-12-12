const directionStatement =
    /"[^"]*"|%%[^\n]*|(?<statement>(?:^|;)[ \t]*direction[ \t]+(?:LR|RL|TB|TD|BT))(?=[ \t]*(?:;|%%|$))/gimu,
  flowDirection = /^[ \t]+(?:LR|RL|TB|TD|BT|BR|v)\b|^[ \t]+[<>^]/iu,
  header =
    /^(?<type>flowchart-elk|flowchart|graph|swimlane-beta|gitGraph|timeline|(?:class|state)Diagram(?:-v2)?|erDiagram|requirement(?:Diagram)?|usecase-beta|xychart(?:-beta)?)\b/u,
  preamble =
    /^\s*(?:---[ \t]*\n[\s\S]*?\n---[ \t]*(?:\n|$)\s*)?(?:(?:%%\{[\s\S]*?\}%%|%%[^\n]*)\s*)*/u;

export function layoutSources(code: string) {
  const prefix = code.match(preamble)?.[0] ?? "",
    definition = code.slice(prefix.length),
    type = definition.match(header)?.groups?.["type"];
  if (!type) {
    return [code];
  }
  const start = prefix + type,
    body = definition.slice(type.length);
  if (type === "gitGraph") {
    const commits = body.replace(/^[ \t]*(?:(?:LR|TB|BT)[ \t]*)?:?/u, "");
    return [`${start} LR:${commits}`, `${start} TB:${commits}`];
  }
  if (type.startsWith("xychart")) {
    const axes = body.replace(/^[ \t]+(?:horizontal|vertical)\b/iu, "");
    return [`${start} vertical${axes}`, `${start} horizontal${axes}`];
  }
  if (type === "timeline") {
    const events = body.replace(/^[ \t]+(?:LR|TD)\b/iu, "");
    return [`${start} LR${events}`, `${start} TD${events}`];
  }
  const statements = body.replaceAll(directionStatement, (match, statement: string | undefined) =>
    statement === undefined
      ? match.replaceAll(/direction (?=(?:LR|RL|TB|TD|BT)\b)/giu, (word) => `${word.trimEnd()}#32;`)
      : "",
  );
  if (/^(?:flowchart|graph|swimlane)/u.test(type)) {
    const graph = statements.replace(flowDirection, "");
    return [`${start} LR${graph}`, `${start} TB${graph}`];
  }
  return [`${start}\ndirection LR${statements}`, `${start}\ndirection TB${statements}`];
}
