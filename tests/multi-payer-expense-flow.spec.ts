import { expect, test } from "@playwright/test";

test("records one expense paid by two people and rejects a mismatched payer total", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByLabel("Group name").fill("Multi-payer trip");
  await page.getByLabel("Currency code (ISO 4217)").fill("USD");
  await page.getByLabel("People, one name per line").fill("Alex\nBlair\nCasey");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(
    page.getByRole("heading", { name: "Multi-payer trip" }),
  ).toBeVisible();

  await page.getByLabel("Description").fill("Group dinner");
  await page.getByLabel("Amount (USD)", { exact: true }).fill("100.00");
  await page.getByLabel("Split payment between people").check();
  await page.getByLabel("Alex paid (USD)").fill("60.00");
  await page.getByLabel("Blair paid (USD)").fill("40.00");
  await page.getByRole("button", { name: "Post expense" }).click();

  const history = page.getByRole("region", { name: "Ledger history" });
  await expect(history.locator(".expense-history > li")).toHaveCount(1);
  await expect(history.locator(".expense-history > li")).toContainText(
    "Group dinner",
  );
  await expect(history.locator(".expense-history > li")).toContainText(
    "Paid by",
  );
  await expect(history.locator(".expense-history > li")).toContainText(
    "$60.00",
  );
  await expect(history.locator(".expense-history > li")).toContainText(
    "$40.00",
  );
  const balances = page.getByRole("region", { name: "People" });
  const balanceItems = balances.getByRole("listitem");
  await expect(balanceItems).toHaveCount(3);
  expect(await zeroSumBalanceCents(await balanceItems.allTextContents())).toBe(
    0,
  );

  await page.getByLabel("Description").fill("Mismatched lunch");
  await page.getByLabel("Amount (USD)", { exact: true }).fill("10.00");
  await page.getByLabel("Split payment between people").check();
  await page.getByLabel("Alex paid (USD)").fill("5.00");
  await page.getByLabel("Blair paid (USD)").fill("4.99");
  await page.getByRole("button", { name: "Post expense" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Payer contributions must total exactly the expense amount.",
  );
  await expect(history.locator(".expense-history > li")).toHaveCount(1);
});

function zeroSumBalanceCents(lines: string[]): number {
  return lines.reduce((sum, line) => {
    const amount = /\$(\d+)(?:\.(\d{2}))?/.exec(line);
    if (!amount) return sum;
    const cents = Number(amount[1]) * 100 + Number(amount[2] ?? "00");
    return sum + (line.includes(" is owed ") ? cents : -cents);
  }, 0);
}
