import { expect, test } from "@playwright/test";
import { createEqualExpenseRecord } from "../src/domain/expenses";
import type { GroupRecord, GroupSummary } from "../src/domain/groups";
import {
  createGroupBundle,
  serializeGroupBundle,
} from "../src/share/group-bundle";

test("always exposes the bundle picker and supports preview, cancel, and confirmed import", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Menu" }).click();
  await page
    .getByRole("navigation", { name: "App menu" })
    .getByRole("button", { name: "Import a group" })
    .click();
  const picker = page.getByLabel("Group bundle file");
  await expect(picker).toBeVisible();
  await expect(picker).toHaveAttribute("type", "file");
  await expect(picker).toHaveAttribute("accept", "application/json,.json");

  await picker.setInputFiles({
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from("{not valid json"),
  });
  await expect(page.getByRole("alert")).toContainText(
    "The group bundle is not valid JSON.",
  );
  await expect(
    page.getByRole("button", { name: "Open Imported weekend" }),
  ).toHaveCount(0);

  const bundle = importBundleSource();
  const file = {
    name: "weekend.json",
    mimeType: "application/json",
    buffer: Buffer.from(bundle),
  };
  await picker.setInputFiles(file);
  await expect(
    page.getByRole("heading", { name: "Import preview" }),
  ).toBeVisible();
  await expect(page.getByText("Imported weekend · EUR")).toBeVisible();
  await expect(page.getByText("Dinner · 2026-03-21 · €12.34")).toBeVisible();
  await expect(page.getByText("Alex", { exact: true })).toBeVisible();
  await expect(page.getByText("Sam", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Open Imported weekend" }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "Cancel import" }).click();
  await expect(
    page.getByRole("heading", { name: "Import preview" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Open Imported weekend" }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "Menu" }).click();
  await page
    .getByRole("navigation", { name: "App menu" })
    .getByRole("button", { name: "Import a group" })
    .click();
  await picker.setInputFiles(file);
  await page.getByRole("button", { name: "Confirm import" }).click();
  await expect(
    page.getByRole("heading", { name: "Imported weekend" }),
  ).toBeVisible();
  await expect(picker).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "People" }).getByRole("listitem"),
  ).toHaveCount(2);
  await expect(
    page.getByRole("region", { name: "Ledger history" }),
  ).toContainText("Dinner");

  await page.getByRole("button", { name: "Back to groups" }).click();
  await expect(
    page.getByRole("button", { name: "Open Imported weekend" }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Open Imported weekend" }).click();
  await expect(
    page.getByRole("region", { name: "Ledger history" }),
  ).toContainText("Dinner");
});

function importBundleSource(): string {
  const group: GroupSummary = {
    id: "imported-weekend-id",
    name: "Imported weekend",
    currency: "EUR",
    minorUnitDigits: 2,
    members: [
      { id: "imported-alex-id", name: "Alex" },
      { id: "imported-sam-id", name: "Sam" },
    ],
  };
  const records: GroupRecord[] = [
    {
      id: "imported-group-event",
      groupId: group.id,
      type: "group-created",
      schemaVersion: 1,
      recordedAt: "2026-03-22T00:00:00.000Z",
      name: group.name,
      currency: group.currency,
      minorUnitDigits: group.minorUnitDigits,
    },
    ...group.members.map((member, index) => ({
      id: `imported-member-event-${index + 1}`,
      groupId: group.id,
      type: "member-added" as const,
      schemaVersion: 1 as const,
      recordedAt: "2026-03-22T00:00:00.000Z",
      member,
    })),
  ];
  const expense = createEqualExpenseRecord(
    {
      description: "Dinner",
      amount: "12.34",
      date: "2026-03-21",
      payerId: "imported-alex-id",
    },
    group,
    {
      createId: () => "imported-dinner-event",
      now: () => "2026-03-22T00:00:00.000Z",
    },
  );
  if (!expense.success) throw new Error(expense.errors.join(" "));
  const bundle = createGroupBundle(
    group,
    [...records, expense.value],
    "2026-03-22T12:00:00.000Z",
  );
  if (!bundle.success) throw new Error(bundle.errors.join(" "));
  return serializeGroupBundle(bundle.value);
}
