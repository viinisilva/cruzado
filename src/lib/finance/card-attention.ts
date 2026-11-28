// "Pontos de atenção" of a card (Conferir fatura): things worth a second look, found in the data we already have. They
// only point; nothing here changes data, applies a fix or sends a notification. Pure: `today` is a parameter.
import { addMonths, diffDays } from "../dates";
import { cardView } from "./cards";
import { installmentPurchases, type CardInfo, type FinTx } from "./core";

/** A pending entry is only "late" after this many days: twice LATE_POST_DAYS (5), the longest delay the tests treat as normal. */
export const PENDING_STALE_DAYS = 10;

/**
 * Installments n ≥ 2 can stay pending until the bill that holds them closes (cards.ts: a real pending charge "never
 * outlives two closings"), so they get one more cycle before anyone is told. Not confirmed with a real Elo yet.
 */
export const INSTALLMENT_EXTRA_DAYS = 30;

export type AttentionKind = "pending-stale" | "plan-repeated" | "plan-overflow" | "plan-too-many";

export type AttentionPoint = {
  kind: AttentionKind;
  /** The entry to open (the oldest pending one, or the first row of the plan). */
  txId: string;
  txIds: string[];
  /** Plain sentence for the screen. */
  text: string;
};

const quoted = (t: FinTx) => `“${t.description}”`;

/**
 * The day the bank is expected to settle an entry. Banks like Bradesco Elo send the installments n ≥ 2 as pending with
 * the date of the PURCHASE: the charge is n − 1 months later, so counting from the purchase would flag every one. An
 * installment already moved to its charge date (`purchaseDate` set, cards.ts chargeDated) carries that date already.
 */
function expectedDate(t: FinTx): string {
  const n = t.installmentNumber ?? 0;
  return n >= 2 && !t.purchaseDate ? addMonths(t.date, n - 1) : t.date;
}

/**
 * (b) Pending for more than PENDING_STALE_DAYS past the day it should have settled. Left out: rows dated in the future
 * (a scheduled installment), cancelled by the person, and "previstas" (made here, never sent by the bank).
 * (c) A plan whose numbers repeat, go past the total, or has more rows than installments.
 */
export function cardAttention(card: CardInfo, given: FinTx[], today: string): AttentionPoint[] {
  const mine = cardView(card, given, today).filter((t) => t.accountId === card.accountId && !t.projected && !t.cancelledByYou);
  const points: AttentionPoint[] = [];

  for (const t of mine) {
    if (t.bankStatus !== "pending" || t.amountCents >= 0 || t.date > today) continue;
    const days = diffDays(expectedDate(t), today);
    if (days <= PENDING_STALE_DAYS + ((t.installmentNumber ?? 0) >= 2 ? INSTALLMENT_EXTRA_DAYS : 0)) continue;
    points.push({ kind: "pending-stale", txId: t.id, txIds: [t.id], text: `Ainda não confirmado pelo banco há ${days} dias: ${quoted(t)}.` });
  }

  for (const rows of installmentPurchases(mine)) {
    const first = [...rows].sort((a, b) => a.installmentNumber! - b.installmentNumber! || a.date.localeCompare(b.date))[0]!;
    const total = first.installmentTotal!;
    const numbers = rows.map((t) => t.installmentNumber!);
    const ids = rows.map((t) => t.id);
    const over = Math.max(...numbers);
    const repeated = numbers.find((n, i) => numbers.indexOf(n) !== i);
    if (over > total) points.push({ kind: "plan-overflow", txId: first.id, txIds: ids, text: `A compra ${quoted(first)} tem a parcela ${over}, mas o plano é de ${total} parcelas.` });
    else if (repeated !== undefined) points.push({ kind: "plan-repeated", txId: first.id, txIds: ids, text: `A parcela ${repeated} de ${total} da compra ${quoted(first)} aparece mais de uma vez.` });
    else if (rows.length > total) points.push({ kind: "plan-too-many", txId: first.id, txIds: ids, text: `A compra ${quoted(first)} tem ${rows.length} lançamentos, mais que as ${total} parcelas.` });
  }
  return points.sort((a, b) => a.kind.localeCompare(b.kind) || a.text.localeCompare(b.text));
}
