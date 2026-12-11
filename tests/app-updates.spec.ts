import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, type Page, test } from "@playwright/test";

async function openUpdates(page: Page) {
  await page.getByRole("button", { name: "Menu" }).click();
  await page
    .getByRole("navigation", { name: "App menu" })
    .getByRole("button", { name: "App updates" })
    .click();
  await expect(
    page.getByRole("heading", { name: "App updates" }),
  ).toBeFocused();
}

test("shows the progressive version and reports when the app is current", async ({
  page,
}) => {
  await page.goto("./");

  await expect(page.getByRole("button", { name: "Menu" })).toHaveAccessibleName(
    "Menu",
  );
  await expect(page.locator(".attention-dot")).toHaveCount(0);
  await openUpdates(page);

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
  await expect(page.locator(".attention-dot")).toHaveCount(0);
});

test("shows offline and network error states for update checks", async ({
  page,
  context,
}) => {
  await page.goto("./");
  await openUpdates(page);
  await page.getByRole("button", { name: "Check for updates" }).waitFor();

  await context.setOffline(true);
  await page.getByRole("button", { name: "Check for updates" }).click();
  await expect(page.getByRole("status")).toContainText("You’re offline");
  await context.setOffline(false);

  await page.route("**/version.json*", (route) => route.abort());
  await page.getByRole("button", { name: "Check for updates" }).click();
  await expect(page.getByRole("alert")).toContainText("update check failed");
});

test("marks a waiting service worker and preserves IndexedDB groups after applying", async ({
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

    await openUpdates(page);
    await page.getByRole("button", { name: "Check for updates" }).click();
    await expect(page.getByRole("status")).toContainText("Update ready");
    await expect(
      page.getByRole("button", { name: "Update now" }),
    ).toBeVisible();

    const menuButton = page.getByRole("button", { name: "Menu" });
    await expect(menuButton).toHaveAccessibleName("Menu, app update ready");
    await expect(page.locator(".menu-button .attention-dot")).toBeVisible();
    await menuButton.click();
    const updatesItem = page
      .getByRole("navigation", { name: "App menu" })
      .getByRole("button", { name: "App updates" });
    await expect(updatesItem).toHaveAccessibleName(
      "App updates (update ready)",
    );
    await expect(updatesItem.locator(".attention-dot")).toBeVisible();
    await page.keyboard.press("Escape");

    const navigation = page.waitForNavigation({
      waitUntil: "domcontentloaded",
    });
    await page.getByRole("button", { name: "Update now" }).click();
    await navigation;

    await expect(
      page.getByRole("heading", { name: "App updates" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Menu" }),
    ).toHaveAccessibleName("Menu");
    await expect(page.locator(".attention-dot")).toHaveCount(0);
    await page.getByRole("button", { name: "Menu" }).click();
    await page
      .getByRole("navigation", { name: "App menu" })
      .getByRole("button", { name: "Home" })
      .click();
    await expect(
      page.getByRole("button", { name: "Open Update-safe trip" }),
    ).toBeVisible();
    expect(await readStoredRecords(page)).toEqual(recordsBeforeUpdate);
  } finally {
    await writeFile(workerPath, originalWorker);
  }
});

test("resolves the WebMCP update tools through the shared actions ref", async ({
  page,
}) => {
  await page.addInitScript(() => {
    type Tool = {
      name: string;
      execute: (
        input: Record<string, unknown>,
        options: { signal: AbortSignal },
      ) => Promise<unknown>;
    };
    const tools = new Map<string, Tool>();
    Object.defineProperty(document, "modelContext", {
      configurable: true,
      value: {
        registerTool: async (tool: Tool) => {
          tools.set(tool.name, tool);
        },
      },
    });
    (window as unknown as { __mcpTools: Map<string, Tool> }).__mcpTools = tools;
  });
  await page.goto("./");
  await expect(
    page.locator(".update-panel button", { hasText: "Check for updates" }),
  ).toBeEnabled();

  const results = await page.evaluate(async () => {
    const tools = (
      window as unknown as {
        __mcpTools: Map<
          string,
          {
            execute: (
              input: Record<string, unknown>,
              options: { signal: AbortSignal },
            ) => Promise<unknown>;
          }
        >;
      }
    ).__mcpTools;
    const signal = new AbortController().signal;
    return {
      checked: await tools.get("check_updates")?.execute({}, { signal }),
      applied: await tools.get("apply_update")?.execute({}, { signal }),
    };
  });

  expect(results).toEqual({
    checked: { status: "up-to-date" },
    applied: { status: "not-ready" },
  });
});

async function readStoredRecords(page: Page) {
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
