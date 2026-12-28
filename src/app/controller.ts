import { once } from "es-toolkit";

import type { ForkPoint } from "../contracts/commands";
import type { MessageSubmission, SessionSubmission } from "../contracts/composition/submission";
import type { FileLinkAction } from "../contracts/fileLinks";
import { type ControlCommand, isRunningStatus } from "../domain/session/control";
import { type AppSettings } from "../domain/settings/definition";
import { sessionProfileBusy } from "../failures/rejections";
import type { SettingsContext } from "../infrastructure/configuration/settings/context";
import type { AgentDatabase } from "../infrastructure/database/agentDatabase";
import { reclaimOrphanFolders } from "../infrastructure/database/session/folders";
import { AskUserRuntime } from "../infrastructure/toolbox/runtime";
import { enqueueMessageWithAttachments } from "./attachments/message";
import { DraftStorage } from "./composition/draftStorage";
import { AppEvents } from "./events";
import { controllerSessionInfo, createControllerHosts } from "./hostCoordination";
import type { AppHosts } from "./hosts";
import { activateFileLink } from "./launch";
import { ObservedSessions } from "./observedSessions";
import type { PredictionService } from "./prediction/service";
import { createSessionPredictions } from "./prediction/settingsSource";
import type { AppRegistry, RegisteredSession } from "./registry";
import { availableSessionOptions } from "./runtime/availableOptions";
import {
  bootstrapPayload,
  type ControllerOptions,
  prepareController,
} from "./runtime/prepareController";
import { runSubagent } from "./runtime/sessions/delegation";
import { SessionLifecycle } from "./runtime/sessions/lifecycle";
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
  readonly views: ObservedSessions;
  private readonly settings: AppSettings;
  private readonly registry: AppRegistry;
  private readonly hosts: AppHosts;
  private readonly lifecycle: SessionLifecycle;
  private readonly askUser: AskUserRuntime;
  private readonly prediction: PredictionService;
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
    this.views = new ObservedSessions(this.database, this.registry, this.events, (session) =>
      this.sessionInfo(session),
    );
    this.askUser = new AskUserRuntime((id) => this.views.publishActivity(id));
    this.prediction = createSessionPredictions(this.registry, this.settingsContext);
    this.hosts = createControllerHosts({
      askUser: this.askUser,
      context: this.settingsContext,
      database: this.database,
      events: this.events,
      onFailure: (sessionId) => this.lifecycle.forward(sessionId, "force_pause"),
      prediction: (sessionId) => {
        if (this.registry.require(sessionId).parentId) {
          return;
        }
        void this.prediction.onIdle(sessionId);
      },
      root: appRoot,
      settings: this.settings,
      subagent: (input, context) => runSubagent(this.lifecycle, input, context),
      views: this.views,
    });
    this.lifecycle = new SessionLifecycle(this.database, this.registry, this.hosts, this.views);
  }
  close = once(() =>
    closeControllerResources(
      this.prediction,
      this.hosts,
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
    return this.registry.list().map((session) => this.sessionInfo(session));
  }
  sessionOptions = (profile?: string) => availableSessionOptions(this.settingsContext, profile);
  async updateProfile(sessionId: string, profile?: string) {
    const session = this.registry.require(sessionId);
    if (isRunningStatus(this.sessionInfo(session).status)) {
      throw sessionProfileBusy(sessionId);
    }
    await this.hosts.withStoppedHost(sessionId, session.workspace, () => {
      storeSessionProfile(this.database.db, this.appRoot, this.settingsContext, session, profile);
      this.hosts.clearError(sessionId);
    });
    return this.views.refresh(sessionId);
  }
  async predictions(sessionId: string) {
    this.registry.require(sessionId);
    return { predictions: await this.prediction.get(sessionId) };
  }
  probeFileLinks(sessionId: string, text: string, signal: AbortSignal) {
    return probeFileLinks(text, this.registry.require(sessionId).workspace, signal);
  }
  async activateFileLink(sessionId: string, path: string, action: FileLinkAction) {
    this.registry.require(sessionId);
    return { path: await activateFileLink(path, action) };
  }
  async createSession(submission: SessionSubmission) {
    const { sessionId } = await provisionAppSession({
        baseContext: this.settingsContext,
        database: this.database,
        mcp: this.hosts.mcp,
        root: this.appRoot,
        submission,
      }),
      snapshot = this.views.add(sessionId, submission.history.length > 0);
    this.lifecycle.start(sessionId);
    return snapshot;
  }
  async sendMessage(sessionId: string, submission: MessageSubmission) {
    const session = this.registry.require(sessionId),
      result = await enqueueMessageWithAttachments(
        this.settings.attachments,
        session.tempKey,
        submission,
        async (content, revision, submissionId) => {
          await this.hosts.ensure(sessionId, session.workspace);
          const inputId = this.database.submitUser(sessionId, content, revision, submissionId);
          this.hosts.notify(sessionId);
          return inputId;
        },
      );
    this.hosts.clearError(sessionId);
    this.views.refresh(sessionId);
    return result;
  }
  control(sessionId: string, control: ControlCommand) {
    return this.lifecycle.control(sessionId, control);
  }
  cancelTool(sessionId: string, toolCallId: string) {
    this.registry.require(sessionId);
    const requestedAt = this.database.requestToolCancellation(sessionId, toolCallId);
    this.lifecycle.pauseDelegatedCall(sessionId, toolCallId);
    this.hosts.cancelTool(sessionId, toolCallId, requestedAt);
    this.views.refresh(sessionId);
    return { toolCallId };
  }
  answerTool(sessionId: string, toolCallId: string, answer: unknown) {
    this.registry.require(sessionId);
    return this.askUser.answer(sessionId, toolCallId, answer);
  }
  async materializeFork(sessionId: string, point: ForkPoint) {
    this.registry.require(sessionId);
    const ids = await materializeAppFork(this.database, this.registry, sessionId, point, () =>
      this.control(sessionId, "pause"),
    );
    for (const id of ids.slice(1)) {
      this.views.add(id, false);
    }
    return this.views.add(ids[0]!, true);
  }
  async deleteSession(sessionId: string) {
    await this.lifecycle.deleteSession(sessionId);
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
  private sessionInfo(session: RegisteredSession) {
    const info = controllerSessionInfo(session, this.hosts, this.askUser);
    if (info.status === "pausing" && this.lifecycle.hasSuspendedCall(session.id)) {
      info.status = "paused";
    }
    return info;
  }
}
