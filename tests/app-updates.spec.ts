import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

test("shows the progressive version and reports when the app is current", async ({
  page,
}) => {
  await page.goto("./");

  const version = page.locator("[data-app-version]");
  await expect(version).toHaveText(/^Current version: v\d+$/);
  const response = await page.request.get(
    new URL("version.json", page.url()).href,
  );
  expect(response.ok()).toBe(true);
  expect(response.headers()["cache-control"]).toContain("no-store");
  expect(await response.json()).toMatchObject({
    version: Number(await version.getAttribute("data-app-version")),
  });

  const workerResponse = await page.request.get(
    new URL("sw.js", page.url()).href,
  );
  expect(workerResponse.ok()).toBe(true);
  expect(await workerResponse.text()).not.toContain("version.json");

  await page.route("**/version.json*", async (route) => {
    await new Promise((resolveRequest) => setTimeout(resolveRequest, 150));
    await route.continue();
  });
  await page.getByRole("button", { name: "Check for updates" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Checking for updates" }),
  ).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "You’re up to date" }),
  ).toBeVisible();
});

test("shows offline and network error states for update checks", async ({
  page,
  context,
}) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Check for updates" }).waitFor();

  await context.setOffline(true);
  await page.getByRole("button", { name: "Check for updates" }).click();
  await expect(page.getByRole("status")).toContainText("You’re offline");
  await context.setOffline(false);

  await page.route("**/version.json*", (route) => route.abort());
  await page.getByRole("button", { name: "Check for updates" }).click();
  await expect(page.getByRole("alert")).toContainText("update check failed");
});

test("applies a waiting service worker and preserves IndexedDB groups", async ({
  page,
}) => {
  const workerPath = resolve("dist/sw.js");
  const originalWorker = await readFile(workerPath, "utf8");

  try {
    await page.goto("./");
    await page.evaluate(() => navigator.serviceWorker.ready);
    if (
      !(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    ) {
      await page.reload();
      await page.evaluate(() => navigator.serviceWorker.ready);
    }
    await expect
      .poll(() =>
        page.evaluate(() => Boolean(navigator.serviceWorker.controller)),
      )
      .toBe(true);

    await page.getByLabel("Group name").fill("Update-safe trip");
    await page.getByLabel("People, one name per line").fill("Alex\nSam");
    await page.getByRole("button", { name: "Create group" }).click();
    const recordsBeforeUpdate = await readStoredRecords(page);

    const appVersion = Number(
      await page.locator("[data-app-version]").getAttribute("data-app-version"),
    );
    await writeFile(
      workerPath,
      `${originalWorker}\n/* changed for SW lifecycle test */\n`,
    );
    await page.route("**/version.json*", (route) =>
      route.fulfill({
        contentType: "application/json",
        headers: { "Cache-Control": "no-store" },
        body: JSON.stringify({ version: appVersion + 1 }),
      }),
    );

    await page.getByRole("button", { name: "Check for updates" }).click();
    await expect(page.getByRole("status")).toContainText("Update ready");
    await expect(
      page.getByRole("button", { name: "Update now" }),
    ).toBeVisible();

    const navigation = page.waitForNavigation({
      waitUntil: "domcontentloaded",
    });
    await page.getByRole("button", { name: "Update now" }).click();
    await navigation;

    await expect(
      page.getByRole("heading", {
        name: "Shared expenses, clearly accounted for.",
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Open Update-safe trip" }),
    ).toBeVisible();
    expect(await readStoredRecords(page)).toEqual(recordsBeforeUpdate);
  } finally {
    await writeFile(workerPath, originalWorker);
  }
});

async function readStoredRecords(page: import("@playwright/test").Page) {
  return page.evaluate(
    () =>
      new Promise<unknown[]>((resolveRecords, reject) => {
        const openRequest = indexedDB.open("cashsplitter");
        openRequest.onerror = () => reject(openRequest.error);
        openRequest.onsuccess = () => {
          const database = openRequest.result;
          const request = database
            .transaction("records", "readonly")
            .objectStore("records")
            .getAll();
          request.onsuccess = () => {
            resolveRecords(request.result);
            database.close();
          };
          request.onerror = () => reject(request.error);
        };
      }),
  );
}
