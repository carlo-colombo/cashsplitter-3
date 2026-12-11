import type {
  ExpenseAllocation,
  ExpensePayerContribution,
} from "../domain/expenses";
import type { GroupSummary, Validation } from "../domain/groups";
import {
  createGroupBundle,
  type GroupBundle,
  type GroupBundleRecord,
} from "./group-bundle";

const maxEntries = 5000;
const defaultGroupName = "Imported from Splitwise";

export type SplitwiseMember = { id: string; name: string };

export type SplitwiseBalance = {
  memberId: string;
  name: string;
  balance: number;
};

type SplitwiseEntryBase = {
  id: string;
  date: string;
  description: string;
  category: string;
  recordedAt: string;
};

export type SplitwiseExpense = SplitwiseEntryBase & {
  kind: "expense";
  total: number;
  payers: ExpensePayerContribution[];
  allocations: ExpenseAllocation[];
};

export type SplitwiseSettlement = SplitwiseEntryBase & {
  kind: "settlement";
  amount: number;
  debtorId: string;
  creditorId: string;
};

export type SplitwiseEntry = SplitwiseExpense | SplitwiseSettlement;

export type SplitwiseImport = {
  groupId: string;
  groupName: string;
  currency: string;
  minorUnitDigits: number;
  members: SplitwiseMember[];
  entries: SplitwiseEntry[];
  balances: SplitwiseBalance[];
};

type CsvRecord = { fields: string[]; line: number };

type ParsedRow = {
  line: number;
  date: string;
  description: string;
  category: string;
  cost: number;
  currency: string;
  amounts: number[];
};

