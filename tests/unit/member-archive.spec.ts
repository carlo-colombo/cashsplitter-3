import { IDBFactory } from "fake-indexeddb";
import { expect, test } from "vitest";
import { exportGroupBundleCommand } from "../../src/application/group-export";
import { changeMemberStatusCommand } from "../../src/application/groups";
import {
  createEqualExpenseRecord,
  createSettlementRecord,
  projectExpenseBalances,
} from "../../src/domain/expenses";
import type { MemberStatusChangedRecord } from "../../src/domain/groups";
import {
  decodeGroupBundle,
  serializeGroupBundle,
} from "../../src/share/group-bundle";
import { createGroupRepository } from "../../src/storage/groups";

test("replays append-only member status while preserving expense history and settlements", async () => {
  const repository = createGroupRepository(new IDBFactory());
  let nextId = 0;
  const factories = {
    createId: () => `record-${++nextId}`,
    now: () => `2026-03-22T00:00:${String(nextId).padStart(2, "0")}.000Z`,
  };
  const groupId = await repository.createGroup(
    {
      name: "Archive weekend",
      currency: "USD",
      minorUnitDigits: 2,
      memberNames: ["Alex", "Blair"],
    },
    factories,
  );
  const originalGroup = (await repository.listGroups())[0];
  const [alex, blair] = originalGroup.members;
  const expense = createEqualExpenseRecord(
    {
      description: "Dinner",
      amount: "10.00",
      date: "2026-03-22",
      payerId: alex.id,
    },
    originalGroup,
    factories,
  );
  if (!expense.success) throw new Error(expense.errors.join(" "));
  await repository.postExpense(expense.value);
  const expenseHistory = await repository.listExpenses(groupId);

  const blockedExpense = createEqualExpenseRecord(
    {
      description: "Attempted archived split",
      amount: "10.00",
      date: "2026-03-22",
      payerId: alex.id,
    },
    originalGroup,
    factories,
  );
  if (!blockedExpense.success) throw new Error(blockedExpense.errors.join(" "));

  await expect(
    changeMemberStatusCommand(
      repository,
      "another-group",
      blair.id,
      "archived",
      factories,
    ),
  ).resolves.toMatchObject({
    success: false,
    errors: ["Choose a saved group."],
  });
  await expect(
    changeMemberStatusCommand(
      repository,
      groupId,
      "outside-member",
      "archived",
      factories,
    ),
  ).resolves.toMatchObject({
    success: false,
    errors: ["Choose a person from this group."],
  });
  await expect(
    changeMemberStatusCommand(
      repository,
      groupId,
      blair.id,
      "archived",
      factories,
      () => false,
    ),
  ).resolves.toEqual({ success: true, cancelled: true });
  await expect(repository.listGroupRecords(groupId)).resolves.toHaveLength(3);

  await expect(
    changeMemberStatusCommand(
      repository,
      groupId,
      blair.id,
      "archived",
      factories,
      () => true,
    ),
  ).resolves.toEqual({ success: true, value: undefined });
  const archivedGroup = (await repository.listGroups())[0];
  expect(archivedGroup.members).toContainEqual({
    id: blair.id,
    name: "Blair",
    archived: true,
  });
  await expect(
    changeMemberStatusCommand(
      repository,
      groupId,
      blair.id,
      "archived",
      factories,
    ),
  ).resolves.toMatchObject({
    success: false,
    errors: ["This person is already archived."],
  });
  const staleStatus: MemberStatusChangedRecord = {
    id: factories.createId(),
    groupId,
    type: "member-status-changed",
    schemaVersion: 1,
    recordedAt: factories.now(),
    memberId: blair.id,
    status: "archived",
    previousStatusRecordId: null,
  };
  await expect(repository.appendMemberStatus(staleStatus)).rejects.toThrow(
    "Member status has changed; reload the group and try again.",
  );
  await expect(
    repository.appendMemberStatus({ ...staleStatus, groupId: "another-group" }),
  ).rejects.toThrow("Choose a saved group.");
  await expect(repository.listGroupRecords(groupId)).resolves.toHaveLength(4);
  await expect(repository.postExpense(blockedExpense.value)).rejects.toThrow(
    "Expense people must belong to this group.",
  );
  await expect(repository.listExpenses(groupId)).resolves.toEqual(
    expenseHistory,
  );

  const settlement = createSettlementRecord(
    { debtorId: blair.id, creditorId: alex.id, amount: "5.00" },
    archivedGroup,
    await repository.listLedgerRecords(groupId),
    factories,
  );
  expect(settlement.success).toBe(true);
  if (!settlement.success) throw new Error(settlement.errors.join(" "));
  await repository.postSettlement(settlement.value);
  expect(await repository.listExpenses(groupId)).toEqual(expenseHistory);
  const settledBalances = projectExpenseBalances(
    await repository.listLedgerRecords(groupId),
    groupId,
    archivedGroup.members,
  );
  expect(settledBalances).toMatchObject({
    success: true,
    value: [
      { memberId: alex.id, balance: 0 },
      { memberId: blair.id, balance: 0 },
    ],
  });

  await expect(
    changeMemberStatusCommand(
      repository,
      groupId,
      blair.id,
      "active",
      factories,
      () => true,
    ),
  ).resolves.toEqual({ success: true, value: undefined });
  const restoredGroup = (await repository.listGroups())[0];
  expect(restoredGroup.members).toContainEqual({ id: blair.id, name: "Blair" });
  const statusRecords = (await repository.listGroupRecords(groupId)).filter(
    (record) => record.type === "member-status-changed",
  );
  expect(statusRecords).toMatchObject([
    {
      memberId: blair.id,
      status: "archived",
      previousStatusRecordId: null,
    },
    {
      memberId: blair.id,
      status: "active",
      previousStatusRecordId: statusRecords[0]?.id,
    },
  ]);
  expect(await repository.listExpenses(groupId)).toEqual(expenseHistory);
  expect(
    projectExpenseBalances(
      await repository.listLedgerRecords(groupId),
      groupId,
      restoredGroup.members,
    ),
  ).toMatchObject({
    success: true,
    value: [
      { memberId: alex.id, balance: 0 },
      { memberId: blair.id, balance: 0 },
    ],
  });

  const exported = await exportGroupBundleCommand(
    repository,
    groupId,
    "2026-03-22T12:00:00.000Z",
  );
  expect(exported.success).toBe(true);
  if (!exported.success) throw new Error(exported.errors.join(" "));
  const decoded = decodeGroupBundle(serializeGroupBundle(exported.value));
  expect(decoded.success).toBe(true);
  if (!decoded.success) throw new Error(decoded.errors.join(" "));
  expect(
    decoded.value.records.filter(
      (record) => record.type === "member-status-changed",
    ),
  ).toEqual(statusRecords);

  const importedRepository = createGroupRepository(new IDBFactory());
  await importedRepository.importGroupRecords(decoded.value.records);
  await expect(importedRepository.listGroups()).resolves.toEqual([
    restoredGroup,
  ]);
  expect(await importedRepository.listLedgerRecords(groupId)).toEqual(
    await repository.listLedgerRecords(groupId),
  );
});
