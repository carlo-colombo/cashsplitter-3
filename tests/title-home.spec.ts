import { expect, test } from "@playwright/test";

test("returns to saved groups from the CashSplitter title by keyboard and pointer", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByLabel("Group name").fill("Title navigation group");
  await page.getByLabel("People, one name per line").fill("Alex");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(
    page.getByRole("heading", { name: "Title navigation group" }),
  ).toBeVisible();

  const home = page.getByRole("button", { name: "CashSplitter home" });
  await home.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Your groups" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Open Title navigation group" }),
  ).toBeVisible();

  await home.click();
  await expect(
    page.getByRole("heading", { name: "Your groups" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Open Title navigation group" })
    .click();
  await page.getByRole("button", { name: "Back to groups" }).click();
  await expect(
    page.getByRole("button", { name: "Open Title navigation group" }),
  ).toBeVisible();

  await page
    .getByRole("button", { name: "Open Title navigation group" })
    .click();
  await home.click();
  await expect(
    page.getByRole("heading", { name: "Your groups" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Open Title navigation group" }),
  ).toBeVisible();
});
