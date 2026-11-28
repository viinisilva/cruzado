// A plan cancelled from "compra estornada" must look cancelled everywhere: marked in the list, out of the totals of the
// list and of every other screen, and back in once the proposal is undone. Pluggy is a fake; every value is synthetic.
import { beforeEach, describe, expect, it } from "vitest";
import * as s from "@/db/schema";
import { createUser } from "@/lib/auth/users";
import { applyChange, listChanges, revertChange } from "@/lib/card-reconciliation";
import { connectItem, syncConnection } from "@/lib/connectors/open-finance";
import { PluggyClient } from "@/lib/connectors/pluggy";
import { loadAccounts, loadCategories, loadTransactions, searchTransactions } from "@/lib/data/repo";
import { accountBalances, cashFlow, detectRecurring, spendingByCategory } from "@/lib/finance/core";
import { fakePluggy, type FakeState } from "../support/pluggy-fake";
import { testDb } from "../support/db";

process.env.APP_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");

const ITEM = "11111111-1111-4111-8111-111111111111";
const CARD = "33333333-3333-4333-8333-333333333333";
const NOW = new Date("2026-11-26T15:00:00Z");
const TODAY = "2026-11-26";
const RANGE = { from: "2026-08-01", to: TODAY };
const at = (ymd: string) => `${ymd}T12:00:00.000Z`;
type Row = Record<string, unknown>;
const plain = (id: string, ymd: string, amount: number, billId: string): Row => ({ id, date: at(ymd), description: `COMPRA ${id}`, amount, type: "DEBIT", status: "POSTED", creditCardMetadata: { billId } });
const part = (id: string, number: number, ymd: string, amount: number, status: "POSTED" | "PENDING", billId?: string): Row => ({ id, date: at(ymd), description: "LOJA ONLINE", amount, type: "DEBIT", status, creditCardMetadata: { installmentNumber: number, totalInstallments: 5, ...(billId ? { billId } : {}) } });
const refund = (id: string, ymd: string, amount: number, billId: string): Row => ({ id, date: at(ymd), description: "Estorno de compra", amount: -amount, type: "CREDIT", status: "POSTED", operationType: "ESTORNO", creditCardMetadata: { billId } });
const bill = (id: string, closing: string, due: string, total: number): Row => ({ id, dueDate: at(due), billClosingDate: at(closing), totalAmount: total, totalAmountCurrencyCode: "BRL", payments: [] });

let db: Awaited<ReturnType<typeof testDb>>;
let userId: string;
let state: FakeState;
let client: PluggyClient;

beforeEach(async () => {
  db = await testDb();
  userId = await createUser(db, { name: "Dono", email: "dono@exemplo.test", password: "senha-de-teste-123" });
  state = {
    item: ITEM,
    connector: "Banco Teste",
    accounts: [{ id: CARD, type: "CREDIT", subtype: "CREDIT_CARD", number: "2", name: "Cartão", balance: 100, currencyCode: "BRL", creditData: { creditLimit: 5000, availableCreditLimit: 4900, balanceCloseDate: null, balanceDueDate: "2026-12-10" } }],
    txs: {
      [CARD]: [
        plain("x1", "2026-08-20", 10, "SET"), plain("x2", "2026-09-20", 10, "OUT"), plain("x3", "2026-10-20", 10, "NOV"),
        part("p1", 1, "2026-08-06", 41, "POSTED", "SET"), refund("est", "2026-08-07", 41, "SET"),
        part("p2", 2, "2026-09-07", 41.01, "PENDING"), part("p3", 3, "2026-10-07", 41.01, "PENDING"), part("p4", 4, "2026-11-07", 41.01, "PENDING"),
      ],
    },
    bills: { [CARD]: [bill("AGO", "2026-08-03", "2026-08-10", 0), bill("SET", "2026-09-03", "2026-09-10", 10), bill("OUT", "2026-10-03", "2026-10-10", 10), bill("NOV", "2026-11-03", "2026-11-10", 10)] },
    calls: [],
  };
  client = new PluggyClient({ clientId: "id", clientSecret: "secret" }, fakePluggy(state));
  await connectItem(db, client, userId, ITEM, NOW);
});

const proposal = async () => (await listChanges(db, userId, ["proposed"])).find((c) => (c.after as { kind?: string }).kind === "cancel-plan")!;
const list = async () => searchTransactions(db, userId, { de: "2026-08-01", ate: TODAY }, await loadCategories(db, userId), { includeFuture: true, today: TODAY });
const lines = async () => (await list()).rows.filter((t) => t.description === "LOJA ONLINE");
const THREE = 4101 * 3;