export async function parseSplitwiseCsv(
  source: string,
): Promise<Validation<SplitwiseImport>> {
  let records: CsvRecord[];
  try {
    records = parseCsv(source.replace(/^\uFEFF/, ""));
  } catch (error) {
    return invalid(
      error instanceof Error ? error.message : "Could not read the CSV.",
    );
  }

  const headerIndex = records.findIndex(
    ({ fields }) => fields[0]?.trim().toLowerCase() === "date",
  );
  if (headerIndex < 0) {
    return invalid(
      "The Splitwise CSV header was not found. Expected: Date,Description,Category,Cost,Currency,<person>…",
    );
  }
  const header = records[headerIndex].fields.map((field) => field.trim());
  const columns = header.map((column) => column.toLowerCase());
  if (
    columns[0] !== "date" ||
    columns[1] !== "description" ||
    columns[2] !== "category" ||
    columns[3] !== "cost" ||
    columns[4] !== "currency"
  ) {
    return invalid(
      "The Splitwise CSV header must be: Date,Description,Category,Cost,Currency,<person>…",
    );
  }
  const memberNames = header.slice(5);
  if (memberNames.length === 0) {
    return invalid("The Splitwise CSV header must list at least one person.");
  }
  const seenNames = new Set<string>();
  for (const name of memberNames) {
    if (!name) {
      return invalid("The Splitwise CSV header has an empty person name.");
    }
    const key = name.toLocaleLowerCase();
    if (seenNames.has(key)) {
      return invalid(`The Splitwise CSV header lists “${name}” twice.`);
    }
    seenNames.add(key);
  }

  const rows: ParsedRow[] = [];
  let currency: string | undefined;
  let minorUnitDigits: number | undefined;

  for (const record of records.slice(headerIndex + 1)) {
    const { fields, line } = record;
    if (fields.every((field) => !field.trim())) continue;
    if (fields.length !== header.length) {
      return invalid(
        `Line ${line}: expected ${header.length} columns but found ${fields.length}.`,
      );
    }

    const date = fields[0].trim();
    const description = fields[1].trim();
    const category = fields[2].trim();
    const costText = fields[3].trim();
    const rowCurrency = fields[4].trim().toUpperCase();
    if (
      description.toLocaleLowerCase() === "total balance" &&
      costText === ""
    ) {
      continue;
    }

    if (!isIsoDate(date)) {
      return invalid(`Line ${line}: “${date}” is not a valid ISO date.`);
    }
    if (
      !/^[A-Z]{3}$/.test(rowCurrency) ||
      !Intl.supportedValuesOf("currency").includes(rowCurrency)
    ) {
      return invalid(`Line ${line}: “${rowCurrency}” is not a known currency.`);
    }
    if (currency === undefined) {
      currency = rowCurrency;
      minorUnitDigits = currencyDigits(rowCurrency);
      if (minorUnitDigits === undefined) {
        return invalid(
          `Line ${line}: could not determine ${rowCurrency} precision.`,
        );
      }
    } else if (rowCurrency !== currency) {
      return invalid(
        `Line ${line}: ${rowCurrency} does not match ${currency} used earlier in the file.`,
      );
    }
    const digits = minorUnitDigits as number;

    const amounts: number[] = [];
    for (let index = 0; index < memberNames.length; index += 1) {
      const amount = parseMinorAmount(fields[5 + index] ?? "", digits);
      if (amount === null) {
        return invalid(
          `Line ${line}: enter a valid ${rowCurrency} amount for ${memberNames[index]}.`,
        );
      }
      amounts.push(amount);
    }
    const amountTotal = amounts.reduce(
      (sum, amount) => sum + BigInt(amount),
      0n,
    );
    if (amountTotal !== 0n) {
      return invalid(`Line ${line}: the person amounts must add up to zero.`);
    }

    const cost = parseMinorAmount(costText, digits);
    if (cost === null || cost <= 0) {
      return invalid(`Line ${line}: enter a positive cost.`);
    }
    const positives = amounts.filter((amount) => amount > 0);
    const negatives = amounts.filter((amount) => amount < 0);
    const positiveTotal = positives.reduce(
      (sum, amount) => sum + BigInt(amount),
      0n,
    );
    const isPayment = category.toLocaleLowerCase() === "payment";
    if (isPayment) {
      if (positives.length !== 1 || negatives.length !== 1) {
        return invalid(
          `Line ${line}: a payment needs exactly one payer and one receiver.`,
        );
      }
      if (BigInt(cost) !== positiveTotal) {
        return invalid(
          `Line ${line}: the payment cost must equal the amount paid.`,
        );
      }
    } else {
      if (positives.length === 0) {
        return invalid(
          `Line ${line}: an expense needs someone who paid or is owed.`,
        );
      }
      if (positiveTotal > BigInt(cost)) {
        return invalid(
          `Line ${line}: the cost is smaller than the amounts people are owed.`,
        );
      }
    }

    rows.push({
      line,
      date,
      description,
      category,
      cost,
      currency: rowCurrency,
      amounts,
    });
    if (rows.length > maxEntries) {
      return invalid(
        `The Splitwise CSV has more than ${maxEntries} rows. Split the export into smaller files.`,
      );
    }
  }

  if (rows.length === 0) {
    return invalid("The Splitwise CSV has no expenses or payments to import.");
  }

  const resolvedCurrency = currency as string;
  const resolvedDigits = minorUnitDigits as number;
  const memberIds = await Promise.all(
    memberNames.map(
      async (name) => `splitwise-member-${await shortHash(`member:${name}`)}`,
    ),
  );
  const members = memberNames.map((name, index) => ({
    id: memberIds[index],
    name,
  }));

  const canonicalRows = rows.map((row) =>
    canonicalRow(row, memberNames.length),
  );
  const groupId = `splitwise-group-${await shortHash(
    [resolvedCurrency, ...memberNames, ...canonicalRows].join("\n"),
  )}`;
  const rowHashes = new Map<string, string>();
  const occurrences = new Map<string, number>();
  const entries: SplitwiseEntry[] = [];
  for (const [index, row] of rows.entries()) {
    const canonical = canonicalRows[index];
    let rowHash = rowHashes.get(canonical);
    if (rowHash === undefined) {
      rowHash = await shortHash(canonical);
      rowHashes.set(canonical, rowHash);
    }
    const occurrence = (occurrences.get(canonical) ?? 0) + 1;
    occurrences.set(canonical, occurrence);
    const base = {
      id: `${groupId}-row-${rowHash}-${occurrence}`,
      date: row.date,
      description: row.description || row.category || "Splitwise import",
      category: row.category,
      recordedAt: `${row.date}T00:00:00.000Z`,
    };
    if (row.category.toLocaleLowerCase() === "payment") {
      // Splitwise exports a payment as a positive payer column and a negative receiver column.
      const debtorIndex = row.amounts.findIndex((amount) => amount > 0);
      const creditorIndex = row.amounts.findIndex((amount) => amount < 0);
      entries.push({
        ...base,
        kind: "settlement",
        amount: row.cost,
        debtorId: memberIds[debtorIndex],
        creditorId: memberIds[creditorIndex],
      });
    } else {
      entries.push({
        ...base,
        kind: "expense",
        total: row.cost,
        ...expenseShares(row.amounts, memberIds, row.cost),
      });
    }
  }

  const balances: SplitwiseBalance[] = [];
  const balanceTotals = memberNames.map(() => 0n);
  for (const row of rows) {
    for (const [index, amount] of row.amounts.entries()) {
      balanceTotals[index] += BigInt(amount);
    }
  }
  for (const [index, total] of balanceTotals.entries()) {
    if (
      total > BigInt(Number.MAX_SAFE_INTEGER) ||
      total < BigInt(Number.MIN_SAFE_INTEGER)
    ) {
      return invalid("A person's balance exceeds the safe integer range.");
    }
    balances.push({
      memberId: memberIds[index],
      name: memberNames[index],
      balance: Number(total),
    });
  }

  return {
    success: true,
    value: {
      groupId,
      groupName: defaultGroupName,
      currency: resolvedCurrency,
      minorUnitDigits: resolvedDigits,
      members,
      entries,
      balances,
    },
  };
}

