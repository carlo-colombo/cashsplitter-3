import { expect, test } from "@playwright/test";

test("corrects an expense by reversing it while keeping the original in history", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByLabel("Group name").fill("Correction weekend");
  await page.getByLabel("Currency code (ISO 4217)").fill("USD");
  await page.getByLabel("People, one name per line").fill("Alex\nBlair\nCasey");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(
    page.getByRole("heading", { name: "Correction weekend" }),
  ).toBeVisible();

  await page.getByLabel("Description").fill("Dinner");
  await page.getByLabel("Amount (USD)", { exact: true }).fill("10.00");
  await page.getByLabel("Paid by").selectOption({ label: "Alex" });
  await page.getByRole("button", { name: "Post expense" }).click();

  const history = page.getByRole("region", { name: "Ledger history" });
  const balances = page.getByRole("region", { name: "Balances" });
  await expect(history.getByRole("listitem")).toHaveCount(1);
  await expect(balances.getByText("Alex is owed")).toBeVisible();

  const correction = page.getByRole("region", { name: "Correct an expense" });
  await expect(
    correction.getByLabel("Expense to reverse").locator("option"),
  ).toHaveCount(1);
  await expect(
    correction.getByLabel("Replacement amount (USD), optional"),
  ).toHaveCount(0);

  await correction.getByRole("button", { name: "Post correction" }).click();
  const correctionConfirm = page.getByRole("region", {
    name: "Confirm correction",
  });
  await expect(correctionConfirm).toContainText("Reverse $10.00");
  await correctionConfirm.getByRole("button", { name: "Cancel" }).click();
  await expect(history.getByRole("listitem")).toHaveCount(1);

  await correction.getByRole("button", { name: "Post correction" }).click();
  await correctionConfirm
    .getByRole("button", { name: "Confirm correction" })
    .click();

  await expect(history.getByRole("listitem")).toHaveCount(2);
  await expect(history.getByText("Dinner (corrected)")).toBeVisible();
  await expect(history.getByText("Correction · reversal")).toBeVisible();
  await expect(balances.getByText("Alex is settled")).toBeVisible();
  await expect(balances.getByText("Blair is settled")).toBeVisible();
  await expect(balances.getByText("Casey is settled")).toBeVisible();
});
