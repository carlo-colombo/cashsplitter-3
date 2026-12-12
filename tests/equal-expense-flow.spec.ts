import { expect, test } from "@playwright/test";

test("previews an equal split, posts an expense, and reloads balances offline", async ({
  page,
  context,
}) => {
  await page.goto("./");
  await page.getByLabel("Group name").fill("Three-person trip");
  await page.getByLabel("Currency code (ISO 4217)").fill("USD");
  await page.getByLabel("People, one name per line").fill("Alex\nBlair\nCasey");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(
    page.getByRole("heading", { name: "Three-person trip" }),
  ).toBeVisible();

  await page.getByLabel("Description").fill("Dinner");
  await page.getByLabel("Amount (USD)").fill("10.00");
  await page.getByLabel("Paid by").selectOption({ label: "Alex" });
  const preview = page.getByRole("region", { name: "Equal-share preview" });
  const shares = await preview.getByRole("listitem").allTextContents();
  expect(shares).toHaveLength(3);
  expect(shares.filter((share) => share.includes("$3.34"))).toHaveLength(1);
  expect(shares.filter((share) => share.includes("$3.33"))).toHaveLength(2);

  await page.getByRole("button", { name: "Post expense" }).click();
  const history = page.getByRole("region", { name: "Ledger history" });
  await expect(history.locator(".expense-history > li")).toContainText(
    "Dinner",
  );
  await expect(history.locator(".expense-history > li")).toContainText(
    "$10.00",
  );
  await expect(history.locator(".expense-history > li")).toContainText(
    "Paid by Alex",
  );
  await expect(history.locator(".expense-history > li")).toContainText("$3.34");

  const balanceItems = page
    .getByRole("region", { name: "People" })
    .getByRole("listitem");
  await expect(balanceItems).toHaveCount(3);
  expect(await zeroSumBalanceCents(await balanceItems.allTextContents())).toBe(
    0,
  );

  await page.getByRole("button", { name: "Back to groups" }).click();
  await page.reload();
  await page.getByRole("button", { name: "Three-person trip" }).click();
  await expect(
    page.getByRole("region", { name: "Ledger history" }).getByText("Dinner"),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "People" }).getByText(/Alex is owed/),
  ).toBeVisible();

  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Three-person trip" }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Ledger history" }).getByText("Dinner"),
  ).toBeVisible();

  await page.getByLabel("Description").fill("Taxi");
  await page.getByLabel("Amount (USD)", { exact: true }).fill("3.00");
  await page.getByLabel("Paid by").selectOption({ label: "Blair" });
  await page.getByRole("button", { name: "Post expense" }).click();
  const offlineHistory = page.getByRole("region", { name: "Ledger history" });
  await expect(offlineHistory.locator(".expense-history > li")).toHaveCount(2);
  await expect(offlineHistory.getByText("Taxi")).toBeVisible();
  const offlineBalances = page
    .getByRole("region", { name: "People" })
    .getByRole("listitem");
  await expect(offlineBalances).toHaveCount(3);
  expect(
    await zeroSumBalanceCents(await offlineBalances.allTextContents()),
  ).toBe(0);

  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Three-person trip" }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Ledger history" }).getByText("Dinner"),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Ledger history" }).getByText("Taxi"),
  ).toBeVisible();
  expect(await zeroSumBalanceCents(await balanceItems.allTextContents())).toBe(
    0,
  );
});

function zeroSumBalanceCents(lines: string[]): number {
  return lines.reduce((sum, line) => {
    const amount = /\$(\d+)(?:\.(\d{2}))?/.exec(line);
    if (!amount) return sum;
    const cents = Number(amount[1]) * 100 + Number(amount[2] ?? "00");
    return sum + (line.includes(" is owed ") ? cents : -cents);
  }, 0);
}
