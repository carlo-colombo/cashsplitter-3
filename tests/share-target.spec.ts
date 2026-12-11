import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { GroupRecord, GroupSummary } from "../src/domain/groups";
import {
  createGroupBundle,
  serializeGroupBundle,
} from "../src/share/group-bundle";

test("receives a shared bundle into the preview and cleans it up on cancel or confirm", async ({
  page,
}) => {
  await openControlledApp(page);

  const bundle = validBundleSource();
  await postSharedFile(page, {
    contents: bundle,
    name: "shared-weekend.json",
    type: "application/json",
  });
  await expect(page).toHaveURL(/share-import=/);
  await expect(page).toHaveURL(/#\/import$/);
  await expect(
    page.getByRole("heading", { name: "Import preview" }),
  ).toBeVisible();
  await expect(page.getByText("Shared from Android · EUR")).toBeVisible();
  await expect(page.getByLabel("Group bundle file")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Open Shared from Android" }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "Cancel import" }).click();
  await expect(page).not.toHaveURL(/share-import=/);
  await expect(page).toHaveURL(/#\/$/);
  await expect(
    page.getByRole("heading", { name: "Import preview" }),
  ).toHaveCount(0);
  await expectInboxCount(page, 0);
  await expect(
    page.getByRole("button", { name: "Open Shared from Android" }),
  ).toHaveCount(0);

  await postSharedFile(page, {
    contents: bundle,
    name: "shared-weekend.json",
    type: "application/json",
  });
  await expect(
    page.getByRole("heading", { name: "Import preview" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Confirm import" }).click();
  await expect(
    page.getByRole("heading", { name: "Shared from Android" }),
  ).toBeVisible();
  await expectInboxCount(page, 0);
  await page.getByRole("button", { name: "Menu" }).click();
  await page
    .getByRole("navigation", { name: "App menu" })
    .getByRole("button", { name: "Manage group" })
    .click();
  await expect(page.getByLabel("Group bundle file")).toBeVisible();
});

const splitwiseCsv = `Date,Description,Category,Cost,Currency,Alex,Sam
2026-03-01,Dinner,General,30.00,EUR,15.00,-15.00
2026-03-02,Alex paid Sam,Payment,5.00,EUR,5.00,-5.00`;

test("receives a shared Splitwise CSV into the Splitwise preview and rejects other file types", async ({
  page,
}) => {
  await openControlledApp(page);

  await postSharedFile(page, {
    contents: splitwiseCsv,
    name: "splitwise.csv",
    type: "text/csv",
  });
  await expect(page).toHaveURL(/#\/import$/);
  await expect(page).not.toHaveURL(/share-import=/);
  await expect(
    page.getByRole("heading", { name: "Splitwise import preview" }),
  ).toBeVisible();
  await expect(page.getByLabel("Group name")).toHaveValue(
    "Imported from Splitwise",
  );
  await expect(page.getByText("Dinner · 2026-03-01 · €30.00")).toBeVisible();
  await expect(page.getByText("Alex is owed €20.00")).toBeVisible();
  await expect(page.getByText("Sam owes €20.00")).toBeVisible();
  await expectInboxCount(page, 0);

  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);

  await page.getByRole("button", { name: "Cancel Splitwise import" }).click();
  await expect(
    page.getByRole("heading", { name: "Splitwise import preview" }),
  ).toHaveCount(0);

  await postSharedFile(page, {
    contents: "not an import",
    name: "notes.txt",
    type: "text/plain",
  });
  await expect(page.getByRole("alert")).toContainText(
    "That file type cannot be imported.",
  );
  await expectInboxCount(page, 0);
});

async function openControlledApp(
  page: import("@playwright/test").Page,
): Promise<void> {
  await page.goto("./");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Your groups" }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => Boolean(navigator.serviceWorker.controller)),
    )
    .toBe(true);
}

async function postSharedFile(
  page: import("@playwright/test").Page,
  file: { contents: string; name: string; type: string },
): Promise<void> {
  await page.evaluate(({ contents, name, type }) => {
    const form = document.createElement("form");
    form.method = "POST";
    form.enctype = "multipart/form-data";
    form.action = new URL("share-target", window.location.href).href;
    const input = document.createElement("input");
    input.type = "file";
    input.name = "files";
    const files = new DataTransfer();
    files.items.add(new File([contents], name, { type }));
    input.files = files.files;
    form.append(input);
    document.body.append(form);
    window.setTimeout(() => form.submit(), 0);
  }, file);
}

async function expectInboxCount(
  page: import("@playwright/test").Page,
  expected: number,
): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((resolve, reject) => {
            const open = indexedDB.open("cashsplitter-share-inbox", 1);
            open.onerror = () => reject(open.error);
            open.onsuccess = () => {
              const database = open.result;
              const request = database
                .transaction("pending-imports", "readonly")
                .objectStore("pending-imports")
                .count();
              request.onsuccess = () => {
                database.close();
                resolve(request.result);
              };
              request.onerror = () => reject(request.error);
            };
          }),
      ),
    )
    .toBe(expected);
}

function validBundleSource(): string {
  const group: GroupSummary = {
    id: "shared-from-android-id",
    name: "Shared from Android",
    currency: "EUR",
    minorUnitDigits: 2,
    members: [{ id: "shared-android-member", name: "Alex" }],
  };
  const records: GroupRecord[] = [
    {
      id: "shared-android-group-created",
      groupId: group.id,
      type: "group-created",
      schemaVersion: 1,
      recordedAt: "2026-03-22T00:00:00.000Z",
      name: group.name,
      currency: group.currency,
      minorUnitDigits: group.minorUnitDigits,
    },
    {
      id: "shared-android-member-added",
      groupId: group.id,
      type: "member-added",
      schemaVersion: 1,
      recordedAt: "2026-03-22T00:00:00.000Z",
      member: group.members[0],
    },
  ];
  const bundle = createGroupBundle(group, records, "2026-03-22T12:00:00.000Z");
  if (!bundle.success) throw new Error(bundle.errors.join(" "));
  return serializeGroupBundle(bundle.value);
}
