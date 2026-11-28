// A purchase in installments that was refunded: the credit of one installment reaches the card, but the bank keeps
// sending the rest of the plan as "pending" and never charges it. Detection only; nothing here changes data.
import { diffDays } from "../dates";
import { installmentPurchases, type FinTx } from "./core";

/** The credit comes the same day or up to this many days after the installment it refunds. */
export const REFUND_WINDOW_DAYS = 3;
/** Stored in the card's `dismissedProjections`, one key per cancelled pending row: `pending:<transaction id>`. */
export const PENDING_CANCEL_PREFIX = "pending:";

/** The ids of the pending rows the person cancelled, from a card's `dismissedProjections` (the excluded "previstas" are not in it). */
export function cancelledKeys(dismissed: readonly string[] | undefined): Set<string> {
  return new Set((dismissed ?? []).filter((k) => k.startsWith(PENDING_CANCEL_PREFIX)).map((k) => k.slice(PENDING_CANCEL_PREFIX.length)));
}

/**
 * THE rule for "cancelled by you": the key is stored and the bank still lists the row as pending. If the bank confirms
 * it later it is a real charge and counts again. Every screen and sum reads this one test (or the mark it sets).
 */
export const isCancelledByYou = (t: Pick<FinTx, "id" | "bankStatus">, keys: ReadonlySet<string>): boolean => t.bankStatus === "pending" && keys.has(t.id);

/** Marks (`cancelledByYou`) the rows the rule covers, without changing the others or the input. */
export function markCancelled(txs: FinTx[], dismissed: readonly string[] | undefined): FinTx[] {
  const keys = cancelledKeys(dismissed);
  if (!keys.size) return txs;
  return txs.map((t) => (isCancelledByYou(t, keys) ? { ...t, cancelledByYou: true as const } : t));
}

export type RefundedPlan = {
  /** The refund (the credit on the card). */
  creditId: string;
  /** The installment whose amount the credit equals. */
  installmentId: string;
  installmentNumber: number;
  total: number;
  /** The plan's installments the bank still lists as pending: what would be cancelled. */
  pendingIds: string[];
};

/**
 * A credit on the card with the amount of one installment (that installment's own amount: the others may differ by a
 * cent of rounding), up to REFUND_WINDOW_DAYS after it, in a plan that still has pending installments and none
 * confirmed by the bank after the credit. Credits classified as bill payments are never refunds. Pending rows whose key
 * is in `cancelled` are already cancelled and left out; a plan with nothing left to cancel is not reported.
 */
export function findRefundedPlans(txs: FinTx[], accountId: string, cancelled: string[] = []): RefundedPlan[] {
  const mine = txs.filter((t) => t.accountId === accountId);
  const done = new Set(cancelled);
  const credits = mine.filter((t) => t.amountCents > 0 && t.classification?.kind !== "payment");
  const used = new Set<string>();
  const out: RefundedPlan[] = [];
  for (const rows of installmentPurchases(mine)) {
    const ordered = [...rows].sort((a, b) => a.installmentNumber! - b.installmentNumber!);
    for (const r of ordered) {
      const credit = credits.find((c) => !used.has(c.id) && c.amountCents === -r.amountCents && diffDays(r.date, c.date) >= 0 && diffDays(r.date, c.date) <= REFUND_WINDOW_DAYS);
      if (!credit) continue;
      // The bank confirming an installment after the credit says the purchase is still being charged.
      if (ordered.some((t) => t.bankStatus !== "pending" && t.date > credit.date)) continue;
      const pending = ordered.filter((t) => t.bankStatus === "pending" && !done.has(`${PENDING_CANCEL_PREFIX}${t.id}`));
      if (!pending.some((t) => t.id !== r.id)) continue;
      used.add(credit.id);
      out.push({ creditId: credit.id, installmentId: r.id, installmentNumber: r.installmentNumber!, total: r.installmentTotal!, pendingIds: pending.map((t) => t.id) });
      break;
    }
  }
  return out;
}
