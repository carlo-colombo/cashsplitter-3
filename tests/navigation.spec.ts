import { expect, test } from "@playwright/test";

test("opens and closes the app menu with the keyboard", async ({ page }) => {
  await page.goto("./");

  const menuButton = page.getByRole("button", { name: "Menu" });
  const menu = page.getByRole("navigation", { name: "App menu" });
  await expect(menuButton).toHaveAttribute("aria-expanded", "false");
  await expect(menu).toBeHidden();

  await menuButton.focus();
  await page.keyboard.press("Enter");
  await expect(menuButton).toHaveAttribute("aria-expanded", "true");
  await expect(menu).toBeVisible();

  await page.keyboard.press("Tab");
  await expect(menu.getByRole("button", { name: "Home" })).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(menuButton).toHaveAttribute("aria-expanded", "false");
  await expect(menu).toBeHidden();
  await expect(menuButton).toBeFocused();
});

test("moves focus to the view heading and follows browser Back and Forward", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByLabel("Group name").fill("Route group");
  await page.getByLabel("People, one name per line").fill("Alex");
  await page.getByRole("button", { name: "Create group" }).click();

  const groupHeading = page.getByRole("heading", { name: "Route group" });
  await expect(groupHeading).toBeFocused();
  await expect(page).toHaveURL(/#\/group\/[^/]+$/);
  expect(page.url()).not.toContain("Route%20group");
  expect(page.url()).not.toContain("Route group");

  await page.goBack();
  const groupsHeading = page.getByRole("heading", { name: "Your groups" });
  await expect(groupsHeading).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Open Route group" }),
  ).toBeVisible();

  await page.goForward();
  await expect(groupHeading).toBeFocused();
});

test("navigates home from the menu and the Back to groups button", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByLabel("Group name").fill("Menu group");
  await page.getByLabel("People, one name per line").fill("Alex");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(page.getByRole("heading", { name: "Menu group" })).toBeVisible();

  await page.getByRole("button", { name: "Menu" }).click();
  await page
    .getByRole("navigation", { name: "App menu" })
    .getByRole("button", { name: "Home" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Your groups" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Open Menu group" }).click();
  await expect(page.getByRole("heading", { name: "Menu group" })).toBeVisible();
  await page.getByRole("button", { name: "Back to groups" }).click();
  await expect(
    page.getByRole("heading", { name: "Your groups" }),
  ).toBeFocused();
});

test("falls back to the groups view for an unknown group id", async ({
  page,
}) => {
  await page.goto("./#/group/missing-group");

  await expect(
    page.getByRole("heading", { name: "Your groups" }),
  ).toBeVisible();
  await expect(
    page.getByText("That group is not available. Showing all groups."),
  ).toBeVisible();
  await expect(page).toHaveURL(/#\/$/);
});
