import { expect, type Page, test } from "@playwright/test";

test("group creation and member additions persist as append-only IndexedDB records", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByLabel("Group name").fill("Kuwait trip");
  await page.getByLabel("Currency code (ISO 4217)").fill("KWD");
  await page.getByLabel("People, one name per line").fill("Alex\nSam");
  await page.getByRole("button", { name: "Create group" }).click();
  await page.getByRole("button", { name: "Menu" }).click();
  await page
    .getByRole("navigation", { name: "App menu" })
    .getByRole("button", { name: "Manage group" })
    .click();
  await page.getByLabel("Add a person").fill("Taylor");
  await page.getByRole("button", { name: "Add person" }).click();

  const records = await readStoredRecords(page);
  expect(records).toHaveLength(4);
  expect(new Set(records.map((record) => record.id)).size).toBe(4);

  const groupRecord = records.find((record) => record.type === "group-created");
  expect(groupRecord).toMatchObject({
    type: "group-created",
    name: "Kuwait trip",
    currency: "KWD",
    minorUnitDigits: 3,
  });
  expect(
    records.every((record) => record.groupId === groupRecord?.groupId),
  ).toBe(true);
  expect(
    records
      .filter((record) => record.type === "member-added")
      .map((record) => record.member?.name)
      .sort(),
  ).toEqual(["Alex", "Sam", "Taylor"]);

  await page.reload();
  await page.getByRole("button", { name: "Back to group" }).click();
  await page.getByRole("button", { name: "Back to groups" }).click();
  await page.getByRole("button", { name: "Open Kuwait trip" }).click();
  await expect(
    page.getByRole("heading", { name: "Kuwait trip" }),
  ).toBeVisible();
  expect(await readStoredRecords(page)).toEqual(records);
});

async function readStoredRecords(page: Page) {
  return page.evaluate(
    () =>
      new Promise<
        Array<{
          id: string;
          groupId: string;
          type: string;
          name?: string;
          currency?: string;
          minorUnitDigits?: number;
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
