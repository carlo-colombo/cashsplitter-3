import { expect, type Page, test } from "@playwright/test";

test("archives a member, settles their balance, and restores the same history identity", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByLabel("Group name").fill("Archive trip");
  await page.getByLabel("Currency code (ISO 4217)").fill("USD");
  await page.getByLabel("People, one name per line").fill("Alex\nBlair");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(
    page.getByRole("heading", { name: "Archive trip" }),
  ).toBeVisible();

  await page.getByLabel("Description").fill("Dinner");
  await page.getByLabel("Amount (USD)").fill("10.00");
  await page.getByLabel("Paid by").selectOption({ label: "Alex" });
  await page.getByRole("button", { name: "Post expense" }).click();
  const initialRecords = await readStoredRecords(page);
  const blairId = initialRecords.find(
    (record) =>
      record.type === "member-added" && record.member?.name === "Blair",
  )?.member?.id;
  const dinner = initialRecords.find(
    (record) => record.type === "expense-posted",
  );
  expect(blairId).toBeTruthy();
  expect(dinner).toBeTruthy();

  await openManageGroup(page);
  await page.getByRole("button", { name: "Archive Blair" }).click();
  await page.getByRole("button", { name: "Archive person" }).click();
  await expect(page.getByText("Blair (archived)")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Restore Blair" }),
  ).toBeVisible();
  const managePeople = page.getByRole("region", { name: "People" });
  const restoreButton = page.getByRole("button", { name: "Restore Blair" });
  const blairRow = managePeople
    .getByRole("listitem")
    .filter({ has: restoreButton });
  const buttonOnTheRight = await blairRow.evaluate((row) => {
    const button = row.querySelector("button");
    if (!button) return false;
    const rowRect = row.getBoundingClientRect();
    const buttonRect = button.getBoundingClientRect();
    return buttonRect.right > rowRect.left + rowRect.width * 0.75;
  });
  expect(buttonOnTheRight).toBe(true);
  await page.getByRole("button", { name: "Back to group" }).click();
  await expect(page.getByLabel("Paid by").locator("option")).toHaveCount(1);
  await expect(
    page
      .getByRole("group", { name: "People sharing this expense" })
      .getByRole("checkbox"),
  ).toHaveCount(1);
  await expect(
    page
      .getByRole("group", { name: "People sharing this expense" })
      .getByRole("checkbox", { name: "Blair" }),
  ).toHaveCount(0);

  await page.getByLabel("Description").fill("Coffee");
  await page.getByLabel("Amount (USD)", { exact: true }).fill("4.00");
  await page.getByLabel("Paid by").selectOption({ label: "Alex" });
  await page.getByRole("button", { name: "Post expense" }).click();
  const people = page.getByRole("region", { name: "People" });
  await expect(people.getByText("Blair (archived)")).toBeVisible();
  await expect(people.getByText(/Blair owes/)).toHaveCount(0);

  await page.getByRole("button", { name: "Settle up" }).click();
  await page.getByLabel("Debtor").selectOption({ label: "Blair owes $5.00" });
  await page.getByLabel("Creditor").selectOption({ label: "Alex" });
  await page.getByLabel("Settlement amount (USD)").fill("5.00");
  await page.getByRole("button", { name: "Post settlement" }).click();
  await expect(people.getByText("Alex settled")).toBeVisible();
  await expect(people.getByText(/Blair owes/)).toHaveCount(0);
  const history = page.getByRole("region", { name: "Ledger history" });
  await expect(history.getByText("Dinner")).toBeVisible();
  await expect(history.getByText("Blair paid Alex $5.00")).toBeVisible();
  await expect(history.locator(".expense-history > li")).toHaveCount(3);

  await openManageGroup(page);
  await page.getByRole("button", { name: "Restore Blair" }).click();
  await page.getByRole("button", { name: "Restore person" }).click();
  await expect(page.getByText("Blair (archived)")).toHaveCount(0);
  await page.getByRole("button", { name: "Back to group" }).click();
  await expect(
    page
      .getByRole("group", { name: "People sharing this expense" })
      .getByRole("checkbox", { name: "Blair" }),
  ).toBeVisible();

  const finalRecords = await readStoredRecords(page);
  expect(finalRecords).toHaveLength(initialRecords.length + 4);
  expect(finalRecords.find((record) => record.id === dinner?.id)).toEqual(
    dinner,
  );
  const statuses = finalRecords.filter(
    (record) =>
      record.type === "member-status-changed" && record.memberId === blairId,
  );
  const archiveStatus = statuses.find((record) => record.status === "archived");
  const restoreStatus = statuses.find((record) => record.status === "active");
  expect(archiveStatus?.previousStatusRecordId).toBeNull();
  expect(restoreStatus?.previousStatusRecordId).toBe(archiveStatus?.id);
  expect(
    finalRecords.filter(
      (record) =>
        record.type === "member-added" && record.member?.id === blairId,
    ),
  ).toHaveLength(1);
});

async function openManageGroup(page: Page) {
  await page.getByRole("button", { name: "Menu" }).click();
  await page
    .getByRole("navigation", { name: "App menu" })
    .getByRole("button", { name: "Manage group" })
    .click();
}

async function readStoredRecords(page: Page) {
  return page.evaluate(
    () =>
      new Promise<
        Array<{
          id: string;
          type: string;
          memberId?: string;
          status?: string;
          previousStatusRecordId?: string | null;
          member?: { id: string; name: string };
        }>
      >((resolve, reject) => {
        const openRequest = indexedDB.open("cashsplitter");
        openRequest.onerror = () => reject(openRequest.error);
        openRequest.onsuccess = () => {
          const database = openRequest.result;
          const request = database
            .transaction("records", "readonly")
            .objectStore("records")
            .getAll();
          request.onsuccess = () => {
            resolve(request.result);
            database.close();
          };
          request.onerror = () => reject(request.error);
        };
      }),
  );
}
