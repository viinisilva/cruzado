// A credit of the same amount as an installment, right after it, with the rest of the plan still "pending": the whole
// purchase was probably refunded. Pure detection plus what an accepted cancellation does to the card's view.
// Synthetic values only; the 1 cent between the refunded installment and the others is the rounding of the split.
import { describe, expect, it } from "vitest";
import type { BankBill, CardInfo, FinCategory, FinTx } from "@/lib/finance/core";
import { findRefundedPlans, PENDING_CANCEL_PREFIX } from "@/lib/finance/refunded-plans";
import { cardView, installmentPlans, statementForMonth } from "@/lib/finance/cards";

const cats: FinCategory[] = [{ id: "c-exp", name: "Compras", slug: "compras", kind: "expense" }];
const bill = (billRef: string, closingDate: string, dueDate: string): BankBill => ({ billRef, closingDate, dueDate, totalCents: 1, minimumCents: null });
const card: CardInfo = {
  accountId: "k", limitCents: 500000, closingDay: 3, dueDay: 10, closingDaySource: "bank",
  calibration: { version: 1, learnedAt: "2026-11-01", status: "calibrated", rule: "same", ruleConfidence: "high", evidence: { same: 3, next: 0, bills: 4 }, gap: null, divergences: [] },
  bills: [bill("AGO", "2026-08-03", "2026-08-10"), bill("SET", "2026-09-03", "2026-09-10"), bill("OUT", "2026-10-03", "2026-10-10"), bill("NOV", "2026-11-03", "2026-11-10")],
};
const TODAY = "2026-11-26";
const tx = (id: string, date: string, cents: number, over: Partial<FinTx> = {}): FinTx => ({ id, accountId: "k", categoryId: "c-exp", date, description: "X", merchant: "x", amountCents: -cents, installmentNumber: null, installmentTotal: null, bankStatus: "posted", billRef: null, ...over });
const SHOP = { description: "LOJA ONLINE", merchant: "loja online", installmentTotal: 5 };
const part = (id: string, number: number, date: string, cents: number, over: Partial<FinTx> = {}) => tx(id, date, cents, { ...SHOP, installmentNumber: number, ...over });
const credit = (id: string, date: string, cents: number, over: Partial<FinTx> = {}): FinTx => ({ ...tx(id, date, 0), amountCents: cents, description: "Estorno de compra", merchant: "estorno de compra", ...over });
// Other charges, tagged by the bank, so every closed bill proves the bank marks them.
const others = () => [tx("x1", "2026-08-20", 1000, { billRef: "SET" }), tx("x2", "2026-09-20", 1000, { billRef: "OUT" }), tx("x3", "2026-10-20", 1000, { billRef: "NOV" })];
// 1/5 posted on 06/08; its refund on 07/08; 2/5, 3/5 and 4/5 still pending months later.
const refunded = (): FinTx[] => [
  ...others(),
  part("p1", 1, "2026-08-06", 4100, { billRef: "SET" }),
  credit("est", "2026-08-07", 4100, { billRef: "SET" }),
  part("p2", 2, "2026-09-07", 4101, { bankStatus: "pending" }),
  part("p3", 3, "2026-10-07", 4101, { bankStatus: "pending" }),
  part("p4", 4, "2026-11-07", 4101, { bankStatus: "pending" }),
];
const found = (txs: FinTx[]) => findRefundedPlans(txs, "k");

