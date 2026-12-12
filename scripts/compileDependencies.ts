import { fileURLToPath } from "node:url";

import type { BunPlugin } from "bun";
import { familySync, GLIBC, MUSL } from "detect-libc";

import { localize } from "../src/i18n/server.ts";

export const nativeAddons: BunPlugin = {
  name: "native-addons",
  setup(build) {
    const target = `${process.platform}-${process.arch}`,
      abi = target + abiSuffix();
    build.onLoad({ filter: /[/\\]@vscode[/\\]os-proxy-resolver[/\\]index\.js$/u }, () => {
      const binding = fileURLToPath(import.meta.resolve(`@vscode/os-proxy-resolver-${abi}`));
      return {
        contents: `import binding from ${JSON.stringify(binding)};
export const { ProxyResolver, resolveProxy, readProxyConfig } = binding;`,
        loader: "js",
      };
    });
    build.onLoad({ filter: /[/\\]@bindrs[/\\]rfd[/\\]index\.js$/u }, () => ({
      contents: `module.exports = require("./index.${abi}.node");`,
      loader: "js",
    }));
    build.onLoad({ filter: /[/\\]koffi[/\\]src[/\\]static\.cjs$/u }, () => ({
      contents: `module.exports = { loadStatic: () => require("@koromix/koffi-${target}") };`,
      loader: "js",
    }));
  },
};
function abiSuffix() {
  switch (process.platform) {
    case "darwin": {
      return "";
    }
    case "win32": {
      return "-msvc";
    }
    case "linux": {
      const family = familySync();
      if (family !== GLIBC && family !== MUSL) {
        throw new Error(localize("build:unknownLibc"));
      }
      return family === MUSL ? "-musl" : process.arch === "arm" ? "-gnueabihf" : "-gnu";
    }
    default: {
      throw new Error(localize("build:unsupportedPlatform", { platform: process.platform }));
    }
  }
}
