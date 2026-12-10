import { expect, test } from "@playwright/test";

test("corrects an expense with a replacement while keeping the original in history", async ({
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
  await correction
    .getByLabel("Replacement amount (USD), optional")
    .fill("1.234");
  await correction.getByRole("button", { name: "Post correction" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Enter a positive amount with up to 2 decimal places.",
  );
  await expect(history.getByRole("listitem")).toHaveCount(1);

  await correction
    .getByLabel("Replacement amount (USD), optional")
    .fill("12.00");
  const preview = page.getByRole("region", { name: "Replacement preview" });
  await expect(preview.getByRole("listitem")).toHaveCount(3);

  page.once("dialog", (dialog) => dialog.accept());
  await correction.getByRole("button", { name: "Post correction" }).click();

  await expect(history.getByRole("listitem")).toHaveCount(3);
  await expect(history.getByText("Dinner (corrected)")).toBeVisible();
  await expect(history.getByText("Correction · reversal")).toBeVisible();
  await expect(history.getByText("Dinner (replacement)")).toBeVisible();
  await expect(balances.getByText("Alex is owed $8.00")).toBeVisible();
  await expect(balances.getByText("Blair owes $4.00")).toBeVisible();
  await expect(balances.getByText("Casey owes $4.00")).toBeVisible();
});
