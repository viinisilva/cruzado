// Diagnosis, not a fix: a last installment (3/3) must never make the next bill show a "prevista". Synthetic values only.
// Card closing on the 28th by forecast (bank said the 29th), rule "same", the bank's last bill is October's.
import { describe, expect, it } from "vitest";
import type { BankBill, CardInfo, FinCategory, FinTx } from "@/lib/finance/core";
import { projectInstallments, statementForMonth } from "@/lib/finance/cards";

const cats: FinCategory[] = [{ id: "c-exp", name: "Compras", slug: "compras", kind: "expense" }];
const bill = (billRef: string, closingDate: string, dueDate: string): BankBill => ({ billRef, closingDate, dueDate, totalCents: 10000, minimumCents: null });
const card: CardInfo = {
  accountId: "k",
  limitCents: 500000,
  closingDay: 28,
  dueDay: 8,
  closingDaySource: "bank",
  calibration: { version: 1, learnedAt: "2026-11-01", status: "calibrated", rule: "same", ruleConfidence: "high", evidence: { same: 3, next: 0, bills: 4 }, gap: null, divergences: [] },
  bills: [bill("B-AGO", "2026-07-29", "2026-08-08"), bill("B-SET", "2026-08-29", "2026-09-08"), bill("B-OUT", "2026-09-23", "2026-10-08"), bill("B-NOV", "2026-10-29", "2026-11-08")],
};
let n = 0;
const tx = (date: string, cents: number, over: Partial<FinTx> = {}): FinTx => ({ id: `t${++n}`, accountId: "k", categoryId: "c-exp", date, description: "LOJA", merchant: "loja", amountCents: -cents, installmentNumber: null, installmentTotal: null, bankStatus: "posted", billRef: null, ...over });
const part = (number: number | null, date: string, over: Partial<FinTx> = {}) =>
  tx(date, 10000, { description: "LOJA PARCELADA", merchant: "loja parcelada", installmentNumber: number, installmentTotal: number ? 3 : null, ...over });
const subscription = () => tx("2026-11-16", 3990, { description: "ASSINATURA", merchant: "assinatura", bankStatus: "pending" });
// 1/3 and 2/3 already posted in the bank's bills.
const history = () => [part(1, "2026-09-25", { billRef: "B-OUT" }), part(2, "2026-10-25", { billRef: "B-NOV" })];

const forDate = (today: string, txs: FinTx[], month: string) => statementForMonth(card, txs, cats, today, month)!;
const previstas = (today: string, txs: FinTx[]) => projectInstallments(card, txs, today).filter((t) => t.projected);

describe("a last installment never shows up again in the next bill", () => {
  for (const today of ["2026-11-24", "2026-11-26", "2026-11-28", "2026-11-29"]) {
    describe(`today ${today}`, () => {
      it("3/3 pending (with numbers): the next bill has nothing", () => {
        const txs = [...history(), part(3, "2026-11-25", { bankStatus: "pending" }), subscription()];
        const next = forDate(today, txs, "2027-01");
        expect(next.count, JSON.stringify({ count: next.count, cents: next.chargesCents, from: next.cycle.from, to: next.cycle.to })).toBe(0);
        expect(previstas(today, txs)).toEqual([]);
      });

      it("3/3 already posted: the next bill has nothing", () => {
        const txs = [...history(), part(3, "2026-11-25", { billRef: "B-DEZ" }), subscription()];
        expect(forDate(today, txs, "2027-01").count).toBe(0);
      });

      it("3/3 pending without installment data (the bank sent no metadata): the next bill has nothing", () => {
        const txs = [...history(), part(null, "2026-11-25", { bankStatus: "pending" }), subscription()];
        expect(forDate(today, txs, "2027-01").count).toBe(0);
      });

      it("a monthly subscription (no installment data, same day each month) never becomes an installment", () => {
        const txs = [tx("2026-09-16", 3990, { description: "ASSINATURA", merchant: "assinatura", billRef: "B-OUT" }), tx("2026-10-16", 3990, { description: "ASSINATURA", merchant: "assinatura", billRef: "B-NOV" }), subscription()];
        expect(forDate(today, txs, "2027-01").count).toBe(0);
        expect(previstas(today, txs)).toEqual([]);
      });
    });
  }
});

