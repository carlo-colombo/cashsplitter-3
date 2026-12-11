import { IDBFactory } from "fake-indexeddb";
import { expect, test } from "vitest";
import {
  previewPendingImportCommand,
  previewPendingShareCommand,
} from "../../src/application/pending-import";
import type { GroupRecord, GroupSummary } from "../../src/domain/groups";
import { createShareInbox } from "../../src/pwa/share-inbox";
import {
  createGroupBundle,
  serializeGroupBundle,
} from "../../src/share/group-bundle";
import { createGroupRepository } from "../../src/storage/groups";

test("previews an inboxed file without writing it, then removes the inbox entry", async () => {
  const database = new IDBFactory();
  const repository = createGroupRepository(database);
  const shareInbox = createShareInbox(database);
  const id = "pending-share-1";
  await shareInbox.put({
    id,
    files: [
      {
        name: "weekend.json",
        type: "application/json",
        blob: new Blob([validBundleSource()]),
      },
    ],
  });

  const preview = await previewPendingImportCommand(repository, shareInbox, id);
  expect(preview).toMatchObject({
    success: true,
    value: {
      preview: {
        kind: "import",
        value: { groupName: "Shared weekend", people: [{ name: "Alex" }] },
      },
    },
  });
  await expect(repository.listGroups()).resolves.toEqual([]);

  await shareInbox.delete(id);
  await shareInbox.delete(id);
  await expect(shareInbox.get(id)).resolves.toBeUndefined();
});

test("rejects malformed inbox content without changing group storage", async () => {
  const database = new IDBFactory();
  const repository = createGroupRepository(database);
  const shareInbox = createShareInbox(database);
  await shareInbox.put({
    id: "pending-invalid-share",
    files: [
      {
        name: "not-a-bundle.json",
        type: "application/json",
        blob: new Blob(["{not valid JSON"]),
      },
    ],
  });

  await expect(
    previewPendingImportCommand(
      repository,
      shareInbox,
      "pending-invalid-share",
    ),
  ).resolves.toMatchObject({
    success: false,
    errors: ["The group bundle is not valid JSON."],
  });
  await expect(repository.listGroups()).resolves.toEqual([]);
});

test("routes an inboxed Splitwise CSV to the Splitwise preview without writing", async () => {
  const database = new IDBFactory();
  const repository = createGroupRepository(database);
  const shareInbox = createShareInbox(database);
  await shareInbox.put({
    id: "pending-splitwise-share",
    files: [
      {
        name: "splitwise.csv",
        type: "text/csv",
        blob: new Blob([
          "Date,Description,Category,Cost,Currency,Alex,Sam\n2026-03-01,Dinner,General,30.00,EUR,15.00,-15.00",
        ]),
      },
    ],
  });

  const preview = await previewPendingShareCommand(
    repository,
    shareInbox,
    "pending-splitwise-share",
  );
  expect(preview).toMatchObject({
    success: true,
    value: {
      kind: "splitwise",
      preview: {
        groupName: "Imported from Splitwise",
        currency: "EUR",
        expenses: [{ summary: "Dinner · 2026-03-01 · €30.00" }],
      },
    },
  });
  await expect(repository.listGroups()).resolves.toEqual([]);
});

function validBundleSource(): string {
  const group: GroupSummary = {
    id: "share-inbox-group",
    name: "Shared weekend",
    currency: "EUR",
    minorUnitDigits: 2,
    members: [{ id: "share-inbox-member", name: "Alex" }],
  };
  const records: GroupRecord[] = [
    {
      id: "share-inbox-group-created",
      groupId: group.id,
      type: "group-created",
      schemaVersion: 1,
      recordedAt: "2026-03-22T00:00:00.000Z",
      name: group.name,
      currency: group.currency,
      minorUnitDigits: group.minorUnitDigits,
    },
    {
      id: "share-inbox-member-added",
      groupId: group.id,
      type: "member-added",
      schemaVersion: 1,
      recordedAt: "2026-03-22T00:00:00.000Z",
      member: group.members[0],
    },
  ];
  const bundle = createGroupBundle(group, records, "2026-03-22T12:00:00.000Z");
  if (!bundle.success) throw new Error(bundle.errors.join(" "));
  return serializeGroupBundle(bundle.value);
}