export function splitwiseGroupBundle(
  imported: SplitwiseImport,
  groupName: string,
): Validation<GroupBundle> {
  const group: GroupSummary = {
    id: imported.groupId,
    name: groupName,
    currency: imported.currency,
    minorUnitDigits: imported.minorUnitDigits,
    members: imported.members,
  };
  const recordedAt =
    imported.entries[0]?.recordedAt ?? "2000-01-01T00:00:00.000Z";
  const records: GroupBundleRecord[] = [
    {
      id: `${imported.groupId}-group-created`,
      groupId: imported.groupId,
      type: "group-created",
      schemaVersion: 1,
      recordedAt,
      name: groupName,
      currency: imported.currency,
      minorUnitDigits: imported.minorUnitDigits,
    },
    ...imported.members.map(
      (member, index): GroupBundleRecord => ({
        id: `${imported.groupId}-member-${index + 1}`,
        groupId: imported.groupId,
        type: "member-added",
        schemaVersion: 1,
        recordedAt,
        member,
      }),
    ),
    ...imported.entries.map((entry): GroupBundleRecord => {
      if (entry.kind === "settlement") {
        return {
          id: entry.id,
          groupId: imported.groupId,
          type: "settlement-posted",
          schemaVersion: 1,
          recordedAt: entry.recordedAt,
          debtorId: entry.debtorId,
          creditorId: entry.creditorId,
          amount: entry.amount,
          currency: imported.currency,
          minorUnitDigits: imported.minorUnitDigits,
          postings: [
            {
              memberId: entry.creditorId,
              side: "debit",
              amount: entry.amount,
            },
            {
              memberId: entry.debtorId,
              side: "credit",
              amount: entry.amount,
            },
          ],
        };
      }
      return {
        id: entry.id,
        groupId: imported.groupId,
        type: "expense-posted",
        schemaVersion: 1,
        recordedAt: entry.recordedAt,
        date: entry.date,
        description: entry.description,
        total: entry.total,
        currency: imported.currency,
        minorUnitDigits: imported.minorUnitDigits,
        payers: entry.payers,
        allocations: entry.allocations,
        allocationMethod: "custom",
        postings: [
          ...entry.allocations.map(({ memberId, amount }) => ({
            memberId,
            side: "debit" as const,
            amount,
          })),
          ...entry.payers.map(({ memberId, amount }) => ({
            memberId,
            side: "credit" as const,
            amount,
          })),
        ],
      };
    }),
  ];
  return createGroupBundle(group, records, recordedAt);
}

