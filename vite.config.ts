import type { IncomingMessage, ServerResponse } from "node:http";
import preact from "@preact/preset-vite";
import { defineConfig, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { getBuildNumber } from "./vite/app-version.ts";

function currentVersionPlugin(): Plugin {
  const version = getBuildNumber(process.env.GITHUB_RUN_NUMBER);
  const responseBody = JSON.stringify({ version });
  let base = "/";

  function serveVersion(
    request: IncomingMessage,
    response: ServerResponse,
    next: (error?: Error) => void,
  ) {
    const pathname = (request.url ?? "").split("?", 1)[0];
    if (pathname === `${base}sw.js`) {
      response.setHeader("Cache-Control", "no-cache");
    }
    if (pathname !== `${base}version.json`) {
      next();
      return;
    }

    response.setHeader("Content-Type", "application/json; charset=utf-8");
    response.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    response.setHeader("Pragma", "no-cache");
    response.setHeader("Expires", "0");
    response.end(responseBody);
  }

  return {
    name: "cashsplitter-current-version",
    configResolved(config) {
      base = config.base;
    },
    config() {
      return { define: { __APP_VERSION__: JSON.stringify(version) } };
    },
    configureServer(server) {
      server.middlewares.use(serveVersion);
    },
    configurePreviewServer(server) {
      server.middlewares.use(serveVersion);
    },
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "version.json",
        source: responseBody,
      });
    },
  };
}

export default defineConfig({
  base: process.env.BASE_PATH ?? "/",
  plugins: [
    preact(),
    currentVersionPlugin(),
    VitePWA({
      registerType: "prompt",
      injectRegister: false,
      manifest: false,
      workbox: {
        importScripts: ["share-target.js"],
        cleanupOutdatedCaches: true,
        globPatterns: ["**/*.{html,js,css,ico,png,svg,webmanifest}"],
        globIgnores: ["**/version.json"],
        navigateFallback: "index.html",
      },
    }),
  ],
});
