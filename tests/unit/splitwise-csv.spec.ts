import { expect, test } from "vitest";
import {
  parseSplitwiseCsv,
  type SplitwiseImport,
} from "../../src/share/splitwise-csv";

const header = "Date,Description,Category,Cost,Currency,Alex,Sam";

test("parses a valid export and keeps each person's net balance", async () => {
  const imported = await parse(`${header}
2026-03-01,Dinner,General,30.00,EUR,15.00,-15.00`);

  expect(imported.currency).toBe("EUR");
  expect(imported.minorUnitDigits).toBe(2);
  expect(imported.members.map(({ name }) => name)).toEqual(["Alex", "Sam"]);
  expect(imported.entries).toMatchObject([
    {
      kind: "expense",
      date: "2026-03-01",
      description: "Dinner",
      total: 3000,
      payers: [{ amount: 3000 }],
      allocations: [{ amount: 1500 }, { amount: 1500 }],
    },
  ]);
  expect(imported.balances.map(({ name, balance }) => [name, balance])).toEqual(
    [
      ["Alex", 1500],
      ["Sam", -1500],
    ],
  );
});

test("ignores leading comment lines and blank lines", async () => {
  const imported = await parse(`Note: does not include group expenses

${header}

2026-03-01,Dinner,General,30.00,EUR,15.00,-15.00

`);
  expect(imported.entries).toHaveLength(1);
});

test("keeps commas inside quoted descriptions", async () => {
  const imported = await parse(`${header}
2026-03-01,"Dinner, wine",General,30.00,EUR,15.00,-15.00`);

  expect(imported.entries[0]).toMatchObject({
    description: "Dinner, wine",
  });
});

test("parses payment rows as settlements from payer to receiver", async () => {
  const imported = await parse(`${header}
2026-03-01,Dinner,General,30.00,EUR,30.00,-30.00
2026-03-02,Alex paid Sam,Payment,5.00,EUR,5.00,-5.00`);

  expect(imported.entries[1]).toMatchObject({
    kind: "settlement",
    amount: 500,
    debtorId: imported.members[0].id,
    creditorId: imported.members[1].id,
  });
  expect(imported.balances.map(({ balance }) => balance)).toEqual([
    3500, -3500,
  ]);
});

test("accepts fractional amounts up to the currency precision", async () => {
  const imported = await parse(`${header}
2026-03-01,Snack,General,10.80,EUR,5.4,-5.4`);

  expect(imported.entries[0]).toMatchObject({
    kind: "expense",
    total: 1080,
    payers: [{ amount: 1080 }],
    allocations: [{ amount: 540 }, { amount: 540 }],
  });
});

test("skips the trailing total balance row", async () => {
  const imported = await parse(`${header}
2026-03-01,Dinner,General,30.00,EUR,15.00,-15.00
2026-03-02,Total balance, , ,EUR,15.00,-15.00`);

  expect(imported.entries).toHaveLength(1);
});

test("generates deterministic record ids from row content", async () => {
  const source = `${header}
2026-03-01,Dinner,General,30.00,EUR,15.00,-15.00
2026-03-01,Coffee,General,10.00,EUR,-10.00,10.00`;
  const first = await parse(source);
  const second = await parse(source);
  const changed = await parse(`${header}
2026-03-01,Dinner,General,31.00,EUR,15.50,-15.50
2026-03-01,Coffee,General,10.00,EUR,-10.00,10.00`);

  expect(second.groupId).toBe(first.groupId);
  expect(second.entries.map(({ id }) => id)).toEqual(
    first.entries.map(({ id }) => id),
  );
  expect(changed.groupId).not.toBe(first.groupId);
});

test("rejects an empty file", async () => {
  await expect(parseSplitwiseCsv("")).resolves.toEqual({
    success: false,
    errors: [
      "The Splitwise CSV header was not found. Expected: Date,Description,Category,Cost,Currency,<person>…",
    ],
  });
  await expect(parseSplitwiseCsv(header)).resolves.toEqual({
    success: false,
    errors: ["The Splitwise CSV has no expenses or payments to import."],
  });
});

test("rejects a row whose person amounts do not add up to zero", async () => {
  await expectInvalid(
    `${header}
2026-03-01,Dinner,General,10.00,EUR,6.00,-3.00`,
    "Line 2: the person amounts must add up to zero.",
  );
});

test("rejects a cost smaller than the amounts people are owed", async () => {
  await expectInvalid(
    `${header}
2026-03-01,Dinner,General,10.00,EUR,15.00,-15.00`,
    "Line 2: the cost is smaller than the amounts people are owed.",
  );
});

test("rejects a payment whose cost does not match the amount paid", async () => {
  await expectInvalid(
    `${header}
2026-03-01,Alex paid Sam,Payment,4.00,EUR,-5.00,5.00`,
    "Line 2: the payment cost must equal the amount paid.",
  );
});

test("rejects malformed rows and names the line", async () => {
  await expectInvalid(
    `${header}
2026-03-01,Dinner,General,10.00,EUR,5.00`,
    "Line 2: expected 7 columns but found 6.",
  );
  await expectInvalid(
    `${header}
2026-13-01,Dinner,General,10.00,EUR,5.00,-5.00`,
    "Line 2: “2026-13-01” is not a valid ISO date.",
  );
  await expectInvalid(
    `${header}
2026-03-01,Dinner,General,10.00,EUR,five,-5.00`,
    "Line 2: enter a valid EUR amount for Alex.",
  );
  await expectInvalid(
    `${header}
2026-03-01,Dinner,General,10.00,XYZ,5.00,-5.00`,
    "Line 2: “XYZ” is not a known currency.",
  );
  await expectInvalid(
    `${header}
2026-03-01,Dinner,General,-10.00,EUR,5.00,-5.00`,
    "Line 2: enter a positive cost.",
  );
});

test("rejects mixed currencies", async () => {
  await expectInvalid(
    `${header}
2026-03-01,Dinner,General,10.00,EUR,5.00,-5.00
2026-03-02,Coffee,General,10.00,USD,-5.00,5.00`,
    "Line 3: USD does not match EUR used earlier in the file.",
  );
});

test("rejects duplicate or empty header names", async () => {
  await expectInvalid(
    "Date,Description,Category,Cost,Currency,Alex,Alex",
    "The Splitwise CSV header lists “Alex” twice.",
  );
  await expectInvalid(
    "Date,Description,Category,Cost,Currency,Alex,",
    "The Splitwise CSV header has an empty person name.",
  );
});

async function parse(source: string): Promise<SplitwiseImport> {
  const result = await parseSplitwiseCsv(source);
  if (!result.success) throw new Error(result.errors.join(" "));
  return result.value;
}

async function expectInvalid(source: string, message: string) {
  const result = await parseSplitwiseCsv(source);
  expect(result.success).toBe(false);
  if (!result.success) expect(result.errors).toContain(message);
}
