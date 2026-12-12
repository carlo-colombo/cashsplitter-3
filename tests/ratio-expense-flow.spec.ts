import { expect, test } from "@playwright/test";

test("previews and posts a 2:1:1 ratio expense with balanced group balances", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByLabel("Group name").fill("Ratio weekend");
  await page.getByLabel("Currency code (ISO 4217)").fill("USD");
  await page.getByLabel("People, one name per line").fill("Alex\nBlair\nCasey");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(
    page.getByRole("heading", { name: "Ratio weekend" }),
  ).toBeVisible();

  await page.getByLabel("Description").fill("Shared dinner");
  await page.getByLabel("Amount (USD)").fill("10.01");
  await page.getByLabel("Split method").selectOption("ratio");
  await page.getByLabel("Paid by").selectOption({ label: "Alex" });
  await page.getByLabel("Alex ratio parts").fill("2");
  await page.getByLabel("Blair ratio parts").fill("1");
  await page.getByLabel("Casey ratio parts").fill("1");

  const preview = page.getByRole("region", { name: "Ratio-share preview" });
  const shares = await preview.getByRole("listitem").allTextContents();
  expect(shares).toHaveLength(3);
  expect(shares.join(" ")).toContain("Alex (2 parts): $5.01");
  expect(shares.join(" ")).toContain("Blair (1 parts): $2.50");
  expect(shares.join(" ")).toContain("Casey (1 parts): $2.50");

  await page.getByRole("button", { name: "Post expense" }).click();
  const history = page.getByRole("region", { name: "Ledger history" });
  const postedExpense = history.locator(".expense-history > li");
  await expect(postedExpense).toContainText("Shared dinner");
  await expect(postedExpense).toContainText("Paid by Alex");
  await expect(postedExpense).toContainText("Alex $5.01");
  await expect(postedExpense).toContainText("Blair $2.50");
  await expect(postedExpense).toContainText("Casey $2.50");

  const balances = page.getByRole("region", { name: "People" });
  await expect(balances.getByText("Alex is owed $5.00")).toBeVisible();
  await expect(balances.getByText("Blair owes $2.50")).toBeVisible();
  await expect(balances.getByText("Casey owes $2.50")).toBeVisible();
});
