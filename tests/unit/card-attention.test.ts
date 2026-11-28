// "Pontos de atenção" (Conferir fatura): pending for too long, and plans that do not add up. Pure, with `today` given.
// The Bradesco Elo pattern (installments that arrive pending, dated on the purchase) must never raise a warning.
// Every value is synthetic.
import { describe, expect, it } from "vitest";
import type { BankBill, CardInfo, FinTx } from "@/lib/finance/core";
import { PENDING_STALE_DAYS, cardAttention } from "@/lib/finance/card-attention";

const bill = (billRef: string, closingDate: string, dueDate: string, totalCents: number): BankBill => ({ billRef, closingDate, dueDate, totalCents, minimumCents: null });
const card: CardInfo = {
  accountId: "k",
  limitCents: 500000,
  closingDay: 20,
  dueDay: 1,
  closingDaySource: "bank",
  bills: [bill("B-SET", "2026-09-20", "2026-10-01", 5000), bill("B-OUT", "2026-10-20", "2026-11-01", 15000), bill("B-NOV", "2026-11-17", "2026-12-01", 30000)],
};
let n = 0;
const tx = (date: string, cents: number, over: Partial<FinTx> = {}): FinTx => ({ id: `t${++n}`, accountId: "k", categoryId: null, date, description: "LOJA", merchant: "loja", amountCents: -cents, installmentNumber: null, installmentTotal: null, bankStatus: "posted", ...over });
const part = (date: string, number: number, total: number, over: Partial<FinTx> = {}) => tx(date, 10000, { description: "LOJA PARCELADA", merchant: "loja parcelada", installmentNumber: number, installmentTotal: total, ...over });
const kinds = (txs: FinTx[], today: string, c: CardInfo = card) => cardAttention(c, txs, today).map((p) => p.kind);

describe("(b) pending for too long", () => {
  const pending = (date: string) => [tx(date, 4200, { bankStatus: "pending", description: "COMPRA LONGE" })];
  const day = (ymd: string, plus: number) => new Date(Date.parse(`${ymd}T12:00:00Z`) + plus * 86_400_000).toISOString().slice(0, 10);

  it("positive: 12 days, in plain words with the entry to open", () => {
    const txs = pending("2026-11-10");
    const [p] = cardAttention(card, txs, "2026-11-22");
    expect(p).toMatchObject({ kind: "pending-stale", txId: txs[0]!.id });
    expect(p!.text).toContain("Ainda não confirmado pelo banco há 12 dias");
    expect(p!.text).toContain("COMPRA LONGE");
  });

  it("boundary: N days is still fine, N + 1 warns", () => {
    expect(PENDING_STALE_DAYS).toBe(10);
    const date = "2026-11-10";
    expect(kinds(pending(date), day(date, PENDING_STALE_DAYS - 1))).toEqual([]);
    expect(kinds(pending(date), day(date, PENDING_STALE_DAYS))).toEqual([]);
    expect(kinds(pending(date), day(date, PENDING_STALE_DAYS + 1))).toEqual(["pending-stale"]);
  });

  it("negative: a posted entry, a dated-in-the-future one and one the person cancelled never warn", () => {
    expect(kinds([tx("2026-10-01", 4200)], "2026-11-22")).toEqual([]);
    expect(kinds(pending("2026-12-05"), "2026-11-22")).toEqual([]);
    expect(kinds([tx("2026-10-01", 4200, { bankStatus: "pending", cancelledByYou: true })], "2026-11-22")).toEqual([]);
  });

  it("Elo pattern: installments 2/4 and 3/4 arrive pending, dated on the purchase and with no bill tag, and raise nothing", () => {
    // Purchase on 10 Oct: installment 2 is charged on 10 Nov, 3 on 10 Dec, 4 on 10 Jan. The bank closed the October
    // bill without them (cards.ts moves them to the charge date for the screens).
    const elo = [
      tx("2026-09-10", 5000, { billRef: "B-SET" }),
      part("2026-10-10", 1, 4, { billRef: "B-OUT" }),
      part("2026-10-10", 2, 4, { bankStatus: "pending" }),
      part("2026-10-10", 3, 4, { bankStatus: "pending" }),
      part("2026-10-10", 4, 4, { bankStatus: "pending" }),
      tx("2026-11-05", 20000, { billRef: "B-NOV" }),
    ];
    // Two days after installment 2 should settle: nothing to warn about, though the dates are 33 days old.
    expect(cardAttention(card, elo, "2026-11-12")).toEqual([]);
    // Same data without bills from the bank (nothing moves them): the rule alone, counted from the charge date.
    expect(cardAttention({ ...card, bills: [] }, elo, "2026-11-12")).toEqual([]);
    // Installments 3 and 4 are not due yet, so they never warn. Installment 2 may sit pending until its bill closes:
    // 18 days past its charge date is still fine; it warns only after a whole cycle more (10 + 30 days), counted from
    // the charge date and not from the purchase.
    expect(cardAttention(card, elo, "2026-11-28")).toEqual([]);
    expect(cardAttention(card, elo, "2026-12-20")).toEqual([]);
    expect(cardAttention(card, elo, "2026-12-21")).toMatchObject([{ kind: "pending-stale", text: expect.stringContaining("há 41 dias") }]);
  });
});

