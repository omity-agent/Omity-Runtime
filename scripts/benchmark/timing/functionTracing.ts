import { spyOn } from "bun:test";

import type { SpanRecorder } from "./spanRecorder";
const [
  outgoingMessages,
  incomingMessages,
  modelProvider,
  modelRequests,
  fileSources,
  historySync,
  streamEvents,
  largeOutput,
  tokenizer,
] = await Promise.all([
  import("../../../src/infrastructure/model/messages/encode"),
  import("../../../src/infrastructure/model/messages/decode"),
  import("../../../src/infrastructure/model/provider"),
  import("../../../src/infrastructure/model/request"),
  import("../../../src/infrastructure/database/indexing/messageSources"),
  import("../../../src/infrastructure/database/records/transcript/messages/sync"),
  import("../../../src/runtime/stream/model"),
  import("../../../src/infrastructure/toolbox/largeOutput"),
  import("../../../src/domain/conversation/tokenizer"),
]);
export class FunctionTracing {
  private readonly restorations: { mockRestore: () => void }[] = [];
  constructor(private readonly trace: SpanRecorder) {
    const originals = {
      buildModel: modelProvider.buildAiModel,
      countTokens: tokenizer.countTokens,
      fileSources: fileSources.messageFileLinkSources,
      fromModel: incomingMessages.assistantResponse,
      options: modelProvider.conversationRequestOptions,
      output: largeOutput.redirectLargeToolOutput,
      request: modelRequests.streamAiModel,
      stream: streamEvents.recordModelStreamPart,
      sync: historySync.prepareMessageDelta,
      toModel: outgoingMessages.toModelMessages,
      toolStarted: streamEvents.recordToolStarted,
    };
    try {
      const probes = [
        () =>
          spyOn(outgoingMessages, "toModelMessages").mockImplementation(
            this.wrap(originals.toModel, "历史转换为模型消息"),
          ),
        () =>
          spyOn(incomingMessages, "assistantResponse").mockImplementation(
            this.wrap(originals.fromModel, "模型响应转换为会话消息"),
          ),
        () =>
          spyOn(streamEvents, "recordModelStreamPart").mockImplementation(
            this.wrap(originals.stream, "模型流收尾及事件处理"),
          ),
        () =>
          spyOn(streamEvents, "recordToolStarted").mockImplementation(
            this.wrap(originals.toolStarted, "工具启动状态记录"),
          ),
        () =>
          spyOn(historySync, "prepareMessageDelta").mockImplementation((...args) => {
            const prepared = this.wrap(originals.sync, "增量消息序列化")(...args);
            return { ...prepared, commit: this.wrap(prepared.commit, "增量消息落库") };
          }),
        () =>
          spyOn(fileSources, "messageFileLinkSources").mockImplementation(
            this.wrap(originals.fileSources, "提取消息文件链接文本"),
          ),
        () =>
          spyOn(largeOutput, "redirectLargeToolOutput").mockImplementation(
            this.wrap(originals.output, "工具输出规范化及长度检查"),
          ),
        () =>
          spyOn(tokenizer, "countTokens").mockImplementation(
            this.wrap(originals.countTokens, "工具输出 Token 统计"),
          ),
        () =>
          spyOn(modelProvider, "conversationRequestOptions").mockImplementation(
            this.wrap(originals.options, "构造模型请求选项"),
          ),
        () =>
          spyOn(modelProvider, "buildAiModel").mockImplementation(
            this.wrap(originals.buildModel, "创建模型适配器"),
          ),
        () =>
          spyOn(modelRequests, "streamAiModel").mockImplementation(
            this.wrap(originals.request, "模型请求准备及 SDK 调度"),
          ),
      ];
      for (const probe of probes) {
        this.restorations.push(probe());
      }
    } catch (error) {
      this.restore();
      throw error;
    }
  }
  restore() {
    for (const restoration of this.restorations.splice(0).toReversed()) {
      restoration.mockRestore();
    }
  }
  private wrap<Args extends unknown[], Result>(
    original: (...args: Args) => Result,
    label: string,
  ): (...args: Args) => Result {
    return (...args) => this.trace.measure(label, () => original(...args));
  }
}
