import { expect, test } from "@playwright/test";

test("shows each member's balance beside their name and never leaks another group's balances", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByLabel("Group name").fill("Balance trip");
  await page.getByLabel("Currency code (ISO 4217)").fill("USD");
  await page.getByLabel("People, one name per line").fill("Alex\nBlair");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(
    page.getByRole("heading", { name: "Balance trip" }),
  ).toBeVisible();

  const people = page.getByRole("region", { name: "People" });
  await expect(people.getByText("Alex settled")).toBeVisible();
  await expect(
    people
      .locator("li", { hasText: "Alex settled" })
      .locator(".member-balance"),
  ).toHaveClass(/member-balance--settled/);
  await expect(people.getByText("Blair settled")).toBeVisible();

  await page.getByLabel("Description").fill("Dinner");
  await page.getByLabel("Amount (USD)", { exact: true }).fill("10.00");
  await page.getByLabel("Paid by").selectOption({ label: "Alex" });
  await page.getByRole("button", { name: "Post expense" }).click();
  await expect(people.getByText("Alex is owed $5.00")).toBeVisible();
  await expect(
    people
      .locator("li", { hasText: "Alex is owed $5.00" })
      .locator(".member-balance"),
  ).toHaveClass(/member-balance--credit/);
  await expect(people.getByText("Blair owes $5.00")).toBeVisible();
  await expect(
    people
      .locator("li", { hasText: "Blair owes $5.00" })
      .locator(".member-balance"),
  ).toHaveClass(/member-balance--debit/);

  await page.getByRole("button", { name: "Back to groups" }).click();
  await page.getByLabel("Group name").fill("Quiet group");
  await page.getByLabel("Currency code (ISO 4217)").fill("USD");
  await page.getByLabel("People, one name per line").fill("Casey\nDana");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(
    page.getByRole("heading", { name: "Quiet group" }),
  ).toBeVisible();

  await expect(people.getByText("Casey settled")).toBeVisible();
  await expect(people.getByText("Dana settled")).toBeVisible();
  await expect(people.getByText(/Alex|Blair/)).toHaveCount(0);
  await expect(people.getByText(/\$5\.00/)).toHaveCount(0);

  await page.getByLabel("Description").fill("Snacks");
  await page.getByLabel("Amount (USD)", { exact: true }).fill("6.00");
  await page.getByLabel("Paid by").selectOption({ label: "Casey" });
  await page.getByRole("button", { name: "Post expense" }).click();
  await expect(people.getByText("Casey is owed $3.00")).toBeVisible();
  await expect(people.getByText("Dana owes $3.00")).toBeVisible();
});
