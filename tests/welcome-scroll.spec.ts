import { expect, test } from "@playwright/test";

const headingName = "Shared expenses, clearly accounted for.";
const description = "A private, offline-first ledger for trusted groups.";

test("compacts the welcome hero on scroll and restores it at the top on a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");

  const welcome = page.locator(".welcome");
  const heading = page.getByRole("heading", { name: headingName });
  const copy = page.getByText(description);
  await expect(copy).toBeVisible();
  await expect(heading).toBeVisible();
  const expandedHeight = (await welcome.boundingBox())?.height;
  if (expandedHeight === undefined) {
    throw new Error("Welcome hero is missing its layout box.");
  }

  await page.evaluate(() => window.scrollTo(0, 96));
  await expect(copy).toBeHidden();
  await expect(heading).toBeVisible();
  const compactHeight = (await welcome.boundingBox())?.height;
  if (compactHeight === undefined) {
    throw new Error("Welcome hero is missing its compact layout box.");
  }
  expect(compactHeight).toBeLessThan(expandedHeight);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    ),
  ).toBe(false);

  await page.getByLabel("Group name").fill("Phone group");
  await page.getByLabel("People, one name per line").fill("Alex");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(
    page.getByRole("heading", { name: "Phone group" }),
  ).toBeVisible();

  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(copy).toBeHidden();
  await expect(heading).toBeVisible();

  await page.getByRole("button", { name: "Back to groups" }).click();
  await expect(copy).toBeVisible();
  await expect(heading).toBeVisible();
});

test("compacts and restores the welcome hero without motion when reduced motion is requested", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");

  const welcome = page.locator(".welcome");
  const copy = page.getByText(description);
  await page.evaluate(() => window.scrollTo(0, 96));
  await expect(copy).toBeHidden();
  await expect(page.getByRole("heading", { name: headingName })).toBeVisible();
  await expect
    .poll(() =>
      welcome.evaluate(
        (element) => getComputedStyle(element).transitionDuration,
      ),
    )
    .toBe("0s");

  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(copy).toBeVisible();
});
