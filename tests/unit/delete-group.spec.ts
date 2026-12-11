import { IDBFactory } from "fake-indexeddb";
import { expect, test } from "vitest";
import { deleteGroupCommand } from "../../src/application/groups";
import { createGroupRepository } from "../../src/storage/groups";

test("deletes the confirmed group and leaves other groups' records untouched", async () => {
  const repository = createGroupRepository(new IDBFactory());
  let nextId = 0;
  const factories = {
    createId: () => `delete-command-${++nextId}`,
    now: () => `2026-03-22T00:00:${String(nextId).padStart(2, "0")}.000Z`,
  };
  const doomedGroupId = await repository.createGroup(
    {
      name: "Doomed group",
      currency: "EUR",
      minorUnitDigits: 2,
      memberNames: ["Alex"],
    },
    factories,
  );
  const keptGroupId = await repository.createGroup(
    {
      name: "Kept group",
      currency: "USD",
      minorUnitDigits: 2,
      memberNames: ["Sam"],
    },
    factories,
  );
  const before = await repository.listAllRecords();
  const keptRecords = before.filter((record) => record.groupId === keptGroupId);

  await expect(
    deleteGroupCommand(repository, "missing-group"),
  ).resolves.toEqual({
    success: false,
    errors: ["Choose a saved group."],
  });
  await expect(
    deleteGroupCommand(repository, doomedGroupId, () => false),
  ).resolves.toEqual({ success: true, cancelled: true });
  expect(await repository.listAllRecords()).toEqual(before);

  await expect(
    deleteGroupCommand(repository, doomedGroupId, () => true),
  ).resolves.toEqual({ success: true, value: undefined });
  expect((await repository.listGroups()).map(({ id }) => id)).toEqual([
    keptGroupId,
  ]);
  expect(await repository.listAllRecords()).toEqual(keptRecords);
});
