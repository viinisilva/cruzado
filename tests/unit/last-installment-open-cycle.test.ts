// Real shape (dates only, values invented): today 26/11, due day 4, December's cycle 30/10 to 28/11 is OPEN and estimated
// (no bank bill for it, the bank really closes on 29/11), two pending rows inside it: a subscription (16/11) and 3/3 (25/11).
import { describe, expect, it } from "vitest";
import type { BankBill, CardInfo, FinCategory, FinTx } from "@/lib/finance/core";
import { statementForMonth, withChargeDates } from "@/lib/finance/cards";

const cats: FinCategory[] = [{ id: "c-exp", name: "Compras", slug: "compras", kind: "expense" }];
const bill = (billRef: string, closingDate: string, dueDate: string): BankBill => ({ billRef, closingDate, dueDate, totalCents: 10000, minimumCents: null });
const card: CardInfo = {
  accountId: "k", limitCents: 500000, closingDay: 28, dueDay: 4, closingDaySource: "bank",
  calibration: { version: 1, learnedAt: "2026-11-01", status: "calibrated", rule: "same", ruleConfidence: "high", evidence: { same: 3, next: 0, bills: 4 }, gap: null, divergences: [] },
  bills: [bill("B-JUL", "2026-07-29", "2026-08-04"), bill("B-AGO", "2026-08-29", "2026-09-04"), bill("B-SET", "2026-09-29", "2026-10-04"), bill("B-OUT", "2026-10-29", "2026-11-04")],
};
const TODAY = "2026-11-26";
const tx = (id: string, date: string, cents: number, over: Partial<FinTx> = {}): FinTx => ({ id, accountId: "k", categoryId: "c-exp", date, description: "LOJA", merchant: "loja", amountCents: -cents, installmentNumber: null, installmentTotal: null, bankStatus: "posted", billRef: null, ...over });
const parcel = (id: string, num: number | null, date: string, over: Partial<FinTx> = {}) => tx(id, date, 10000, { description: "LOJA PARCELADA", merchant: "loja parcelada", installmentNumber: num, installmentTotal: num ? 3 : null, ...over });
const rows = (third: FinTx): FinTx[] => [parcel("p1", 1, "2026-09-25", { billRef: "B-SET" }), parcel("p2", 2, "2026-10-25", { billRef: "B-OUT" }), third, tx("assinatura", "2026-11-16", 3990, { description: "ASSINATURA", merchant: "assinatura", bankStatus: "pending" })];
const where = (s: NonNullable<ReturnType<typeof statementForMonth>>) => JSON.stringify({ status: s.status, from: s.cycle.from, to: s.cycle.to, count: s.count, cents: s.chargesCents });

describe("open, estimated cycle: the pending last installment belongs to December only", () => {
  for (const [label, third] of [["with numbers", parcel("p3", 3, "2026-11-25", { bankStatus: "pending" })], ["as an ordinary row", parcel("p3", null, "2026-11-25", { bankStatus: "pending" })]] as const) {
    it(`3/3 ${label}: in December, not in January`, () => {
      const dec = statementForMonth(card, rows(third), cats, TODAY, "2026-12")!;
      const jan = statementForMonth(card, rows(third), cats, TODAY, "2027-01")!;
      expect(dec.count, where(dec)).toBe(2);
      expect(jan.count, where(jan)).toBe(0);
    });
  }
});

describe("the cards page prepares the rows once (withChargeDates) and statementForMonth prepares them again", () => {
  it("still leaves the 3/3 in December only", () => {
    const prepared = withChargeDates([card], rows(parcel("p3", 3, "2026-11-25", { bankStatus: "pending" })), TODAY);
    expect(statementForMonth(card, prepared, cats, TODAY, "2027-01")!.count).toBe(0);
  });
});
