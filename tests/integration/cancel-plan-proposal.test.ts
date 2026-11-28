// A refund of one installment reaches the card but the rest of the plan stays "pending" at the bank: the sync proposes
// cancelling the pending installments, in the review that already exists. Nothing is applied alone, nothing is deleted,
// and accepting is reversible. Pluggy is a fake and every value is synthetic.
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import * as s from "@/db/schema";
import { createUser } from "@/lib/auth/users";
import { applyAllProposals, applyChange, dismissChange, listChanges, restoreProjections, revertChange } from "@/lib/card-reconciliation";
import { connectItem, syncConnection } from "@/lib/connectors/open-finance";
import { PluggyClient } from "@/lib/connectors/pluggy";
import { loadCards, loadTransactions } from "@/lib/data/repo";
import { cardView, installmentPlans } from "@/lib/finance/cards";
import { fakePluggy, type FakeState } from "../support/pluggy-fake";
import { testDb } from "../support/db";

process.env.APP_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");

const ITEM = "11111111-1111-4111-8111-111111111111";
const CARD = "33333333-3333-4333-8333-333333333333";
const NOW = new Date("2026-11-26T15:00:00Z");
const TODAY = "2026-11-26";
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

const rows = (): Row[] => [
  plain("x1", "2026-08-20", 10, "SET"), plain("x2", "2026-09-20", 10, "OUT"), plain("x3", "2026-10-20", 10, "NOV"),
  part("p1", 1, "2026-08-06", 41, "POSTED", "SET"), refund("est", "2026-08-07", 41, "SET"),
  part("p2", 2, "2026-09-07", 41.01, "PENDING"), part("p3", 3, "2026-10-07", 41.01, "PENDING"), part("p4", 4, "2026-11-07", 41.01, "PENDING"),
];

beforeEach(async () => {
  db = await testDb();
  userId = await createUser(db, { name: "Dono", email: "dono@exemplo.test", password: "senha-de-teste-123" });
  state = {
    item: ITEM,
    connector: "Banco Teste",
    accounts: [{ id: CARD, type: "CREDIT", subtype: "CREDIT_CARD", number: "2", name: "Cartão", balance: 100, currencyCode: "BRL", creditData: { creditLimit: 5000, availableCreditLimit: 4900, balanceCloseDate: null, balanceDueDate: "2026-12-10" } }],
    txs: { [CARD]: rows() },
    bills: { [CARD]: [bill("AGO", "2026-08-03", "2026-08-10", 0), bill("SET", "2026-09-03", "2026-09-10", 10), bill("OUT", "2026-10-03", "2026-10-10", 10), bill("NOV", "2026-11-03", "2026-11-10", 10)] },
    calls: [],
  };
  client = new PluggyClient({ clientId: "id", clientSecret: "secret" }, fakePluggy(state));
});

const proposals = async () => (await listChanges(db, userId, ["proposed"])).filter((c) => (c.after as { kind?: string }).kind === "cancel-plan");
const stored = () => loadTransactions(db, userId, { includeFuture: true, today: TODAY });
const keys = async () => (await loadCards(db, userId))[0]?.dismissedProjections ?? [];
const resync = async () => syncConnection(db, client, (await db.select().from(s.financialConnections))[0]!, new Date("2026-11-27T15:00:00Z"));

