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
  await expect(page.getByRole("button", { name: "Route group" })).toBeVisible();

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

  await page.getByRole("button", { name: "Menu group" }).click();
  await expect(page.getByRole("heading", { name: "Menu group" })).toBeVisible();
  await page.getByRole("button", { name: "Back to groups" }).click();
  await expect(
    page.getByRole("heading", { name: "Your groups" }),
  ).toBeFocused();
});

test("keeps import and export off the group overview and reachable from the menu", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByLabel("Group name").fill("Errands");
  await page.getByLabel("People, one name per line").fill("Alex");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(page.getByRole("heading", { name: "Errands" })).toBeVisible();

  await expect(page.getByLabel("Group bundle file")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Save / Download bundle" }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "Menu" }).click();
  const menu = page.getByRole("navigation", { name: "App menu" });
  await expect(
    menu.getByRole("button", { name: "Import a group" }),
  ).toBeEnabled();
  await menu.getByRole("button", { name: "Manage group" }).click();

  await expect(
    page.getByRole("heading", { name: "Manage group" }),
  ).toBeFocused();
  await expect(page).toHaveURL(/#\/group\/[^/]+\/manage$/);
  await expect(page.getByLabel("Group bundle file")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save / Download bundle" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Back to group" }).click();
  await expect(page.getByRole("heading", { name: "Errands" })).toBeFocused();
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

test("keeps the menu button visible while scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await page.goto("./");
  const menuButton = page.getByRole("button", { name: "Menu" });
  await page.evaluate(() => window.scrollTo(0, 400));
  await expect(menuButton).toBeInViewport();
  const box = await menuButton.boundingBox();
  expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(500);
});
