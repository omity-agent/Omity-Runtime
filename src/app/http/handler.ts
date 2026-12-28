import Negotiator from "negotiator";

import {
  answerToolBody,
  cancelToolBody,
  composerDraftBody,
  controlBody,
  fileLinkActionBody,
  fileLinkProbeBody,
  forkMaterializationBody,
  profileBody,
  reasoningTranslationBody,
} from "../../contracts/commands";
import { transcriptBaseHeader } from "../../contracts/transcript/records";
import { localize } from "../../i18n/server";
import type { AccessService } from "../access/service";
import { preparationDraftBody } from "../composition/draftInput";
import type { AppController } from "../controller";
import { pickWorkspaceDirectory } from "../workspaceDialog/bridge";
import { accessRoutes } from "./access";
import { createEndpoints, type HttpSettings } from "./endpoints";
import { HttpError } from "./errors";
import { messageForm, sessionForm } from "./input/multipart";
import { readRevision, sessionId, uniqueFields, validate } from "./input/request";

export type ApiRoutes = Omit<ReturnType<typeof createApi>, "/api" | "/api/*">;

export function createApi(
  controller: AppController,
  settings: HttpSettings,
  access: AccessService,
) {
  const { form, json, route } = createEndpoints(access, settings, "private"),
    savePreparation = json(preparationDraftBody, ({ content, revision }) =>
      controller.drafts.savePreparation(content, revision),
    ),
    saveComposer = json(composerDraftBody, ({ content, revision }, request) =>
      controller.drafts.saveSession(sessionId(request), content, revision),
    ),
    notFound = route((request) => {
      throw new HttpError(
        404,
        localize("http:request.apiUnknown", { path: new URL(request.url).pathname }),
      );
    });

  return {
    ...accessRoutes(access, settings),
    "/api": notFound,
    "/api/*": notFound,
    "/api/bootstrap": { GET: route(() => controller.bootstrap()) },
    "/api/events/state": {
      GET: route((request) => controller.events.streamState(request, () => controller.sessions())),
    },
    "/api/session-options": {
      GET: route(({ url }) => {
        const { profile } = validate(profileBody, uniqueFields(new URL(url).searchParams));
        return controller.sessionOptions(profile);
      }),
    },
    "/api/session-preparation": {
      GET: route(() => controller.drafts.preparation()),
      POST: savePreparation,
      PUT: savePreparation,
    },
    "/api/sessions": {
      GET: route(() => ({ sessions: controller.sessions() })),
      POST: form(sessionForm, (submission) => controller.createSession(submission)),
    },
    "/api/sessions/:sessionId": {
      DELETE: route((request) => controller.deleteSession(sessionId(request))),
    },
    "/api/sessions/:sessionId/composer-draft": {
      GET: route((request) => controller.drafts.session(sessionId(request))),
      POST: saveComposer,
      PUT: saveComposer,
    },
    "/api/sessions/:sessionId/control": {
      POST: json(controlBody, ({ control }, request) =>
        controller.control(sessionId(request), control),
      ),
    },
    "/api/sessions/:sessionId/events/content": {
      GET: route((request) => {
        const id = sessionId(request),
          base = readRevision(request.headers.get("Last-Event-ID"));
        return controller.events.streamContent(request, id, controller.resumeTranscript(id, base));
      }),
    },
    "/api/sessions/:sessionId/file-links/activate": {
      POST: json(fileLinkActionBody, ({ path, action }, request) =>
        controller.activateFileLink(sessionId(request), path, action),
      ),
    },
    "/api/sessions/:sessionId/file-links/probe": {
      POST: json(fileLinkProbeBody, ({ text }, request) =>
        controller.probeFileLinks(sessionId(request), text, request.signal),
      ),
    },
    "/api/sessions/:sessionId/fork/materialize": {
      POST: json(forkMaterializationBody, (body, request) =>
        controller.materializeFork(sessionId(request), body),
      ),
    },
    "/api/sessions/:sessionId/messages": {
      POST: form(messageForm, (submission, request) =>
        controller.sendMessage(sessionId(request), submission),
      ),
    },
    "/api/sessions/:sessionId/predictions": {
      GET: route((request) => controller.predictions(sessionId(request))),
    },
    "/api/sessions/:sessionId/profile": {
      PUT: json(profileBody, ({ profile }, request) =>
        controller.updateProfile(sessionId(request), profile),
      ),
    },
    "/api/sessions/:sessionId/reasoning-translation": {
      PUT: json(reasoningTranslationBody, (body, request) =>
        controller.views.saveTranslation(sessionId(request), body),
      ),
    },
    "/api/sessions/:sessionId/temporary-files": {
      DELETE: route((request) => controller.clearTemporaryFiles(sessionId(request))),
    },
    "/api/sessions/:sessionId/tools/answer": {
      POST: json(answerToolBody, ({ toolCallId, answer }, request) =>
        controller.answerTool(sessionId(request), toolCallId, answer),
      ),
    },
    "/api/sessions/:sessionId/tools/cancel": {
      POST: json(cancelToolBody, ({ toolCallId }, request) =>
        controller.cancelTool(sessionId(request), toolCallId),
      ),
    },
    "/api/sessions/:sessionId/transcript": {
      GET: route((request) => {
        const base = readRevision(request.headers.get(transcriptBaseHeader));
        return transcriptResponse(request, controller.transcript(sessionId(request), base));
      }),
    },
    "/api/user-messages": {
      GET: route(() => ({ messages: controller.views.userMessages.read() })),
    },
    "/api/workspace-picker": {
      POST: route(async () => ({ workspace: await pickWorkspaceDirectory() })),
    },
  };
}

function transcriptResponse(request: Request, value: unknown) {
  const response = Response.json(value, { headers: { vary: "Accept-Encoding" } }),
    negotiator = new Negotiator({
      headers: { "accept-encoding": request.headers.get("accept-encoding") ?? "" },
    }),
    encoding = negotiator.encoding(["gzip", "deflate", "identity"]);
  if ((encoding !== "gzip" && encoding !== "deflate") || !response.body) {
    return response;
  }
  response.headers.set("content-encoding", encoding);
  return new Response(response.body.pipeThrough(new CompressionStream(encoding)), response);
}
