import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const pagePath = "./";

test("loads the installable shell at the Pages base path and offline", async ({
  page,
  context,
}) => {
  await page.goto(pagePath);

  await expect(
    page.getByRole("heading", {
      name: "Shared expenses, clearly accounted for.",
    }),
  ).toBeVisible();
  await expect(page.getByText("No account or cloud sync.")).toBeVisible();

  const hasHorizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(hasHorizontalOverflow).toBe(false);

  const manifestHref = await page
    .locator('link[rel="manifest"]')
    .getAttribute("href");
  if (!manifestHref) {
    throw new Error("Manifest link is missing.");
  }
  const manifestUrl = new URL(manifestHref, page.url());
  expect(manifestUrl.pathname).toBe("/cashsplitter-3/manifest.webmanifest");

  const manifestResponse = await page.request.get(manifestUrl.href);
  expect(manifestResponse.ok()).toBe(true);
  const manifest = await manifestResponse.json();
  const faviconHref = await page
    .locator('link[rel="icon"]')
    .getAttribute("href");
  if (!faviconHref) {
    throw new Error("Favicon link is missing.");
  }
  const faviconUrl = new URL(faviconHref, page.url());
  expect(faviconUrl.pathname).toBe("/cashsplitter-3/icons/icon-192.png");
  expect((await page.request.get(faviconUrl.href)).ok()).toBe(true);
  expect(
    manifest.icons.some(
      (icon: { src: string }) =>
        new URL(icon.src, manifestUrl).pathname === faviconUrl.pathname,
    ),
  ).toBe(true);

  expect(manifest.display).toBe("standalone");
  expect(new URL(manifest.scope, manifestUrl).pathname).toBe(
    "/cashsplitter-3/",
  );
  expect(new URL(manifest.start_url, manifestUrl).pathname).toBe(
    "/cashsplitter-3/",
  );
  expect(manifest.share_target).toEqual({
    action: "./share-target",
    method: "POST",
    enctype: "multipart/form-data",
    params: {
      files: [
        {
          name: "files",
          accept: ["application/json", ".json", "text/csv", ".csv"],
        },
      ],
    },
  });
  expect(new URL(manifest.share_target.action, manifestUrl).pathname).toBe(
    "/cashsplitter-3/share-target",
  );
  const shareWorkerScript = new URL("share-target.js", manifestUrl);
  expect((await page.request.get(shareWorkerScript.href)).ok()).toBe(true);

  for (const icon of manifest.icons) {
    const iconUrl = new URL(icon.src, manifestUrl);
    expect(iconUrl.pathname.startsWith("/cashsplitter-3/icons/")).toBe(true);
    expect((await page.request.get(iconUrl.href)).ok()).toBe(true);
  }

  await page.evaluate(() => navigator.serviceWorker.ready);
  const workerUrl = new URL("sw.js", manifestUrl);
  const workerResponse = await page.request.get(workerUrl.href);
  expect(workerResponse.ok()).toBe(true);
  expect(await workerResponse.text()).toContain(
    'importScripts("share-target.js")',
  );
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole("heading", {
      name: "Shared expenses, clearly accounted for.",
    }),
  ).toBeVisible();

  await context.setOffline(false);
  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
});
