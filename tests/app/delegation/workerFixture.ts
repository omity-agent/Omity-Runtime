import { eventStream } from "../../runtime/support/modelEndpoint";
import { writeFixtureYaml } from "../../support/configuration";
import { liveApplication } from "../http/liveApplication";
export const subagent = {
  description: "",
  enabled: true,
  name: "delegate",
  parameters: { id: { description: "" }, prompt: { description: "" } },
};
export function delegate(call: string, prompt: string, id?: string) {
  const frame = { created: 1, id: call, model: "custom", object: "chat.completion.chunk" },
    tool = {
      function: { arguments: JSON.stringify({ id, prompt }), name: subagent.name },
      id: call,
      index: 0,
      type: "function",
    };
  return eventStream(
    [
      { ...frame, choices: [{ delta: { tool_calls: [tool] }, finish_reason: null, index: 0 }] },
      { ...frame, choices: [{ delta: {}, finish_reason: "tool_calls", index: 0 }] },
    ],
    true,
  );
}
export function workerApp(reply: (turn: number) => Response | undefined | Promise<void>) {
  let turn = 0;
  const app = liveApplication({ beforeReply: () => Promise.resolve(reply(++turn)) });
  writeFixtureYaml(app.profileDirectory, "toolbox", { toolboxes: { subagent } });
  return app;
}
