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
  expect(await page.getByRole("listitem").allTextContents()).toEqual(
    expect.arrayContaining(["Alex", "Sam"]),
  );

  await page.getByLabel("Add a person").fill("Taylor");
  await page.getByRole("button", { name: "Add person" }).click();
  const people = page.getByRole("listitem");
  await expect(people).toHaveCount(3);
  const displayedNames = await people.allTextContents();
  expect(displayedNames).toEqual(
    expect.arrayContaining(["Alex", "Sam", "Taylor"]),
  );

  await page.getByRole("button", { name: "Back to groups" }).click();
  await page.reload();
  await page.getByRole("button", { name: "Open Weekend trip" }).click();

  await expect(
    page.getByRole("heading", { name: "Weekend trip" }),
  ).toBeVisible();
  expect(await page.getByRole("listitem").allTextContents()).toEqual(
    displayedNames,
  );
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

  await page.getByLabel("Add a person").fill("Sam");
  await page.getByRole("button", { name: "Add person" }).click();
  await expect(page.getByRole("listitem")).toHaveCount(2);

  await page.getByRole("button", { name: "Back to groups" }).click();
  await page.reload();
  await page.getByRole("button", { name: "Open Offline weekend" }).click();
  expect(await page.getByRole("listitem").allTextContents()).toEqual(
    expect.arrayContaining(["Alex", "Sam"]),
  );
});
