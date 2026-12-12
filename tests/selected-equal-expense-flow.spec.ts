import { expect, test } from "@playwright/test";

test("previews and posts an equal split for only selected group members", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByLabel("Group name").fill("Selected dinner");
  await page.getByLabel("Currency code (ISO 4217)").fill("USD");
  await page.getByLabel("People, one name per line").fill("Alex\nBlair\nCasey");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(
    page.getByRole("heading", { name: "Selected dinner" }),
  ).toBeVisible();

  await page.getByLabel("Description").fill("Dinner");
  await page.getByLabel("Amount (USD)").fill("10.01");
  await page.getByLabel("Paid by").selectOption({ label: "Alex" });
  await page.getByRole("checkbox", { name: "Casey" }).uncheck();

  const preview = page.getByRole("region", { name: "Equal-share preview" });
  const previewLines = await preview.getByRole("listitem").allTextContents();
  expect(previewLines).toHaveLength(2);
  expect(previewLines.join(" ")).toContain("$5.01");
  expect(previewLines.join(" ")).toContain("$5.00");
  expect(previewLines.join(" ")).not.toContain("Casey");

  await page.getByRole("button", { name: "Post expense" }).click();
  const history = page.getByRole("region", { name: "Ledger history" });
  const postedExpense = history.locator(".expense-history > li");
  await expect(postedExpense).toContainText("Dinner");
  await expect(postedExpense).toContainText("Alex");
  await expect(postedExpense).toContainText("Blair");
  await expect(postedExpense).not.toContainText("Casey");

  const balances = page.getByRole("region", { name: "People" });
  await expect(balances.getByText("Casey settled")).toBeVisible();
  await expect(balances.getByRole("listitem")).toHaveCount(3);
});
