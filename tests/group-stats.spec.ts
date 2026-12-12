import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("updates the group stats after posting an expense and a settlement", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByLabel("Group name").fill("Stats weekend");
  await page.getByLabel("Currency code (ISO 4217)").fill("USD");
  await page.getByLabel("People, one name per line").fill("Alex\nBlair");
  await page.getByRole("button", { name: "Create group" }).click();

  const stats = page.getByRole("region", { name: "Stats" });
  const stat = (name: string) =>
    stats
      .locator("dt", { hasText: name })
      .locator("xpath=following-sibling::dd[1]");
  await expect(
    stats.getByText("No expenses or settlements yet."),
  ).toBeVisible();

  await page.getByLabel("Description").fill("Dinner");
  await page.getByLabel("Amount (USD)").fill("10.00");
  await page.getByLabel("Paid by").selectOption({ label: "Alex" });
  await page.getByRole("button", { name: "Post expense" }).click();

  await expect(stat("Total expenses")).toHaveText("$10.00");
  await expect(stat("Expense entries")).toHaveText("1");
  await expect(stat("Total settled")).toHaveText("$0.00");
  await expect(stat("Settlements")).toHaveText("0");
  await expect(stat("Biggest payer")).toHaveText("Alex · $10.00");
  await expect(stat("Smallest payer")).toHaveText("Alex · $10.00");
  await expect(stat("Outstanding debits")).toHaveText("$5.00");
  await expect(stat("Outstanding credits")).toHaveText("$5.00");
  await expect(stat("Average expense")).toHaveText("$10.00");

  await page.getByRole("button", { name: "Settle up" }).click();
  await page.getByLabel("Creditor").selectOption({ label: "Alex" });
  await page.getByLabel("Settlement amount (USD)").fill("5.00");
  await page.getByRole("button", { name: "Post settlement" }).click();

  await expect(stat("Total settled")).toHaveText("$5.00");
  await expect(stat("Settlements")).toHaveText("1");
  await expect(stat("Outstanding debits")).toHaveText("$0.00");
  await expect(stat("Outstanding credits")).toHaveText("$0.00");

  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
});
