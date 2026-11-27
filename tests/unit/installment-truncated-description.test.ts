// One purchase, two spellings: the posted installments carry the full description, the pending 3/3 a truncated one
// (a prefix of it). They are one plan, so 3/3 counts once and nothing is "prevista" in the next bill. Values invented.
import { describe, expect, it } from "vitest";
import type { BankBill, CardInfo, FinCategory, FinTx } from "@/lib/finance/core";
import { installmentPurchases } from "@/lib/finance/core";
import { installmentPlans, projectInstallments, statementForMonth } from "@/lib/finance/cards";

const cats: FinCategory[] = [{ id: "c-exp", name: "Compras", slug: "compras", kind: "expense" }];
const bill = (billRef: string, closingDate: string, dueDate: string): BankBill => ({ billRef, closingDate, dueDate, totalCents: 10000, minimumCents: null });
const card: CardInfo = {
  accountId: "k", limitCents: 500000, closingDay: 28, dueDay: 4, closingDaySource: "bank",
  calibration: { version: 1, learnedAt: "2026-11-01", status: "calibrated", rule: "same", ruleConfidence: "high", evidence: { same: 3, next: 0, bills: 4 }, gap: null, divergences: [] },
  bills: [bill("B-JUL", "2026-07-29", "2026-08-04"), bill("B-AGO", "2026-08-29", "2026-09-04"), bill("B-SET", "2026-09-29", "2026-10-04"), bill("B-OUT", "2026-10-29", "2026-11-04")],
};
const TODAY = "2026-11-26";
const FULL = { description: "LOJA*MERCADOLIVRE", merchant: "loja*mercadolivre" };
const CUT = { description: "LOJA*MERCADO", merchant: "loja*mercado" };
const tx = (id: string, date: string, cents: number, over: Partial<FinTx> = {}): FinTx => ({ id, accountId: "k", categoryId: "c-exp", date, description: "X", merchant: "x", amountCents: -cents, installmentNumber: null, installmentTotal: null, bankStatus: "posted", billRef: null, ...over });
const part = (id: string, number: number, date: string, cents: number, name: typeof FULL, over: Partial<FinTx> = {}) => tx(id, date, cents, { ...name, installmentNumber: number, installmentTotal: 3, ...over });
// 1/3 and 2/3 posted with the full description; 2/3 dated the 29th, so a plan that forgot the 3/3 would charge it on 29/11.
const posted = (cents = 10000) => [part("p1", 1, "2026-09-29", cents, FULL, { billRef: "B-SET" }), part("p2", 2, "2026-10-29", cents, FULL, { billRef: "B-OUT" })];
const pending = (cents = 10000, name = CUT) => part("p3", 3, "2026-11-25", cents, name, { bankStatus: "pending" });

describe("a truncated description is the same purchase", () => {
  it("one purchase with three rows, one plan that is already complete, nothing 'prevista' in January", () => {
    const txs = [...posted(), pending()];
    expect(installmentPurchases(txs).map((r) => r.length)).toEqual([3]);
    expect(installmentPlans(txs, TODAY)).toEqual([]);
    expect(projectInstallments(card, txs, TODAY).filter((t) => t.projected)).toEqual([]);
    expect(statementForMonth(card, txs, cats, TODAY, "2027-01")!.count).toBe(0);
    expect(statementForMonth(card, txs, cats, TODAY, "2026-12")!.count).toBe(1);
  });

  it("the spelling of the prefix does not matter: case, spaces and '*'", () => {
    const txs = [...posted(), pending(10000, { description: "Loja Mercado", merchant: "Loja Mercado" })];
    expect(installmentPurchases(txs).map((r) => r.length)).toEqual([3]);
  });

  it("a rounding difference of a cent or two on the last installment does not split the plan", () => {
    expect(installmentPurchases([...posted(10000), pending(10001)]).map((r) => r.length)).toEqual([3]);
  });
});

describe("accents are folded, not dropped", () => {
  it("São João and Sao Joao are one store; São João and Sojo are not", () => {
    const full = { description: "PADARIA SÃO JOÃO", merchant: "padaria são joão" };
    const rows = [part("a1", 1, "2026-09-29", 10000, full), part("a2", 2, "2026-10-29", 10000, full)];
    expect(installmentPurchases([...rows, part("a3", 3, "2026-11-25", 10000, { description: "Padaria Sao Joao", merchant: "Padaria Sao Joao" })]).map((r) => r.length)).toEqual([3]);
    expect(installmentPurchases([...rows, part("a3", 3, "2026-11-25", 10000, { description: "PADARIA SOJO", merchant: "padaria sojo" })]).map((r) => r.length).sort()).toEqual([1, 2]);
  });
});

describe("different purchases stay apart", () => {
  it("a prefix of 7 letters is too little to prove it is the same store", () => {
    const txs = [...posted(), pending(10000, { description: "LOJAMER", merchant: "lojamer" })];
    expect(installmentPurchases(txs).map((r) => r.length).sort()).toEqual([1, 2]);
  });

  it("same store and installments, but a clearly different amount", () => {
    expect(installmentPurchases([...posted(10000), pending(15000)]).map((r) => r.length).sort()).toEqual([1, 2]);
  });

  it("same store and amount, but a different number of installments", () => {
    const other = part("q", 3, "2026-11-25", 10000, CUT, { bankStatus: "pending", installmentTotal: 6 });
    expect(installmentPurchases([...posted(), other]).map((r) => r.length).sort()).toEqual([1, 2]);
  });

  it("the same number twice is two purchases (two 2/3 at one store are not one plan)", () => {
    const second = part("p2b", 2, "2026-10-29", 10000, CUT);
    expect(installmentPurchases([...posted(), second]).map((r) => r.length).sort()).toEqual([1, 2]);
  });

  it("another card is never joined", () => {
    const elsewhere = { ...pending(), accountId: "outro" };
    expect(installmentPurchases([...posted(), elsewhere]).map((r) => r.length).sort()).toEqual([1, 2]);
  });
});
