import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { bundledLicenses, developmentLicenses } from "../../src/ui/about.ts";

type PackageManifest = {
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
};

const manifest: PackageManifest = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
);

// About shows a friendly name, so each entry maps back to the package it covers.
const packageByLicenseName: Record<string, string> = {
  Preact: "preact",
  "DiceBear core": "@dicebear/core",
  "DiceBear styles (Skyline, Critters artwork)": "@dicebear/styles",
  // Workbox ships in the service worker that vite-plugin-pwa generates.
  Workbox: "vite-plugin-pwa",
  Vite: "vite",
  "vite-plugin-pwa": "vite-plugin-pwa",
  TypeScript: "typescript",
  Biome: "@biomejs/biome",
  Playwright: "@playwright/test",
  Vitest: "vitest",
  "@axe-core/playwright": "@axe-core/playwright",
  "fake-indexeddb": "fake-indexeddb",
  "@preact/preset-vite": "@preact/preset-vite",
  "@types/node": "@types/node",
};

const installedPackages = [
  ...Object.keys(manifest.dependencies),
  ...Object.keys(manifest.devDependencies),
];

const shownNames = [...bundledLicenses, ...developmentLicenses].map(
  (license) => license.name,
);

test("credits every installed package on About", () => {
  const credited = new Set(
    shownNames.map((name) => packageByLicenseName[name]),
  );
  expect(installedPackages.filter((name) => !credited.has(name))).toEqual([]);
});

test("lists no package that is not installed", () => {
  expect(
    shownNames.filter(
      (name) => !installedPackages.includes(packageByLicenseName[name]),
    ),
  ).toEqual([]);
});
