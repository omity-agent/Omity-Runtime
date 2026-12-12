import { rm } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { executableBuild, frontendOutput } from "./distribution";
import { bundleFrontend } from "./frontend/bundle";

parseArgs();
const assets = await bundleFrontend();
await rm(frontendOutput, { force: true, recursive: true });
await Promise.all(
  Array.from(assets, ([path, asset]) => Bun.write(join(frontendOutput, path), asset)),
);
const { logs } = await Bun.build(executableBuild);
for (const log of logs) {
  console.warn(log);
}