describe("cancel-plan proposal", () => {
  it("the sync proposes it, once, in the existing review, and applies nothing", async () => {
    await connectItem(db, client, userId, ITEM, NOW);
    const [one] = await proposals();
    expect(one).toMatchObject({ status: "proposed", description: "Estorno de compra", reason: expect.stringContaining("estornada") });
    await resync();
    expect(await proposals()).toHaveLength(1);
    expect(await keys()).toEqual([]);
  });

  it("'Aplicar todas' never accepts it; only the person does, one by one", async () => {
    await connectItem(db, client, userId, ITEM, NOW);
    await applyAllProposals(db, userId);
    expect(await proposals()).toHaveLength(1);
    expect(await keys()).toEqual([]);
  });

  it("accepting cancels only the pending installments, reversibly: no row is deleted or changed, the bills and the plan list lose them", async () => {
    await connectItem(db, client, userId, ITEM, NOW);
    const before = await stored();
    const [one] = await proposals();
    expect(await applyChange(db, userId, one!.id)).toBe(true);
    // Nothing stored changed; the only difference is the mark derived on read.
    const withoutMark = (list: Awaited<ReturnType<typeof stored>>) => list.map(({ cancelledByYou: _mark, ...rest }) => rest);
    expect(withoutMark(await stored())).toEqual(withoutMark(before));
    const after = await stored();
    const marked = after.filter((t) => t.cancelledByYou).map((t) => t.id).sort();
    expect(marked).toEqual(after.filter((t) => t.description === "LOJA ONLINE" && t.bankStatus === "pending").map((t) => t.id).sort());
    expect(marked).toHaveLength(3);
    expect(after.filter((t) => (t.bankStatus !== "pending" || t.amountCents > 0) && t.cancelledByYou)).toEqual([]);
    expect(after.filter((t) => t.description === "LOJA ONLINE" && t.bankStatus !== "pending")).toHaveLength(1);
    expect(after.find((t) => t.description === "Estorno de compra")?.cancelledByYou).toBeUndefined();
    const [card] = await loadCards(db, userId);
    expect(card!.dismissedProjections).toHaveLength(3);
    const view = cardView(card!, await stored(), TODAY);
    expect(view.filter((t) => t.description === "LOJA ONLINE")).toMatchObject([{ amountCents: -4100, installmentNumber: null }]);
    expect(installmentPlans(view, TODAY)).toEqual([]);

    expect(await revertChange(db, userId, one!.id)).toBe(true);
    expect((await keys()).filter((k) => k.startsWith("pending:"))).toEqual([]);
    const [again] = await loadCards(db, userId);
    expect(installmentPlans(cardView(again!, await stored(), TODAY), TODAY)).not.toEqual([]);
  });

  it("discarding it is final: the next sync does not ask again", async () => {
    await connectItem(db, client, userId, ITEM, NOW);
    const [one] = await proposals();
    expect(await dismissChange(db, userId, one!.id)).toBe(true);
    await resync();
    expect(await proposals()).toEqual([]);
    expect(await keys()).toEqual([]);
  });

  it("restoring the excluded 'previstas' does not undo a cancelled plan", async () => {
    await connectItem(db, client, userId, ITEM, NOW);
    await applyChange(db, userId, (await proposals())[0]!.id);
    await restoreProjections(db, userId, (await loadCards(db, userId))[0]!.accountId);
    expect(await keys()).toHaveLength(3);
  });

  it("a proposal the data no longer supports is retired, not applied", async () => {
    await connectItem(db, client, userId, ITEM, NOW);
    const [one] = await proposals();
    // The bank confirms the 3rd installment after the credit.
    await db.update(s.transactions).set({ bankStatus: "posted" }).where(and(eq(s.transactions.description, "LOJA ONLINE"), eq(s.transactions.installmentNumber, 3)));
    await resync();
    expect(await applyChange(db, userId, one!.id)).toBe(false);
    expect(await keys()).toEqual([]);
  });

  it.each([
    ["no credit", (r: Row[]) => r.filter((x) => x.id !== "est")],
    ["a credit of another amount", (r: Row[]) => r.map((x) => (x.id === "est" ? refund("est", "2026-08-07", 40, "SET") : x))],
    ["the last installment confirmed after the credit", (r: Row[]) => r.map((x) => (x.id === "p4" ? part("p4", 4, "2026-11-07", 41.01, "POSTED", "NOV") : x))],
  ])("%s: nothing is proposed", async (_name, change) => {
    state.txs[CARD] = change(rows());
    await connectItem(db, client, userId, ITEM, NOW);
    expect(await proposals()).toEqual([]);
  });
});
