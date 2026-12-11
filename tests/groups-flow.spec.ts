import { expect, test } from "@playwright/test";

test("creates a group, adds a person, then reloads and opens the saved group", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByLabel("Group name").fill("Weekend trip");
  await page.getByLabel("Currency code (ISO 4217)").fill("USD");
  await page.getByLabel("People, one name per line").fill("Alex\nSam");
  await page.getByRole("button", { name: "Create group" }).click();

  await expect(
    page.getByRole("heading", { name: "Weekend trip" }),
  ).toBeVisible();
  await expect(page.getByText("Currency: USD")).toBeVisible();
  await expect(page.getByLabel("Add a person")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Archive Alex" })).toHaveCount(
    0,
  );
  expect(
    await page
      .getByRole("region", { name: "People" })
      .getByRole("listitem")
      .locator("span")
      .allTextContents(),
  ).toEqual(expect.arrayContaining(["Alex", "Sam"]));

  await page.getByRole("button", { name: "Menu" }).click();
  await page
    .getByRole("navigation", { name: "App menu" })
    .getByRole("button", { name: "Manage group" })
    .click();
  await page.getByLabel("Add a person").fill("   ");
  await page.getByRole("button", { name: "Add person" }).click();
  await expect(page.getByRole("alert")).toHaveText("Enter a person's name.");
  await page.getByLabel("Add a person").fill("Taylor");
  await page.getByRole("button", { name: "Add person" }).click();
  await page.getByRole("button", { name: "Back to group" }).click();
  const people = page
    .getByRole("region", { name: "People" })
    .getByRole("listitem");
  await expect(people).toHaveCount(3);
  const displayedNames = await people.locator("span").allTextContents();
  expect(displayedNames).toEqual(
    expect.arrayContaining(["Alex", "Sam", "Taylor"]),
  );

  await page.getByRole("button", { name: "Back to groups" }).click();
  await page.reload();
  await page.getByRole("button", { name: "Open Weekend trip" }).click();

  await expect(
    page.getByRole("heading", { name: "Weekend trip" }),
  ).toBeVisible();
  expect(
    await page
      .getByRole("region", { name: "People" })
      .getByRole("listitem")
      .locator("span")
      .allTextContents(),
  ).toEqual(displayedNames);
});

test("defaults new groups to EUR while preserving explicitly selected currencies", async ({
  page,
}) => {
  await page.goto("./");
  const currency = page.getByLabel("Currency code (ISO 4217)");
  await expect(currency).toHaveValue("EUR");

  await page.getByLabel("Group name").fill("USD group");
  await currency.fill("USD");
  await page.getByLabel("People, one name per line").fill("Alex");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(page.getByText("Currency: USD")).toBeVisible();

  await page.getByRole("button", { name: "Back to groups" }).click();
  await expect(currency).toHaveValue("EUR");
  await page.getByLabel("Group name").fill("EUR group");
  await page.getByLabel("People, one name per line").fill("Sam");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(page.getByText("Currency: EUR")).toBeVisible();

  await page.getByRole("button", { name: "Back to groups" }).click();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Open USD group" }),
  ).toContainText("USD · 1 active person");
  await expect(
    page.getByRole("button", { name: "Open EUR group" }),
  ).toContainText("EUR · 1 active person");
});

test("creates and reopens a group offline after the shell service worker is ready", async ({
  page,
  context,
}) => {
  await page.goto("./");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Your groups" }),
  ).toBeVisible();

  await page.getByLabel("Group name").fill("Offline weekend");
  await page.getByLabel("Currency code (ISO 4217)").fill("USD");
  await page.getByLabel("People, one name per line").fill("Alex");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(
    page.getByRole("heading", { name: "Offline weekend" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Menu" }).click();
  await page
    .getByRole("navigation", { name: "App menu" })
    .getByRole("button", { name: "Manage group" })
    .click();
  await page.getByLabel("Add a person").fill("Sam");
  await page.getByRole("button", { name: "Add person" }).click();
  await page.getByRole("button", { name: "Back to group" }).click();
  const people = page
    .getByRole("region", { name: "People" })
    .getByRole("listitem");
  await expect(people).toHaveCount(2);

  await page.getByRole("button", { name: "Back to groups" }).click();
  await page.reload();
  await page.getByRole("button", { name: "Open Offline weekend" }).click();
  expect(await people.locator("span").allTextContents()).toEqual(
    expect.arrayContaining(["Alex", "Sam"]),
  );
});