describe("findRefundedPlans", () => {
  it("matches the credit to the refunded installment by ITS value, and lists the pending ones (which differ by a cent)", () => {
    expect(found(refunded())).toEqual([{ creditId: "est", installmentId: "p1", installmentNumber: 1, total: 5, pendingIds: ["p2", "p3", "p4"] }]);
  });

  it("the credit may arrive up to 3 days after the installment, never before or later", () => {
    const at = (date: string) => refunded().map((t) => (t.id === "est" ? { ...t, date } : t));
    expect(found(at("2026-08-06"))).toHaveLength(1);
    expect(found(at("2026-08-09"))).toHaveLength(1);
    expect(found(at("2026-08-10"))).toEqual([]);
    expect(found(at("2026-08-05"))).toEqual([]);
  });

  it("proposes nothing without the credit, with a different amount, or when the credit is a bill payment", () => {
    expect(found(refunded().filter((t) => t.id !== "est"))).toEqual([]);
    expect(found(refunded().map((t) => (t.id === "est" ? { ...t, amountCents: 4000 } : t)))).toEqual([]);
    expect(found(refunded().map((t) => (t.id === "est" ? { ...t, classification: { kind: "payment", reason: "x", signals: [], matchedTxId: null } as unknown as FinTx["classification"] } : t)))).toEqual([]);
  });

  it("proposes nothing when the bank confirmed an installment after the credit", () => {
    const confirmed = refunded().map((t) => (t.id === "p3" ? { ...t, bankStatus: "posted" as const, billRef: "NOV" } : t));
    expect(found(confirmed)).toEqual([]);
  });

  it("proposes nothing when no other installment is pending, or another card owns the credit", () => {
    expect(found(refunded().filter((t) => !["p2", "p3", "p4"].includes(t.id)))).toEqual([]);
    expect(found(refunded().map((t) => (t.id === "est" ? { ...t, accountId: "outro" } : t)))).toEqual([]);
  });

  it("leaves out the pending installments already cancelled", () => {
    const keys = [`${PENDING_CANCEL_PREFIX}p2`, `${PENDING_CANCEL_PREFIX}p3`, `${PENDING_CANCEL_PREFIX}p4`];
    expect(findRefundedPlans(refunded(), "k", keys)).toEqual([]);
  });
});

describe("a cancelled plan in the card's view", () => {
  const cancelled: CardInfo = { ...card, dismissedProjections: ["p2", "p3", "p4"].map((id) => `${PENDING_CANCEL_PREFIX}${id}`) };
  const sum = (c: CardInfo, month: string) => statementForMonth(c, refunded(), cats, TODAY, month)!;

  it("without the cancellation the pending installments inflate the bills and the plan projects the next one", () => {
    expect(installmentPlans(cardView(card, refunded(), TODAY), TODAY)).not.toEqual([]);
  });

  it("an installment the bank confirms later counts again, even with its key still on the card", () => {
    const confirmed = refunded().map((t) => (t.id === "p3" ? { ...t, bankStatus: "posted" as const, billRef: "NOV" } : t));
    const view = cardView(cancelled, confirmed, TODAY);
    expect(view.some((t) => t.id === "p3")).toBe(true);
    expect(view.some((t) => t.id === "p2" || t.id === "p4")).toBe(false);
  });

  it("with it: they leave the bills, the plan list and the projection, and nothing is deleted or touched", () => {
    const stored = refunded();
    const view = cardView(cancelled, stored, TODAY);
    expect(view.some((t) => ["p2", "p3", "p4"].includes(t.id))).toBe(false);
    expect(installmentPlans(view, TODAY)).toEqual([]);
    expect(view.some((t) => t.projected)).toBe(false);
    // The confirmed installment and the credit stay exactly where the bank put them.
    expect(view.find((t) => t.id === "p1")).toMatchObject({ amountCents: -4100, billRef: "SET" });
    expect(view.find((t) => t.id === "est")).toMatchObject({ amountCents: 4100, billRef: "SET" });
    expect(stored.filter((t) => t.id.startsWith("p"))).toHaveLength(4);
    for (const month of ["2026-11", "2026-12", "2027-01"]) expect(sum(cancelled, month).computedCents).toBeLessThan(sum(card, month).computedCents + 1);
    expect(sum(cancelled, "2027-01").count).toBe(0);
    expect(sum(card, "2026-12").computedCents - sum(cancelled, "2026-12").computedCents).toBe(4101);
  });
});
