import { once } from "es-toolkit";

import type { ForkPoint } from "../contracts/commands";
import type { MessageSubmission, SessionSubmission } from "../contracts/composition/submission";
import type { FileLinkAction } from "../contracts/fileLinks";
import type { ControlCommand } from "../domain/session/control";
import { type AppSettings } from "../domain/settings/definition";
import type { SettingsContext } from "../infrastructure/configuration/settings/context";
import type { AgentDatabase } from "../infrastructure/database/agentDatabase";
import {
  type ReasoningTranslation,
  storeReasoningTranslation,
} from "../infrastructure/database/records/transcript/reasoningTranslations";
import { reclaimOrphanFolders } from "../infrastructure/database/session/folders";
import { enqueueMessageWithAttachments } from "./attachments/message";
import { DraftStorage } from "./composition/draftStorage";
import { AppEvents } from "./events";
import { activateFileLink } from "./launch";
import type { AppRegistry } from "./registry";
import { availableSessionOptions } from "./runtime/availableOptions";
import {
  bootstrapPayload,
  type ControllerOptions,
  prepareController,
} from "./runtime/prepareController";
import { createSessionRuntime } from "./runtime/sessionRuntime";
import { storeSessionProfile } from "./runtime/sessions/profileChange";
import { materializeAppFork, provisionAppSession } from "./runtime/sessions/provision";
import { closeControllerResources } from "./runtime/shutdown";
import { clearAgentTemporaryFiles } from "./runtime/temporaryFiles";
import { loadTranscript, resumeTranscript } from "./transcript";
import { probeFileLinks } from "./transcript/probe";
export class AppController {
  readonly events = new AppEvents();
  readonly database: AgentDatabase;
  readonly drafts: DraftStorage;
  private readonly settings: AppSettings;
  private readonly registry: AppRegistry;
  private readonly runtime: ReturnType<typeof createSessionRuntime>;
  private readonly settingsContext: SettingsContext;
  constructor(
    private readonly appRoot: string,
    options: ControllerOptions = {},
  ) {
    const prepared = prepareController(appRoot, options);
    this.settingsContext = prepared.settingsContext;
    this.settings = prepared.settings;
    this.registry = prepared.registry;
    this.database = prepared.database;
    this.drafts = new DraftStorage(this.registry);
    this.runtime = createSessionRuntime(appRoot, prepared, this.events);
  }
  close = once(() =>
    closeControllerResources(
      this.runtime.prediction,
      this.runtime.hosts,
      { close: () => reclaimOrphanFolders(this.database.db) },
      this.database,
    ),
  );
  bootstrap() {
    return bootstrapPayload(
      this.appRoot,
      this.settings,
      this.settingsContext,
      this.sessions(),
      this.events.stateId,
    );
  }
  sessions() {
    return this.runtime.views.sessions();
  }
  sessionOptions = (profile?: string) => availableSessionOptions(this.settingsContext, profile);
  async updateProfile(sessionId: string, profile?: string) {
    await this.runtime.lifecycle.changeProfile(sessionId, (session) =>
      storeSessionProfile(this.database.db, this.appRoot, this.settingsContext, session, profile),
    );
    return this.runtime.views.snapshot(sessionId);
  }
  async predictions(sessionId: string) {
    this.registry.require(sessionId);
    return { predictions: await this.runtime.prediction.get(sessionId) };
  }
  probeFileLinks(sessionId: string, text: string, signal: AbortSignal) {
    return probeFileLinks(text, this.registry.require(sessionId).workspace, signal);
  }
  async activateFileLink(sessionId: string, path: string, action: FileLinkAction) {
    this.registry.require(sessionId);
    return { path: await activateFileLink(path, action) };
  }
  async createSession(submission: SessionSubmission) {
    const { sessionId, workspace } = await provisionAppSession({
      baseContext: this.settingsContext,
      database: this.database,
      mcp: this.runtime.hosts.mcp,
      root: this.appRoot,
      submission,
    });
    this.registry.add(sessionId, submission.history.length > 0);
    this.runtime.hosts.activate(sessionId, workspace);
    return this.runtime.views.snapshot(sessionId);
  }
  async sendMessage(sessionId: string, submission: MessageSubmission) {
    const session = this.registry.require(sessionId);
    return enqueueMessageWithAttachments(
      this.settings.attachments,
      session.tempKey,
      submission,
      (content, revision, submissionId) =>
        this.runtime.lifecycle.submit(sessionId, content, revision, submissionId),
    );
  }
  control(sessionId: string, control: ControlCommand) {
    return this.runtime.lifecycle.control(sessionId, control);
  }
  cancelTool(sessionId: string, toolCallId: string) {
    return this.runtime.lifecycle.cancelTool(sessionId, toolCallId);
  }
  answerTool(sessionId: string, toolCallId: string, answer: unknown) {
    this.registry.require(sessionId);
    return this.runtime.askUser.answer(sessionId, toolCallId, answer);
  }
  async materializeFork(sessionId: string, point: ForkPoint) {
    this.registry.require(sessionId);
    const ids = await materializeAppFork(this.database, this.registry, sessionId, point, () =>
      this.control(sessionId, "pause"),
    );
    for (const id of ids.slice(1)) {
      this.registry.add(id);
    }
    this.registry.add(ids[0]!, true);
    return this.runtime.views.snapshot(ids[0]!);
  }
  async deleteSession(sessionId: string) {
    await this.runtime.lifecycle.deleteSession(sessionId);
    return { deleted: sessionId, stateId: this.events.stateId };
  }
  clearTemporaryFiles(sessionId: string) {
    return clearAgentTemporaryFiles(this.database.db, this.registry.require(sessionId).tempKey);
  }
  transcript(sessionId: string, base?: number) {
    return this.registry.read(sessionId, (db) => loadTranscript(db, sessionId, base));
  }
  resumeTranscript(sessionId: string, base?: number) {
    return this.registry.read(sessionId, (db) => resumeTranscript(db, sessionId, base));
  }
  saveTranslation(id: string, translation: ReasoningTranslation) {
    this.registry.read(id, (db) => storeReasoningTranslation(db, id, translation));
    return translation;
  }
  userMessages() {
    return this.runtime.views.userMessages.read();
  }
}