describe("(c) plans that do not add up", () => {
  it("positive: a repeated number, a number past the total, more rows than installments", () => {
    expect(kinds([part("2026-10-10", 1, 4), part("2026-10-11", 1, 4), part("2026-11-10", 2, 4)], "2026-11-28")).toEqual(["plan-repeated"]);
    expect(kinds([part("2026-10-10", 4, 4), part("2026-11-10", 5, 4)], "2026-11-28")).toEqual(["plan-overflow"]);
    const text = cardAttention(card, [part("2026-10-10", 1, 2), part("2026-10-10", 1, 2), part("2026-11-10", 2, 2), part("2026-12-10", 2, 2)], "2026-11-28").map((p) => p.text).join(" ");
    expect(text).toContain("LOJA PARCELADA");
  });

  it("negative: a plan that is complete, partial or just starting is fine", () => {
    expect(kinds([part("2026-10-10", 1, 3), part("2026-11-10", 2, 3), part("2026-12-10", 3, 3, { bankStatus: "pending" })], "2026-11-28")).toEqual([]);
    expect(kinds([part("2026-11-10", 2, 12)], "2026-11-28")).toEqual([]);
  });

  it("boundary: exactly N rows with numbers 1..N is fine; one more row is not", () => {
    const full = [part("2026-09-10", 1, 3), part("2026-10-10", 2, 3), part("2026-11-10", 3, 3)];
    expect(kinds(full, "2026-11-28")).toEqual([]);
    expect(kinds([...full, part("2026-11-11", 3, 3)], "2026-11-28")).toEqual(["plan-repeated"]);
    expect(kinds([part("2026-10-10", 3, 3), part("2026-11-10", 4, 3)], "2026-11-28")).toEqual(["plan-overflow"]);
  });

  it("known limit: two identical purchases at one store in the same month look like one plan with a repeated number", () => {
    // Same store, amount, number of installments and month: the data cannot tell them apart, so the screen only asks to check.
    const twins = [part("2026-10-10", 1, 3), part("2026-10-12", 1, 3)];
    expect(cardAttention(card, twins, "2026-11-28")).toMatchObject([{ kind: "plan-repeated", text: expect.stringContaining("aparece mais de uma vez") }]);
  });

  it("a plan the person cancelled and a 'prevista' (never sent by the bank) are not looked at", () => {
    const cancelled = [part("2026-10-10", 1, 4), part("2026-10-10", 1, 4, { cancelledByYou: true })];
    expect(kinds(cancelled, "2026-11-28")).toEqual([]);
    expect(kinds([part("2026-10-10", 1, 4), part("2026-10-10", 1, 4, { projected: true })], "2026-11-28")).toEqual([]);
  });
});
