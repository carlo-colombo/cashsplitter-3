import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("renders distinct decorative avatars for groups and people", async ({
  page,
}) => {
  await page.goto("./");

  await page.getByLabel("Group name").fill("Avatar trip");
  await page.getByLabel("Currency code (ISO 4217)").fill("EUR");
  await page.getByLabel("People, one name per line").fill("Alex\nSam");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(
    page.getByRole("heading", { name: "Avatar trip" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Back to groups" }).click();

  await page.getByLabel("Group name").fill("Avatar club");
  await page.getByLabel("Currency code (ISO 4217)").fill("EUR");
  await page.getByLabel("People, one name per line").fill("Blair\nCasey");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(
    page.getByRole("heading", { name: "Avatar club" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Back to groups" }).click();

  const groupAvatars = page.locator(".group-list img.avatar");
  await expect(groupAvatars).toHaveCount(2);
  const groupSources = await groupAvatars.evaluateAll((images) =>
    images.map((image) => (image as HTMLImageElement).src),
  );
  expect(new Set(groupSources).size).toBe(2);
  for (const source of groupSources) {
    expect(source).toMatch(/^data:image\/svg\+xml/);
  }

  await page.getByRole("button", { name: "Open Avatar trip" }).click();
  const groupHero = page.locator(".avatar--group-hero");
  await expect(groupHero).toHaveCount(1);
  await expect(groupHero).toBeVisible();
  const peopleAvatars = page
    .getByRole("region", { name: "People" })
    .locator("img.avatar");
  await expect(peopleAvatars).toHaveCount(2);
  const peopleSources = await peopleAvatars.evaluateAll((images) =>
    images.map((image) => (image as HTMLImageElement).src),
  );
  expect(new Set(peopleSources).size).toBe(2);

  await page.getByRole("button", { name: "Menu" }).click();
  await page
    .getByRole("navigation", { name: "App menu" })
    .getByRole("button", { name: "Manage group" })
    .click();
  await expect(page.locator(".member-list img.avatar")).toHaveCount(2);

  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
});
