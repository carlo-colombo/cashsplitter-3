import { IDBFactory } from "fake-indexeddb";
import { expect, test } from "vitest";
import {
  confirmSplitwiseImportCommand,
  previewSplitwiseImportCommand,
} from "../../src/application/splitwise-import";
import { projectExpenseBalances } from "../../src/domain/expenses";
import { createGroupRepository } from "../../src/storage/groups";

const source = `Date,Description,Category,Cost,Currency,Alex,Sam
2026-03-01,Dinner,General,30.00,EUR,15.00,-15.00
2026-03-02,Alex paid Sam,Payment,5.00,EUR,5.00,-5.00`;

test("previews a Splitwise CSV without writing, then imports a balanced ledger", async () => {
  const repository = createGroupRepository(new IDBFactory());

  const preview = await previewSplitwiseImportCommand(repository, source);
  expect(preview).toMatchObject({
    success: true,
    value: {
      groupName: "Imported from Splitwise",
      currency: "EUR",
      members: [{ name: "Alex" }, { name: "Sam" }],
      expenses: [{ summary: "Dinner · 2026-03-01 · €30.00" }],
      settlements: [{ summary: "Alex paid Sam · €5.00" }],
      balances: [
        { name: "Alex", label: "is owed €20.00" },
        { name: "Sam", label: "owes €20.00" },
      ],
    },
  });
  expect(await repository.listGroups()).toEqual([]);
  expect(await repository.listAllRecords()).toEqual([]);

  const confirmed = await confirmSplitwiseImportCommand(
    repository,
    source,
    "Splitwise weekend",
  );
  expect(confirmed).toMatchObject({
    success: true,
    value: { groupName: "Splitwise weekend" },
  });

  const groups = await repository.listGroups();
  expect(groups).toHaveLength(1);
  const [group] = groups;
  expect(group.name).toBe("Splitwise weekend");
  const ledger = await repository.listLedgerRecords(group.id);
  expect(ledger).toHaveLength(2);
  expect(ledger.every((record) => record.groupId === group.id)).toBe(true);
  const balances = projectExpenseBalances(ledger, group.id, group.members);
  expect(balances.success).toBe(true);
  if (balances.success) {
    expect(
      balances.value
        .map(({ memberId, balance }) => [
          group.members.find(({ id }) => id === memberId)?.name,
          balance,
        ])
        .sort(([left], [right]) => String(left).localeCompare(String(right))),
    ).toEqual([
      ["Alex", 2000],
      ["Sam", -2000],
    ]);
  }
});

test("rejects importing the same file twice", async () => {
  const repository = createGroupRepository(new IDBFactory());
  await confirmSplitwiseImportCommand(repository, source, "First import");

  await expect(
    previewSplitwiseImportCommand(repository, source),
  ).resolves.toEqual({
    success: false,
    errors: ["This Splitwise file was already imported on this device."],
  });
  await expect(
    confirmSplitwiseImportCommand(repository, source, "Second import"),
  ).resolves.toEqual({
    success: false,
    errors: ["This Splitwise file was already imported on this device."],
  });
  expect(await repository.listGroups()).toHaveLength(1);
});

test("rejects an invalid CSV without writing anything", async () => {
  const repository = createGroupRepository(new IDBFactory());

  const result = await confirmSplitwiseImportCommand(
    repository,
    "Date,Description,Category,Cost,Currency,Alex,Sam\n2026-03-01,Dinner,General,10.00,EUR,6.00,-3.00",
    "Broken import",
  );
  expect(result).toMatchObject({
    success: false,
    errors: ["Line 2: the person amounts must add up to zero."],
  });
  expect(await repository.listGroups()).toEqual([]);
  expect(await repository.listAllRecords()).toEqual([]);
});
