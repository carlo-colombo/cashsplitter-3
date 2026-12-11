import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const csv = `Note: does not include group expenses

Date,Description,Category,Cost,Currency,Alex,Sam
2026-03-01,Dinner,General,30.00,EUR,15.00,-15.00
2026-03-02,Alex paid Sam,Payment,5.00,EUR,5.00,-5.00`;

test("previews a Splitwise CSV, cancels without writes, imports, and rejects a duplicate", async ({
  page,
}) => {
  await page.goto("./");
  await openImport(page);
  const picker = page.getByLabel("Splitwise CSV file");
  await expect(picker).toBeVisible();
  await expect(picker).toHaveAttribute("type", "file");
  await expect(picker).toHaveAttribute("accept", ".csv,text/csv");

  await picker.setInputFiles({
    name: "broken.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("not,a,splitwise,header"),
  });
  await expect(page.getByRole("alert")).toContainText(
    "The Splitwise CSV header was not found.",
  );
  await expect(
    page.getByRole("heading", { name: "Splitwise import preview" }),
  ).toHaveCount(0);

  const file = {
    name: "splitwise.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv),
  };
  await picker.setInputFiles(file);
  await expect(
    page.getByRole("heading", { name: "Splitwise import preview" }),
  ).toBeVisible();
  await expect(page.getByLabel("Group name")).toHaveValue(
    "Imported from Splitwise",
  );
  await expect(page.getByText("Dinner · 2026-03-01 · €30.00")).toBeVisible();
  await expect(page.getByText("Alex paid Sam · €5.00")).toBeVisible();
  await expect(page.getByText("Alex is owed €20.00")).toBeVisible();
  await expect(page.getByText("Sam owes €20.00")).toBeVisible();
  await expect(page.getByText("Alex", { exact: true })).toBeVisible();
  await expect(page.getByText("Sam", { exact: true })).toBeVisible();

  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);

  await page.getByRole("button", { name: "Cancel Splitwise import" }).click();
  await expect(
    page.getByRole("heading", { name: "Splitwise import preview" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Open Imported from Splitwise" }),
  ).toHaveCount(0);

  await picker.setInputFiles(file);
  await page.getByLabel("Group name").fill("Splitwise weekend");
  await page.getByRole("button", { name: "Confirm Splitwise import" }).click();
  await expect(
    page.getByRole("heading", { name: "Splitwise weekend" }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "People" }).getByRole("listitem"),
  ).toHaveCount(2);
  await expect(
    page.getByRole("region", { name: "Ledger history" }),
  ).toContainText("Dinner");
  await expect(
    page.getByRole("region", { name: "Ledger history" }),
  ).toContainText("Alex paid Sam €5.00");

  await page.getByRole("button", { name: "Back to groups" }).click();
  await expect(
    page.getByRole("button", { name: "Open Splitwise weekend" }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Open Splitwise weekend" }),
  ).toBeVisible();

  await openImport(page);
  await page.getByLabel("Splitwise CSV file").setInputFiles(file);
  await expect(page.getByRole("alert")).toContainText(
    "This Splitwise file was already imported on this device.",
  );
  await expect(
    page.getByRole("heading", { name: "Splitwise import preview" }),
  ).toHaveCount(0);
});

async function openImport(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Menu" }).click();
  await page
    .getByRole("navigation", { name: "App menu" })
    .getByRole("button", { name: "Import a group" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Import a group", level: 2 }),
  ).toBeVisible();
}
