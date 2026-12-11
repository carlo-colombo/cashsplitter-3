import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { decodeGroupBundle } from "../src/share/group-bundle";

test("always saves the selected group's exact records as a portable bundle", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByLabel("Group name").fill("Bundle round-trip");
  await page.getByLabel("Currency code (ISO 4217)").fill("KWD");
  await page.getByLabel("People, one name per line").fill("Alex\nSam");
  await page.getByRole("button", { name: "Create group" }).click();
  await page.getByLabel("Description").fill("Lunch");
  await page.getByLabel("Amount (KWD)").fill("10.001");
  await page.getByLabel("Paid by").selectOption({ label: "Alex" });
  await page.getByRole("button", { name: "Post expense" }).click();

  await page.getByRole("button", { name: "Menu" }).click();
  await page
    .getByRole("navigation", { name: "App menu" })
    .getByRole("button", { name: "Manage group" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Manage group" }),
  ).toBeFocused();

  const saveButton = page.getByRole("button", {
    name: "Save / Download bundle",
  });
  await expect(saveButton).toBeVisible();
  const supportsShare = await page.evaluate(
    () =>
      typeof navigator.share === "function" &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({
        files: [
          new File([], "cashsplitter.json", { type: "application/json" }),
        ],
      }),
  );
  if (!supportsShare) {
    await expect(
      page.getByRole("button", { name: "Share bundle" }),
    ).toHaveCount(0);
  }

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    (async () => {
      await saveButton.click();
      const confirmPanel = page.getByRole("region", { name: "Confirm saving" });
      await expect(confirmPanel).toContainText(
        "private names and financial records",
      );
      await confirmPanel
        .getByRole("button", { name: "Download bundle" })
        .click();
    })(),
  ]);
  expect(download.suggestedFilename()).toMatch(
    /^cashsplitter-bundle-round-trip\.json$/,
  );
  const downloadedPath = await download.path();
  if (!downloadedPath)
    throw new Error("The bundle download has no local file.");

  const contents = await readFile(downloadedPath, "utf8");
  const decoded = decodeGroupBundle(contents);
  expect(decoded.success).toBe(true);
  if (!decoded.success) return;
  expect(decoded.value.group).toMatchObject({
    name: "Bundle round-trip",
    currency: "KWD",
    minorUnitDigits: 3,
  });
  expect(decoded.value.records.map(({ type }) => type)).toContain(
    "expense-posted",
  );

  const storedRecords = await page.evaluate(
    () =>
      new Promise<Array<Record<string, unknown>>>((resolve, reject) => {
        const request = indexedDB.open("cashsplitter");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const database = request.result;
          const records = database
            .transaction("records", "readonly")
            .objectStore("records")
            .getAll();
          records.onsuccess = () => {
            resolve(records.result as Array<Record<string, unknown>>);
            database.close();
          };
          records.onerror = () => reject(records.error);
        };
      }),
  );
  const expectedRecords = storedRecords
    .filter(
      (record) =>
        record.groupId === decoded.value.groupId &&
        record.type !== "expense-posted",
    )
    .concat(
      storedRecords.filter(
        (record) =>
          record.groupId === decoded.value.groupId &&
          record.type === "expense-posted",
      ),
    );
  expect(decoded.value.records).toEqual(expectedRecords);
});
