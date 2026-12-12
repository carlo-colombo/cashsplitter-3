import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("lists an expense's shares per line with names and amounts", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("./");
  await page.getByLabel("Group name").fill("Aligned shares");
  await page.getByLabel("Currency code (ISO 4217)").fill("USD");
  await page.getByLabel("People, one name per line").fill("Alex\nBlair\nCasey");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(
    page.getByRole("heading", { name: "Aligned shares" }),
  ).toBeVisible();

  await page.getByLabel("Description").fill("Dinner");
  await page.getByLabel("Amount (USD)").fill("10.01");
  await page.getByLabel("Paid by").selectOption({ label: "Alex" });
  await page.getByRole("checkbox", { name: "Casey" }).uncheck();
  await page.getByRole("button", { name: "Post expense" }).click();

  const history = page.getByRole("region", { name: "Ledger history" });
  const shareLines = history
    .getByRole("list", { name: "Shares" })
    .getByRole("listitem");
  await expect(shareLines).toHaveCount(2);
  const lines = await shareLines.allTextContents();
  expect(lines).toHaveLength(2);
  for (const line of lines) {
    expect(line).toMatch(/^(Alex|Blair)\s*\$\d+\.\d{2}$/);
  }
  const joined = lines.join(" ");
  expect(joined).toContain("Alex");
  expect(joined).toContain("Blair");
  expect(joined).toContain("$5.01");
  expect(joined).toContain("$5.00");
  await expect(shareLines.first()).toBeVisible();
  await expect(shareLines.last()).toBeVisible();

  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
});
