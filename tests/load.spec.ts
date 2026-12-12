import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import {
  createEqualExpenseRecord,
  createExpenseCorrection,
  createMultiPayerExpenseRecord,
  createSettlementRecord,
  type LedgerRecord,
} from "../src/domain/expenses";
import {
  createGroupRecords,
  createMemberRecords,
  createMemberStatusRecord,
  type GroupRecord,
  type GroupSummary,
  projectGroups,
  type RecordFactories,
  type Validation,
} from "../src/domain/groups";
import {
  createGroupBundle,
  serializeGroupBundle,
} from "../src/share/group-bundle";

test.use({ viewport: { width: 390, height: 844 } });

// Seeds real records through the app's import command and repository, then
// measures the phone UI budgets on 20 groups of 110 ledger records each.
test("stays responsive with 20 groups of 110 ledger records on a phone", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await page.goto("./");

  const seedStart = Date.now();
  for (let index = 0; index < 20; index += 1) {
    await importBundle(page, new GroupSeed(index).toBundleSource());
  }
  logTime("seed 20 groups", Date.now() - seedStart);

  const homeStart = Date.now();
  await page.goto("./");
  await expect(
    page.getByRole("button", { name: /^Load group \d+ / }),
  ).toHaveCount(20);
  const homeMs = Date.now() - homeStart;
  logTime("home with 20 groups", homeMs);
  expect(homeMs, `Home rendered in ${homeMs} ms`).toBeLessThan(3000);

  const homeAccessibility = await new AxeBuilder({ page }).analyze();
  expect(homeAccessibility.violations).toEqual([]);

  const openStart = Date.now();
  await page.getByRole("button", { name: /^Load group 1 / }).click();
  await expect(
    page.getByRole("region", { name: "People" }).getByRole("listitem"),
  ).toHaveCount(6);
  await expect(
    page
      .getByRole("region", { name: "Ledger history" })
      .locator(".expense-history > li"),
  ).toHaveCount(110);
  const openMs = Date.now() - openStart;
  logTime("open group with 110 records", openMs);
  expect(openMs, `Group opened in ${openMs} ms`).toBeLessThan(3000);

  const groupAccessibility = await new AxeBuilder({ page }).analyze();
  expect(groupAccessibility.violations).toEqual([]);

  await page.getByRole("button", { name: "Back to groups" }).click();
  const switchStart = Date.now();
  await page.getByRole("button", { name: /^Load group 2 / }).click();
  await expect(
    page
      .getByRole("region", { name: "Ledger history" })
      .locator(".expense-history > li"),
  ).toHaveCount(110);
  const switchMs = Date.now() - switchStart;
  logTime("switch to another group", switchMs);

  const people = page.getByRole("region", { name: "People" });
  await expect(people).toContainText("Load group 2 Alex");
  await expect(people).not.toContainText("Load group 1 Alex");

  await page.getByLabel("Description").fill("Load test extra expense");
  await page.getByLabel("Amount (USD)", { exact: true }).fill("12.34");
  await page.getByLabel("Paid by").selectOption({ label: "Load group 2 Alex" });
  const postStart = Date.now();
  await page.getByRole("button", { name: "Post expense" }).click();
  await expect(
    page
      .getByRole("region", { name: "Ledger history" })
      .locator(".expense-history > li"),
  ).toHaveCount(111);
  const postMs = Date.now() - postStart;
  logTime("post one more expense", postMs);
  expect(postMs, `Expense posted in ${postMs} ms`).toBeLessThan(2000);
});

function logTime(label: string, milliseconds: number): void {
  console.log(`[load] ${label}: ${milliseconds} ms`);
  test.info().annotations.push({
    type: "timing",
    description: `${label}: ${milliseconds} ms`,
  });
}

