// A pending installment the person cancelled (proposal "compra estornada") must count nowhere: one rule, marked once on
// the row (`cancelledByYou`), read by every sum. Synthetic values only.
import { describe, expect, it } from "vitest";
import { accountBalances, applyFilters, cashFlow, detectRecurring, spendingByCategory, type FinCategory, type FinTx } from "@/lib/finance/core";
import { cancelledKeys, isCancelledByYou, markCancelled } from "@/lib/finance/refunded-plans";

const categories: FinCategory[] = [{ id: "mercado", name: "Mercado", slug: "mercado", kind: "expense" }];
const tx = (id: string, date: string, amountCents: number, over: Partial<FinTx> = {}): FinTx => ({ id, accountId: "cartao", categoryId: "mercado", date, description: "LOJA ONLINE", merchant: "loja online", amountCents, installmentNumber: null, installmentTotal: null, ...over });
const RANGE = { from: "2026-09-01", to: "2026-11-30" };
const KEYS = ["pending:p2", "pending:p3", "a-prevista-excluida#2"];

const rows = (): FinTx[] => [
  tx("p1", "2026-08-06", -4100, { installmentNumber: 1, installmentTotal: 5, bankStatus: "posted" }),
  tx("p2", "2026-09-07", -4101, { installmentNumber: 2, installmentTotal: 5, bankStatus: "pending" }),
  tx("p3", "2026-10-07", -4101, { installmentNumber: 3, installmentTotal: 5, bankStatus: "pending" }),
  tx("p4", "2026-11-07", -4101, { installmentNumber: 4, installmentTotal: 5, bankStatus: "pending" }),
  tx("outra", "2026-10-15", -1000, { installmentNumber: null, bankStatus: "posted" }),
];

describe("the rule", () => {
  it("reads only the cancel keys, not the excluded 'previstas'", () => {
    expect([...cancelledKeys(KEYS)].sort()).toEqual(["p2", "p3"]);
    expect(cancelledKeys(undefined).size).toBe(0);
  });

  it("marks only rows still pending at the bank: a confirmed one counts again", () => {
    const marked = markCancelled(rows(), KEYS);
    expect(marked.filter((t) => t.cancelledByYou).map((t) => t.id)).toEqual(["p2", "p3"]);
    const confirmed = rows().map((t) => (t.id === "p3" ? { ...t, bankStatus: "posted" as const } : t));
    expect(markCancelled(confirmed, KEYS).filter((t) => t.cancelledByYou).map((t) => t.id)).toEqual(["p2"]);
    expect(isCancelledByYou(rows()[1]!, cancelledKeys(KEYS))).toBe(true);
    expect(isCancelledByYou(rows()[0]!, cancelledKeys(KEYS))).toBe(false);
  });

  it("changes nothing when nothing is cancelled, and never mutates its input", () => {
    const base = rows();
    expect(markCancelled(base, [])).toBe(base);
    markCancelled(base, KEYS);
    expect(base.some((t) => t.cancelledByYou)).toBe(false);
  });
});

describe("every sum leaves a cancelled row out", () => {
  const cancelled = markCancelled(rows(), KEYS);

  it("spending by category (Categorias, Início, Perguntar, avisos)", () => {
    expect(spendingByCategory(rows(), categories, RANGE).totalCents).toBe(4101 * 3 + 1000);
    expect(spendingByCategory(cancelled, categories, RANGE).totalCents).toBe(4101 + 1000);
  });

  it("cash flow (Início, Resultado do período)", () => {
    expect(cashFlow(cancelled, categories, RANGE).expenseCents).toBe(4101 + 1000);
    expect(cashFlow(cancelled, categories, RANGE).expenseTransactionIds.sort()).toEqual(["outra", "p4"]);
  });

  it("the shared filter, so any list or total built on it follows", () => {
    expect(applyFilters(cancelled, null).map((t) => t.id)).toEqual(["p1", "p4", "outra"]);
  });

  it("balances (Contas, Início)", () => {
    const account = { id: "cartao", name: "Cartão", institution: "Banco", type: "credit_card" as const, openingBalanceCents: 0 };
    expect(accountBalances([account], rows())[0]!.balanceCents).toBe(-(4100 + 4101 * 3 + 1000));
    expect(accountBalances([account], cancelled)[0]!.balanceCents).toBe(-(4100 + 4101 + 1000));
  });

  it("recurring: a plan keeps only the installments that are not cancelled", () => {
    const today = "2026-11-10";
    const before = detectRecurring(rows(), categories, today).filter((i) => i.kind === "installment");
    expect(before).toHaveLength(1);
    const after = detectRecurring(cancelled, categories, today).filter((i) => i.kind === "installment");
    expect(after.flatMap((i) => i.transactionIds)).not.toContain("p2");
    expect(after.flatMap((i) => i.transactionIds)).not.toContain("p3");
  });
});
