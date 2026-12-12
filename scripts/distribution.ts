import { resolve } from "node:path";

import { nativeAddons } from "./compileDependencies.ts";
const root = resolve(import.meta.dirname, "..");
export const frontendOutput = resolve(root, "dist/frontend");
const compilation = {
  aot: true,
  assets: [resolve(root, "settings/defaults"), resolve(root, "settings/prompts"), frontendOutput],
  outfile: resolve(root, "dist/omity.exe"),
} satisfies Bun.CompileBuildOptions & { aot: true };
export const executableBuild = {
  compile: compilation,
  entrypoints: [resolve(root, "src/main.ts")],
  minify: true,
  plugins: [nativeAddons],
  root,
  sourcemap: "linked",
} satisfies Bun.BuildConfig;
