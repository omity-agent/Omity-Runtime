import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { once } from "es-toolkit";

import { localize } from "../../src/i18n/server";

const root = resolve(import.meta.dir, "../.."),
  workerEntry = fileURLToPath(
    import.meta
      .resolve("../../src/app/frontend/components/HighlightedCode/background/highlightWorker.ts"),
  ),
  katex = dirname(Bun.resolveSync("katex/dist/katex.min.css", root)),
  publicPath = "/assets/";

interface FrontendOptions {
  entrypoint?: string;
  files?: Bun.BuildConfig["files"];
}

async function bundle(options: Bun.BuildConfig) {
  const { outputs, logs } = await Bun.build({
    minify: true,
    naming: "[name]-[hash].[ext]",
    publicPath,
    splitting: true,
    target: "browser",
    ...options,
  });
  for (const log of logs) {
    console.warn(log);
  }
  return outputs;
}

const prepareFrontend = once(async () => {
  const [outputs] = await Promise.all([
      bundle({ entrypoints: [workerEntry] }),
      Bun.$`${process.execPath} run --bun panda build --outfile styled-system/styles.css`.cwd(root),
    ]),
    entry = outputs.find((output) => output.kind === "entry-point");
  if (!entry) {
    throw new Error(localize("build:missingWorker"));
  }
  return { outputs, url: publicPath + basename(entry.path) };
});

export async function bundleFrontend({
  entrypoint = resolve(root, "src/app/frontend/index.html"),
  files,
}: FrontendOptions = {}) {
  const worker = await prepareFrontend(),
    page = await bundle({
      define: { HIGHLIGHT_WORKER_URL: JSON.stringify(worker.url) },
      entrypoints: [entrypoint],
      external: ["*.woff2", "*.woff", "*.ttf"],
      files,
      reactCompiler: true,
    }),
    assets = new Map<string, Blob>();
  for (const output of [...worker.outputs, ...page]) {
    assets.set(
      output.path.endsWith(".html") ? "index.html" : `assets/${basename(output.path)}`,
      output,
    );
  }
  for (const file of new Bun.Glob("fonts/*.{woff2,woff,ttf}").scanSync(katex)) {
    assets.set(`assets/fonts/${basename(file)}`, Bun.file(join(katex, file)));
  }
  return assets;
}

export async function serveFrontend(options?: FrontendOptions) {
  const assets = await bundleFrontend(options),
    routes: Record<string, Response> = {};
  for (const [path, asset] of assets) {
    routes[path === "index.html" ? "/" : `/${path}`] = new Response(asset, {
      headers: { "content-type": asset.type },
    });
  }
  return Bun.serve({ development: false, hostname: "127.0.0.1", port: 0, routes });
}
