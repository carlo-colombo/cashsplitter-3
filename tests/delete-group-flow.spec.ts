import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

test("cancels, exports first, then deletes one group and updates the home list", async ({
  page,
}) => {
  await page.goto("./");
  await createGroup(page, "Delete me", "Alex");
  await page.getByRole("button", { name: "Back to groups" }).click();
  await createGroup(page, "Keep me", "Sam");
  await page.getByRole("button", { name: "Back to groups" }).click();

  await page.getByRole("button", { name: "Open Delete me" }).click();
  await page.getByRole("button", { name: "Menu" }).click();
  await page
    .getByRole("navigation", { name: "App menu" })
    .getByRole("button", { name: "Manage group" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Manage group" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Delete group" }).click();
  const confirmation = page.getByRole("region", {
    name: "Delete this group?",
  });
  await expect(confirmation).toBeVisible();
  await expect(confirmation).toContainText(
    "removes its people and its whole ledger history from this device",
  );
  await expect(confirmation).toContainText("There is no undo");
  await expect(confirmation).toContainText(
    "an exported bundle is the only copy afterwards",
  );

  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);

  await confirmation.getByRole("button", { name: "Cancel" }).click();
  await expect(confirmation).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Open Delete me" }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "Delete group" }).click();
  await page.getByRole("button", { name: "Export bundle first" }).click();
  const exportConfirmation = page.getByRole("region", {
    name: "Confirm saving",
  });
  await expect(exportConfirmation).toBeVisible();
  await exportConfirmation.getByRole("button", { name: "Cancel" }).click();
  await expect(exportConfirmation).toHaveCount(0);

  await page
    .getByRole("region", { name: "Delete this group?" })
    .getByRole("button", { name: "Delete group" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Your groups" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Open Delete me" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Open Keep me" }),
  ).toBeVisible();

  await page.reload();
  await expect(
    page.getByRole("button", { name: "Open Delete me" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Open Keep me" }),
  ).toBeVisible();
});

async function createGroup(
  page: Page,
  name: string,
  member: string,
): Promise<void> {
  await page.getByLabel("Group name").fill(name);
  await page.getByLabel("Currency code (ISO 4217)").fill("EUR");
  await page.getByLabel("People, one name per line").fill(member);
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
}