describe("the list of Transações", () => {
  it("before cancelling: nothing is marked and the pending rows are in the totals", async () => {
    const before = await list();
    expect(before.cancelledCount).toBe(0);
    expect((await lines()).filter((t) => t.cancelledByYou)).toEqual([]);
    expect(before.expenseCents).toBeGreaterThanOrEqual(THREE);
  });

  it("after cancelling: the three rows stay listed, marked, and leave 'Saídas' and 'Resultado'", async () => {
    const before = await list();
    expect(await applyChange(db, userId, (await proposal()).id)).toBe(true);
    const after = await list();
    const marked = (await lines()).filter((t) => t.cancelledByYou);
    expect(marked).toHaveLength(3);
    expect(marked.every((t) => t.bankStatus === "pending")).toBe(true);
    expect(after.total).toBe(before.total);
    expect(after.cancelledCount).toBe(3);
    expect(after.expenseCents).toBe(before.expenseCents - THREE);
    expect(after.incomeCents).toBe(before.incomeCents);
    expect(after.sumCents).toBe(before.sumCents + THREE);
  });

  it("undoing the proposal makes the rows count again", async () => {
    const before = await list();
    const one = await proposal();
    await applyChange(db, userId, one.id);
    expect(await revertChange(db, userId, one.id)).toBe(true);
    const back = await list();
    expect(back.cancelledCount).toBe(0);
    expect(back.expenseCents).toBe(before.expenseCents);
    expect((await lines()).filter((t) => t.cancelledByYou)).toEqual([]);
  });
});

describe("another screen's sum follows the same rule", () => {
  const spent = async () => spendingByCategory(await loadTransactions(db, userId, { includeFuture: true, today: TODAY }), await loadCategories(db, userId), RANGE).totalCents;

  it("spending (Categorias, Início, Perguntar, avisos) drops the cancelled rows and gets them back on undo", async () => {
    const before = await spent();
    const one = await proposal();
    await applyChange(db, userId, one.id);
    expect(await spent()).toBe(before - THREE);
    await revertChange(db, userId, one.id);
    expect(await spent()).toBe(before);
  });

  it("cash flow, balances and recurring plans follow too", async () => {
    const txsOf = () => loadTransactions(db, userId, { includeFuture: true, today: TODAY });
    const accounts = await loadAccounts(db, userId);
    const categories = await loadCategories(db, userId);
    const flow = async () => cashFlow(await txsOf(), categories, RANGE).expenseCents;
    const balance = async () => accountBalances(accounts, await txsOf(), TODAY).find((a) => a.type === "credit_card")!.balanceCents;
    const planIds = async () => detectRecurring(await txsOf(), categories, TODAY).flatMap((i) => i.transactionIds);
    const [flowBefore, balanceBefore] = [await flow(), await balance()];
    const ids = (await txsOf()).filter((t) => t.description === "LOJA ONLINE" && t.bankStatus === "pending").map((t) => t.id);
    expect(ids).toHaveLength(3);
    const one = await proposal();
    await applyChange(db, userId, one.id);
    expect(await flow()).toBe(flowBefore - THREE);
    expect(await balance()).toBe(balanceBefore + THREE);
    expect((await planIds()).filter((id) => ids.includes(id))).toEqual([]);
    await revertChange(db, userId, one.id);
    expect(await flow()).toBe(flowBefore);
    expect(await balance()).toBe(balanceBefore);
  });

  it("a row the bank later confirms counts again, cancelled or not", async () => {
    const before = await list();
    await applyChange(db, userId, (await proposal()).id);
    const [p3] = (await lines()).filter((t) => t.installmentNumber === 3);
    const { eq } = await import("drizzle-orm");
    await db.update(s.transactions).set({ bankStatus: "posted" }).where(eq(s.transactions.id, p3!.id));
    const after = await list();
    expect(after.cancelledCount).toBe(2);
    expect(after.expenseCents).toBe(before.expenseCents - 4101 * 2);
  });
});

describe("resync keeps it cancelled", () => {
  it("a later sync does not bring the rows back into the totals", async () => {
    const before = await list();
    await applyChange(db, userId, (await proposal()).id);
    await syncConnection(db, client, (await db.select().from(s.financialConnections))[0]!, new Date("2026-11-27T15:00:00Z"));
    const after = await list();
    expect(after.cancelledCount).toBe(3);
    expect(after.expenseCents).toBe(before.expenseCents - THREE);
  });
});
