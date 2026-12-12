import { join } from "node:path";

import { ProxyResolver } from "@vscode/os-proxy-resolver";

import { applicationAssetPath } from "../../../src/infrastructure/applicationAssets";
import { createSettingsContext } from "../../../src/infrastructure/configuration/settings/context";
import { bundledYamlPath } from "../../../src/infrastructure/configuration/settings/files";
import { openSessionDatabase } from "../../../src/infrastructure/database/sqlite/connection";
new ProxyResolver().close();
using database = openSessionDatabase(":memory:");
const context = createSettingsContext(),
  frontend = applicationAssetPath(process.cwd(), "src/app/frontend/index.html");
console.log(
  JSON.stringify({
    frontend: await Bun.file(frontend).text(),
    settings:
      (await Bun.file(bundledYamlPath(context, "main.yaml")).exists()) &&
      (await Bun.file(join(context.bundledDirectory, "prompts", "prediction.md")).exists()),
    standalone: Bun.isStandaloneExecutable,
    tables: database
      .query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map(({ name }) => name),
  }),
);
