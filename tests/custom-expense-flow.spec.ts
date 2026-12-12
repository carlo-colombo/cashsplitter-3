import { expect, test } from "@playwright/test";

test("posts exact custom shares and rejects a one-cent mismatch without changing balances", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByLabel("Group name").fill("Custom weekend");
  await page.getByLabel("Currency code (ISO 4217)").fill("USD");
  await page.getByLabel("People, one name per line").fill("Alex\nBlair\nCasey");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(
    page.getByRole("heading", { name: "Custom weekend" }),
  ).toBeVisible();

  await page.getByLabel("Description").fill("Custom dinner");
  await page.getByLabel("Amount (USD)", { exact: true }).fill("10.00");
  await page.getByLabel("Split method").selectOption("custom");
  await page.getByLabel("Paid by").selectOption({ label: "Alex" });
  await page.getByLabel("Alex share (USD)").fill("5.00");
  await page.getByLabel("Blair share (USD)").fill("3.00");
  await page.getByLabel("Casey share (USD)").fill("2.00");

  const preview = page.getByRole("region", { name: "Custom-share preview" });
  await expect(preview.getByRole("listitem")).toHaveCount(3);
  await expect(preview).toContainText("Alex: $5.00");
  await expect(preview).toContainText("Blair: $3.00");
  await expect(preview).toContainText("Casey: $2.00");
  await page.getByRole("button", { name: "Post expense" }).click();

  const history = page.getByRole("region", { name: "Ledger history" });
  await expect(history.locator(".expense-history > li")).toHaveCount(1);
  await expect(history.locator(".expense-history > li")).toContainText(
    "Custom dinner",
  );
  await expect(history.locator(".expense-history > li")).toContainText(
    "Alex $5.00",
  );
  const balances = page.getByRole("region", { name: "People" });
  await expect(balances.getByText("Alex is owed $5.00")).toBeVisible();
  await expect(balances.getByText("Blair owes $3.00")).toBeVisible();
  await expect(balances.getByText("Casey owes $2.00")).toBeVisible();

  await page.getByLabel("Split method").selectOption("custom");
  await page.getByLabel("Description").fill("Mismatched lunch");
  await page.getByLabel("Amount (USD)", { exact: true }).fill("4.00");
  await page.getByLabel("Alex share (USD)").fill("1.00");
  await page.getByLabel("Blair share (USD)").fill("1.00");
  await page.getByLabel("Casey share (USD)").fill("1.99");
  await expect(preview).toContainText(
    "Custom shares must total exactly the expense amount.",
  );
  await page.getByRole("button", { name: "Post expense" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Custom shares must total exactly the expense amount.",
  );
  await expect(history.locator(".expense-history > li")).toHaveCount(1);
  await expect(balances.getByText("Alex is owed $5.00")).toBeVisible();
  await expect(balances.getByText("Blair owes $3.00")).toBeVisible();
  await expect(balances.getByText("Casey owes $2.00")).toBeVisible();
});
