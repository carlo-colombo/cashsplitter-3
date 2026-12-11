import { IDBFactory } from "fake-indexeddb";
import { expect, test } from "vitest";
import { createEqualExpenseRecord } from "../../src/domain/expenses";
import { createGroupRepository } from "../../src/storage/groups";

test("deleteGroup removes every record of one group in a single transaction", async () => {
  const repository = createGroupRepository(new IDBFactory());
  let nextId = 0;
  const factories = {
    createId: () => `delete-storage-${++nextId}`,
    now: () => `2026-03-22T00:00:${String(nextId).padStart(2, "0")}.000Z`,
  };
  const doomedGroupId = await repository.createGroup(
    {
      name: "Doomed group",
      currency: "EUR",
      minorUnitDigits: 2,
      memberNames: ["Alex", "Blair"],
    },
    factories,
  );
  const keptGroupId = await repository.createGroup(
    {
      name: "Kept group",
      currency: "USD",
      minorUnitDigits: 2,
      memberNames: ["Sam", "Taylor"],
    },
    factories,
  );
  for (const groupId of [doomedGroupId, keptGroupId]) {
    const group = (await repository.listGroups()).find(
      ({ id }) => id === groupId,
    );
    if (!group) throw new Error("The test group was not created.");
    const expense = createEqualExpenseRecord(
      {
        description: "Dinner",
        amount: "10.00",
        date: "2026-03-22",
        payerId: group.members[0].id,
      },
      group,
      factories,
    );
    if (!expense.success) throw new Error(expense.errors.join(" "));
    await repository.postExpense(expense.value);
  }
  const before = await repository.listAllRecords();
  const keptRecords = before.filter((record) => record.groupId === keptGroupId);
  expect(
    before.filter((record) => record.groupId === doomedGroupId).length,
  ).toBeGreaterThan(1);

  await repository.deleteGroup(doomedGroupId);

  expect(await repository.listAllRecords()).toEqual(keptRecords);
  expect((await repository.listGroups()).map(({ id }) => id)).toEqual([
    keptGroupId,
  ]);
  await expect(repository.listLedgerRecords(keptGroupId)).resolves.toHaveLength(
    1,
  );
  await expect(repository.listLedgerRecords(doomedGroupId)).resolves.toEqual(
    [],
  );

  await repository.deleteGroup("missing-group");
  expect(await repository.listAllRecords()).toEqual(keptRecords);
});