async function importBundle(page: Page, source: string): Promise<void> {
  await page.getByRole("button", { name: "Menu" }).click();
  await page
    .getByRole("navigation", { name: "App menu" })
    .getByRole("button", { name: "Import a group" })
    .click();
  await page.getByLabel("Group bundle file").setInputFiles({
    name: "load-group.json",
    mimeType: "application/json",
    buffer: Buffer.from(source),
  });
  await expect(
    page.getByRole("heading", { name: "Import preview" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Confirm import" }).click();
  await page.getByRole("button", { name: "Back to groups" }).click();
}

type Operation =
  | "equal"
  | "multi"
  | "correction"
  | "settlement"
  | "replacement";

// 72 equal expenses, 10 multi-payer expenses, 8 settlements, 12 reversals,
// and 4 reversals with a replacement: 110 records (the corrected originals are
// part of the expense count).
const plan: Operation[] = [
  ...Array<Operation>(40).fill("equal"),
  ...Array<Operation>(10).fill("multi"),
  ...Array<Operation>(12).fill("correction"),
  ...Array<Operation>(8).fill("settlement"),
  ...Array<Operation>(4).fill("replacement"),
  ...Array<Operation>(32).fill("equal"),
];

class GroupSeed {
  readonly groupName: string;
  readonly groupId: string;
  private readonly factories: RecordFactories;
  private readonly groupRecords: GroupRecord[];
  private readonly ledgerRecords: LedgerRecord[] = [];
  private readonly balances = new Map<string, number>();
  private readonly correctableExpenseIds: string[] = [];
  private readonly originalMemberIds: string[];
  private group: GroupSummary;
  private amountCounter = 0;

  constructor(private readonly index: number) {
    this.groupName = `Load group ${index + 1}`;
    this.factories = createFactories(`load-g${index + 1}`);
    const created = createGroupRecords(
      {
        name: this.groupName,
        currency: "USD",
        minorUnitDigits: 2,
        memberNames: ["Alex", "Blair", "Casey", "Drew"].map(
          (name) => `${this.groupName} ${name}`,
        ),
      },
      this.factories,
    );
    this.groupId = created.groupId;
    this.groupRecords = created.records;
    this.group = this.project();
    this.originalMemberIds = this.group.members.map(({ id }) => id);
    this.seedLedger();
  }

  toBundleSource(): string {
    const bundle = unwrap(
      createGroupBundle(
        this.group,
        [...this.groupRecords, ...this.ledgerRecords],
        new Date(Date.UTC(2025, 11, 31)).toISOString(),
      ),
    );
    return serializeGroupBundle(bundle);
  }

  private seedLedger(): void {
    const churn: Array<{ at: number; run: () => void }> = [
      { at: 20, run: () => this.addMember("Emery") },
      {
        at: 40,
        run: () => this.changeStatus(this.originalMemberIds[3], "archived"),
      },
      {
        at: 55,
        run: () => this.changeStatus(this.originalMemberIds[3], "active"),
      },
      { at: 70, run: () => this.addMember("Finley") },
      {
        at: 90,
        run: () => this.changeStatus(this.originalMemberIds[2], "archived"),
      },
    ];
    let nextChurn = 0;
    for (const operation of plan) {
      while (
        nextChurn < churn.length &&
        this.ledgerRecords.length >= churn[nextChurn].at
      ) {
        churn[nextChurn].run();
        nextChurn += 1;
      }
      this.applyOperation(operation);
    }
    if (this.ledgerRecords.length !== 110) {
      throw new Error(
        `Expected 110 ledger records, got ${this.ledgerRecords.length}.`,
      );
    }
  }

  private applyOperation(operation: Operation): void {
    switch (operation) {
      case "equal":
        this.postEqualExpense();
        return;
      case "multi":
        this.postMultiPayerExpense();
        return;
      case "settlement":
        this.postSettlement();
        return;
      case "correction":
        this.correctExpense(false);
        return;
      case "replacement":
        this.correctExpense(true);
        return;
    }
  }

  private postEqualExpense(): void {
    const active = this.activeMembers();
    const record = unwrap(
      createEqualExpenseRecord(
        {
          description: `${this.groupName} expense ${this.amountCounter + 1}`,
          amount: this.nextAmount(),
          date: this.nextDate(),
          payerId: active[this.ledgerRecords.length % active.length].id,
        },
        this.group,
        this.factories,
      ),
    );
    this.append(record);
    this.correctableExpenseIds.push(record.id);
  }

  private postMultiPayerExpense(): void {
    const active = this.activeMembers();
    const total = this.nextAmountCents();
    const firstShare = Math.max(1, Math.floor(total / 3));
    const record = unwrap(
      createMultiPayerExpenseRecord(
        {
          description: `${this.groupName} shared expense ${this.amountCounter}`,
          amount: formatCents(total),
          date: this.nextDate(),
          payers: [
            { memberId: active[0].id, amount: firstShare },
            { memberId: active[1].id, amount: total - firstShare },
          ],
          splitMethod: "equal",
        },
        this.group,
        this.factories,
      ),
    );
    this.append(record);
    this.correctableExpenseIds.push(record.id);
  }

  private postSettlement(): void {
    const entries = [...this.balances.entries()];
    const debtor = entries
      .filter(([, balance]) => balance < 0)
      .sort((left, right) => left[1] - right[1])[0];
    const creditor = entries
      .filter(([, balance]) => balance > 0)
      .sort((left, right) => right[1] - left[1])[0];
    if (!debtor || !creditor) {
      this.postEqualExpense();
      return;
    }
    const outstanding = Math.min(-debtor[1], creditor[1]);
    const record = unwrap(
      createSettlementRecord(
        {
          debtorId: debtor[0],
          creditorId: creditor[0],
          amount: formatCents(Math.max(1, Math.floor(outstanding / 3))),
        },
        this.group,
        this.ledgerRecords,
        this.factories,
      ),
    );
    this.append(record);
  }

  private correctExpense(withReplacement: boolean): void {
    const expenseId = this.correctableExpenseIds.pop();
    if (!expenseId) {
      this.postEqualExpense();
      this.correctExpense(withReplacement);
      return;
    }
    const active = this.activeMembers();
    const result = unwrap(
      createExpenseCorrection(
        {
          expenseId,
          ...(withReplacement
            ? {
                replacement: {
                  description: `${this.groupName} corrected expense`,
                  amount: this.nextAmount(),
                  date: this.nextDate(),
                  payerId: active[0].id,
                  beneficiaryIds: active.map(({ id }) => id),
                },
              }
            : {}),
        },
        this.group,
        this.ledgerRecords,
        this.factories,
      ),
    );
    this.append(result.correction);
    if (result.replacement) this.append(result.replacement);
  }

  private addMember(name: string): void {
    this.groupRecords.push(
      ...createMemberRecords(
        this.groupId,
        [`${this.groupName} ${name}`],
        this.factories,
      ),
    );
    this.group = this.project();
  }

  private changeStatus(memberId: string, status: "active" | "archived"): void {
    const record = unwrap(
      createMemberStatusRecord(
        this.group,
        this.groupRecords,
        memberId,
        status,
        this.factories,
      ),
    );
    this.groupRecords.push(record);
    this.group = this.project();
  }

  private append(record: LedgerRecord): void {
    this.ledgerRecords.push(record);
    for (const posting of record.postings) {
      const delta =
        posting.side === "credit" ? posting.amount : -posting.amount;
      this.balances.set(
        posting.memberId,
        (this.balances.get(posting.memberId) ?? 0) + delta,
      );
    }
  }

  private project(): GroupSummary {
    const group = projectGroups(this.groupRecords).find(
      ({ id }) => id === this.groupId,
    );
    if (!group) throw new Error("Seeded group is missing.");
    for (const member of group.members) {
      if (!this.balances.has(member.id)) this.balances.set(member.id, 0);
    }
    return group;
  }

  private activeMembers() {
    return this.group.members.filter(({ archived }) => !archived);
  }

  private nextAmountCents(): number {
    const cents = 1000 + ((this.index * 131 + this.amountCounter * 47) % 9000);
    this.amountCounter += 1;
    return cents;
  }

  private nextAmount(): string {
    return formatCents(this.nextAmountCents());
  }

  private nextDate(): string {
    const day = this.ledgerRecords.length % 28;
    return new Date(Date.UTC(2025, 0, 1 + day)).toISOString().slice(0, 10);
  }
}

function createFactories(prefix: string): RecordFactories {
  let next = 0;
  const start = Date.UTC(2025, 0, 1);
  return {
    createId: () => `${prefix}-record-${next++}`,
    now: () => new Date(start + next * 60_000).toISOString(),
  };
}

function formatCents(cents: number): string {
  return (cents / 100).toFixed(2);
}

function unwrap<T>(result: Validation<T>): T {
  if (!result.success) throw new Error(result.errors.join(" "));
  return result.value;
}
