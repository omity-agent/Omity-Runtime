import type { AccessService } from "../access/service";
import type { AppController } from "../controller";
import type { HttpSettings } from "./endpoints";
import { createApi } from "./handler";
import { staticHandler } from "./static";
export function createHttpServer({
  access,
  controller,
  hostname,
  port,
  settings,
  staticRoot,
}: {
  access: AccessService;
  controller: AppController;
  hostname: string;
  port: number;
  settings: HttpSettings;
  staticRoot: string;
}) {
  return Bun.serve({
    development: false,
    fetch: staticHandler(staticRoot),
    hostname,
    idleTimeout: settings.server.idleTimeoutSeconds,
    maxRequestBodySize: Number.MAX_SAFE_INTEGER,
    port,
    routes: createApi(controller, settings, access),
  });
}
