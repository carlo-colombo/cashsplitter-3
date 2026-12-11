export const BLOG_URL = "https://blog.litapp.ovh";
export const COPYRIGHT_HOLDER = "Carlo Colombo";
export const APP_LICENSE = "MIT";

export function copyrightLine(): string {
  return `© ${new Date().getFullYear()} ${COPYRIGHT_HOLDER}`;
}

export type ThirdPartyLicense = {
  name: string;
  license: string;
};

// Read from each package's package.json (or LICENSE.md for DiceBear styles).
// Only packages that ship inside the PWA belong here.
export const bundledLicenses: ThirdPartyLicense[] = [
  { name: "Preact", license: "MIT" },
  { name: "DiceBear core", license: "MIT" },
  {
    name: "DiceBear styles (Skyline, Critters artwork)",
    license: "CC0 1.0",
  },
  { name: "Workbox", license: "MIT" },
];

export const developmentLicenses: ThirdPartyLicense[] = [
  { name: "Vite", license: "MIT" },
  { name: "vite-plugin-pwa", license: "MIT" },
  { name: "TypeScript", license: "Apache-2.0" },
  { name: "Biome", license: "MIT OR Apache-2.0" },
  { name: "Playwright", license: "Apache-2.0" },
  { name: "Vitest", license: "MIT" },
  { name: "@axe-core/playwright", license: "MPL-2.0" },
  { name: "fake-indexeddb", license: "Apache-2.0" },
  { name: "@preact/preset-vite", license: "MIT" },
  { name: "@types/node", license: "MIT" },
];
