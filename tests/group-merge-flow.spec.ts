import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import {
  createEqualExpenseRecord,
  type ExpensePostedRecord,
} from "../src/domain/expenses";
import type { GroupRecord, GroupSummary } from "../src/domain/groups";
import {
  createGroupBundle,
  type GroupBundleRecord,
  serializeGroupBundle,
} from "../src/share/group-bundle";

test("previews, confirms, skips repeated records, and cancels a later merge", async ({
  page,
}) => {
  await page.goto("./");
  await openImport(page);
  const picker = page.getByLabel("Group bundle file");
  const initial = bundleSource([
    ...baseRecords(),
    expense("expense-1", "Dinner", "10.00"),
  ]);
  await picker.setInputFiles(bundleFile(initial));
  await page.getByRole("button", { name: "Confirm import" }).click();
  await expect(
    page.getByRole("heading", { name: "Shared weekend" }),
  ).toBeVisible();

  await openManageGroup(page);
  const firstUpdate = bundleSource([
    ...baseRecords(),
    expense("expense-1", "Dinner", "10.00"),
    expense("expense-2", "Taxi", "5.00"),
  ]);
  await picker.setInputFiles(bundleFile(firstUpdate));
  await expect(
    page.getByRole("heading", { name: "Merge preview" }),
  ).toBeVisible();
  await expect(
    page.getByText("1 to add · 3 identical duplicates · 0 conflicts"),
  ).toBeVisible();
  await expect(page.getByText("Taxi · 2026-03-22 · €5.00")).toBeVisible();
  expect(await readStoredRecords(page)).toHaveLength(3);

  await page.getByRole("button", { name: "Confirm merge" }).click();
  await expect(
    page.getByRole("region", { name: "Ledger history" }),
  ).toContainText("Taxi");
  expect(await readStoredRecords(page)).toHaveLength(4);

  await openManageGroup(page);
  await picker.setInputFiles(bundleFile(firstUpdate));
  await expect(
    page.getByText("0 to add · 4 identical duplicates · 0 conflicts"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Confirm merge" }).click();
  expect(await readStoredRecords(page)).toHaveLength(4);
  await expect(
    page.getByRole("region", { name: "Ledger history" }),
  ).toContainText("Taxi");

  await openManageGroup(page);
  const cancelledUpdate = bundleSource([
    ...baseRecords(),
    expense("expense-1", "Dinner", "10.00"),
    expense("expense-2", "Taxi", "5.00"),
    expense("expense-3", "Snacks", "2.00"),
  ]);
  await picker.setInputFiles(bundleFile(cancelledUpdate));
  await expect(
    page.getByText("1 to add · 4 identical duplicates · 0 conflicts"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel merge" }).click();
  await expect(
    page.getByRole("heading", { name: "Merge preview" }),
  ).toHaveCount(0);
  expect(await readStoredRecords(page)).toHaveLength(4);
});

test("shows ID/content conflicts and prevents every write in the batch", async ({
  page,
}) => {
  await page.goto("./");
  await openImport(page);
  const picker = page.getByLabel("Group bundle file");
  const initial = bundleSource([
    ...baseRecords(),
    expense("expense-1", "Dinner", "10.00"),
  ]);
  await picker.setInputFiles(bundleFile(initial));
  await page.getByRole("button", { name: "Confirm import" }).click();
  await expect(
    page.getByRole("heading", { name: "Shared weekend" }),
  ).toBeVisible();

  await openManageGroup(page);
  const conflict = bundleSource([
    ...baseRecords(),
    expense("expense-1", "Changed dinner", "10.00"),
    expense("expense-2", "Taxi", "5.00"),
  ]);
  await picker.setInputFiles(bundleFile(conflict));
  await expect(
    page.getByText("1 to add · 2 identical duplicates · 1 conflict"),
  ).toBeVisible();
  await expect(page.getByText("Conflicts — merge blocked")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Confirm merge" }),
  ).toBeDisabled();
  expect(await readStoredRecords(page)).toHaveLength(3);
  await page.getByRole("button", { name: "Cancel merge" }).click();
  expect(await readStoredRecords(page)).toHaveLength(3);
});

function baseRecords(): GroupRecord[] {
  const group: GroupSummary = {
    id: "shared-weekend-id",
    name: "Shared weekend",
    currency: "EUR",
    minorUnitDigits: 2,
    members: [{ id: "member-alex", name: "Alex" }],
  };
  return [
    {
      id: "shared-group-event",
      groupId: group.id,
      type: "group-created",
      schemaVersion: 1,
      recordedAt: "2026-03-22T00:00:00.000Z",
      name: group.name,
      currency: group.currency,
      minorUnitDigits: group.minorUnitDigits,
    },
    {
      id: "shared-member-event",
      groupId: group.id,
      type: "member-added",
      schemaVersion: 1,
      recordedAt: "2026-03-22T00:00:00.000Z",
      member: group.members[0],
    },
  ];
}

function expense(
  id: string,
  description: string,
  amount: string,
): ExpensePostedRecord {
  const group: GroupSummary = {
    id: "shared-weekend-id",
    name: "Shared weekend",
    currency: "EUR",
    minorUnitDigits: 2,
    members: [{ id: "member-alex", name: "Alex" }],
  };
  const result = createEqualExpenseRecord(
    {
      description,
      amount,
      date: "2026-03-22",
      payerId: "member-alex",
    },
    group,
    {
      createId: () => id,
      now: () => "2026-03-22T00:00:00.000Z",
    },
  );
  if (!result.success) throw new Error(result.errors.join(" "));
  return result.value;
}

function bundleSource(records: readonly GroupBundleRecord[]): string {
  const group: GroupSummary = {
    id: "shared-weekend-id",
    name: "Shared weekend",
    currency: "EUR",
    minorUnitDigits: 2,
    members: [{ id: "member-alex", name: "Alex" }],
  };
  const bundle = createGroupBundle(group, records, "2026-03-23T00:00:00.000Z");
  if (!bundle.success) throw new Error(bundle.errors.join(" "));
  return serializeGroupBundle(bundle.value);
}

function bundleFile(source: string) {
  return {
    name: "weekend.json",
    mimeType: "application/json",
    buffer: Buffer.from(source),
  };
}

async function openImport(page: Page) {
  await page.getByRole("button", { name: "Menu" }).click();
  await page
    .getByRole("navigation", { name: "App menu" })
    .getByRole("button", { name: "Import a group" })
    .click();
}

async function openManageGroup(page: Page) {
  await page.getByRole("button", { name: "Menu" }).click();
  await page
    .getByRole("navigation", { name: "App menu" })
    .getByRole("button", { name: "Manage group" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Manage group" }),
  ).toBeFocused();
}

async function readStoredRecords(page: Page) {
  return page.evaluate(
    () =>
      new Promise<unknown[]>((resolve, reject) => {
        const openRequest = indexedDB.open("cashsplitter");
        openRequest.onerror = () => reject(openRequest.error);
        openRequest.onsuccess = () => {
          const database = openRequest.result;
          const request = database
            .transaction("records", "readonly")
            .objectStore("records")
            .getAll();
          request.onsuccess = () => {
            resolve(request.result);
            database.close();
          };
          request.onerror = () => reject(request.error);
        };
      }),
  );
}
