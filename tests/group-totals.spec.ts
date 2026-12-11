import { expect, test } from "@playwright/test";

test("shows each group's total expense on the home page", async ({ page }) => {
  await page.goto("./");

  await page.getByLabel("Group name").fill("Alpha trip");
  await page.getByLabel("Currency code (ISO 4217)").fill("USD");
  await page.getByLabel("People, one name per line").fill("Alex\nBlair");
  await page.getByRole("button", { name: "Create group" }).click();
  await page.getByLabel("Description").fill("Dinner");
  await page.getByLabel("Amount (USD)", { exact: true }).fill("10.00");
  await page.getByLabel("Paid by").selectOption({ label: "Alex" });
  await page.getByRole("button", { name: "Post expense" }).click();
  await expect(
    page.getByRole("region", { name: "People" }).getByText("Alex is owed"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Back to groups" }).click();

  await page.getByLabel("Group name").fill("Beta trip");
  await page.getByLabel("Currency code (ISO 4217)").fill("USD");
  await page.getByLabel("People, one name per line").fill("Casey\nDana");
  await page.getByRole("button", { name: "Create group" }).click();
  await page.getByLabel("Description").fill("Train");
  await page.getByLabel("Amount (USD)", { exact: true }).fill("25.50");
  await page.getByLabel("Paid by").selectOption({ label: "Casey" });
  await page.getByRole("button", { name: "Post expense" }).click();
  await expect(
    page.getByRole("region", { name: "People" }).getByText("Casey is owed"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Back to groups" }).click();

  await expect(page.getByRole("button", { name: "Alpha trip" })).toContainText(
    "$10.00",
  );
  await expect(page.getByRole("button", { name: "Beta trip" })).toContainText(
    "$25.50",
  );
  await expect(
    page.getByRole("button", { name: "Alpha trip" }),
  ).not.toContainText("$25.50");
  const alpha = page.getByRole("button", { name: "Alpha trip" });
  await expect(alpha.locator(".group-info > strong")).toHaveText("Alpha trip");
  await expect(alpha.locator(".group-info > span").first()).toHaveText(
    "USD · 2 active people",
  );
  await expect(alpha.locator(".group-total")).toHaveText("$10.00");
});
