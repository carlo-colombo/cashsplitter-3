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
