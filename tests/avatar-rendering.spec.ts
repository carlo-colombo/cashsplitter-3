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

test("shows payer and settlement avatars in the ledger history", async ({
  page,
}) => {
  await page.goto("./");

  await page.getByLabel("Group name").fill("Avatar ledger");
  await page.getByLabel("Currency code (ISO 4217)").fill("EUR");
  await page.getByLabel("People, one name per line").fill("Alex\nBlair");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(
    page.getByRole("heading", { name: "Avatar ledger" }),
  ).toBeVisible();

  await page.getByLabel("Description").fill("Dinner");
  await page.getByLabel("Amount (EUR)", { exact: true }).fill("10.00");
  await page.getByLabel("Paid by").selectOption({ label: "Alex" });
  await page.getByRole("button", { name: "Post expense" }).click();

  const history = page.getByRole("region", { name: "Ledger history" });
  const payerAvatar = history
    .getByRole("listitem")
    .filter({ hasText: "Dinner" })
    .locator("img.avatar");
  await expect(payerAvatar).toHaveCount(1);
  await expect(payerAvatar).toHaveAttribute("alt", "");
  await expect(payerAvatar).toHaveAttribute("aria-hidden", "true");
  await expect(payerAvatar).toHaveAttribute("src", /^data:image\/svg\+xml/);

  await page.getByRole("button", { name: "Settle up" }).click();
  const debtor = page.getByLabel("Debtor", { exact: true });
  const blairOption = debtor
    .locator("option")
    .filter({ hasText: "Blair owes" });
  const debtorId = await blairOption.getAttribute("value");
  if (!debtorId) throw new Error("Blair is not listed as a debtor.");
  await debtor.selectOption(debtorId);
  await page
    .getByLabel("Creditor", { exact: true })
    .selectOption({ label: "Alex" });
  await page.getByRole("button", { name: "Post settlement" }).click();

  const settlementAvatars = history
    .getByRole("listitem")
    .filter({ hasText: "Settlement" })
    .locator("img.avatar");
  await expect(settlementAvatars).toHaveCount(2);
  const settlementSources = await settlementAvatars.evaluateAll((images) =>
    images.map((image) => (image as HTMLImageElement).src),
  );
  expect(new Set(settlementSources).size).toBe(2);
  for (const source of settlementSources) {
    expect(source).toMatch(/^data:image\/svg\+xml/);
  }

  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
});