function expenseShares(
  amounts: readonly number[],
  memberIds: readonly string[],
  total: number,
): { payers: ExpensePayerContribution[]; allocations: ExpenseAllocation[] } {
  const payerIndexes = amounts.flatMap((amount, index) =>
    amount > 0 ? [index] : [],
  );
  const positiveTotal = amounts.reduce(
    (sum, amount) => sum + Math.max(amount, 0),
    0,
  );
  const shares = distribute(
    total - positiveTotal,
    payerIndexes.map((index) => amounts[index]),
  );
  const shareByIndex = new Map(
    payerIndexes.map((index, position) => [index, shares[position]]),
  );

  const payers = payerIndexes.map((index) => ({
    memberId: memberIds[index],
    amount: amounts[index] + (shareByIndex.get(index) ?? 0),
  }));
  const allocations = amounts.flatMap((amount, index) => {
    const share = shareByIndex.get(index) ?? 0;
    const allocated = amount < 0 ? -amount : share;
    return allocated > 0
      ? [{ memberId: memberIds[index], amount: allocated }]
      : [];
  });
  return { payers, allocations };
}

function distribute(total: number, weights: readonly number[]): number[] {
  if (weights.length === 0) return [];
  if (total === 0) return weights.map(() => 0);
  const weightTotal = weights.reduce((sum, weight) => sum + BigInt(weight), 0n);
  if (weightTotal === 0n) {
    const base = Math.floor(total / weights.length);
    const remainder = total % weights.length;
    return weights.map((_, index) => base + (index < remainder ? 1 : 0));
  }
  const shares = weights.map(() => 0);
  const remainders: Array<{ index: number; remainder: bigint }> = [];
  let assigned = 0;
  for (const [index, weight] of weights.entries()) {
    const quota = BigInt(total) * BigInt(weight);
    shares[index] = Number(quota / weightTotal);
    assigned += shares[index];
    remainders.push({ index, remainder: quota % weightTotal });
  }
  remainders.sort((left, right) =>
    left.remainder === right.remainder
      ? left.index - right.index
      : left.remainder > right.remainder
        ? -1
        : 1,
  );
  for (let index = 0; index < total - assigned; index += 1) {
    shares[remainders[index % remainders.length].index] += 1;
  }
  return shares;
}

function canonicalRow(row: ParsedRow, memberCount: number): string {
  return [
    row.date,
    row.description,
    row.category,
    row.cost,
    row.currency,
    ...row.amounts.slice(0, memberCount),
  ].join("\u0000");
}

function parseMinorAmount(text: string, digits: number): number | null {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text.trim());
  if (!match) return null;
  const fraction = match[3];
  if (fraction !== undefined && (digits === 0 || fraction.length > digits)) {
    return null;
  }
  const units =
    BigInt(match[2]) * 10n ** BigInt(digits) +
    BigInt((fraction ?? "").padEnd(digits, "0") || "0");
  const value = match[1] ? -units : units;
  if (
    value > BigInt(Number.MAX_SAFE_INTEGER) ||
    value < BigInt(Number.MIN_SAFE_INTEGER)
  ) {
    return null;
  }
  return Number(value);
}

function currencyDigits(currency: string): number | undefined {
  const digits = new Intl.NumberFormat("en", {
    style: "currency",
    currency,
  }).resolvedOptions().maximumFractionDigits;
  return digits !== undefined && digits >= 0 && digits <= 20
    ? digits
    : undefined;
}

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(`${value}T00:00:00.000Z`);
  return (
    Number.isFinite(timestamp) &&
    new Date(timestamp).toISOString().slice(0, 10) === value
  );
}

function parseCsv(source: string): CsvRecord[] {
  const records: CsvRecord[] = [];
  let fields: string[] = [];
  let field = "";
  let inQuotes = false;
  let line = 1;
  let recordLine = 1;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (inQuotes) {
      if (character === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        if (character === "\n") line += 1;
        field += character;
      }
    } else if (character === '"') {
      inQuotes = true;
    } else if (character === ",") {
      fields.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && source[index + 1] === "\n") index += 1;
      fields.push(field);
      records.push({ fields, line: recordLine });
      fields = [];
      field = "";
      line += 1;
      recordLine = line;
    } else {
      field += character;
    }
  }
  if (inQuotes) {
    throw new Error("The CSV contains an unterminated quoted field.");
  }
  if (field !== "" || fields.length > 0) {
    fields.push(field);
    records.push({ fields, line: recordLine });
  }
  return records;
}

async function shortHash(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return [...new Uint8Array(digest)]
    .slice(0, 8)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function invalid(message: string): Validation<never> {
  return { success: false, errors: [message] };
}
