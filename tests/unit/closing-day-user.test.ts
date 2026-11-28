// The closing and due day the person typed: bills the bank already closed keep the bank's dates, the open cycle and the
// ones after it use the typed day instead of the forecast by median. Synthetic values.
import { describe, expect, it } from "vitest";
import type { BankBill, CardInfo, FinCategory } from "@/lib/finance/core";
import { closingText, statementForMonth } from "@/lib/finance/cards";

const cats: FinCategory[] = [{ id: "c", name: "Compras", slug: "compras", kind: "expense" }];
const bill = (billRef: string, closingDate: string, dueDate: string): BankBill => ({ billRef, closingDate, dueDate, totalCents: 1, minimumCents: null });
// The bank closes on the 28th and the bill is due on the 4th: a gap of 7 days (6 once), so the median forecast says the 27th.
const bills = [bill("A", "2026-07-28", "2026-08-04"), bill("B", "2026-08-28", "2026-09-04"), bill("C", "2026-09-28", "2026-10-04"), bill("D", "2026-10-28", "2026-11-04")];
const card = (over: Partial<CardInfo> = {}): CardInfo => ({
  accountId: "k", limitCents: 500000, closingDay: 28, dueDay: 4, closingDaySource: "bank",
  calibration: { version: 1, learnedAt: "2026-11-01", status: "calibrated", rule: "same", ruleConfidence: "high", evidence: { same: 3, next: 0, bills: 4 }, gap: null, divergences: [] },
  bills, ...over,
});
const TODAY = "2026-11-20";
const dec = (c: CardInfo) => statementForMonth(c, [], cats, TODAY, "2026-12")!;
const jan = (c: CardInfo) => statementForMonth(c, [], cats, TODAY, "2027-01")!;

describe("typed closing day with bank bills", () => {
  it("without a typed day nothing changes: the forecast by median", () => {
    expect(dec(card()).cycle.to).toBe("2026-11-27");
    expect(dec(card({ closingDaySource: "estimated" })).cycle.to).toBe("2026-11-27");
  });

  it("the open cycle closes on the typed day (29), not on the forecast (27), and so do the next ones", () => {
    const typed = card({ closingDay: 29, closingDaySource: "user" });
    expect(dec(typed)).toMatchObject({ cycle: { to: "2026-11-29" }, closing: "2026-11-29", closingSource: "user", closingRange: null });
    expect(jan(typed).cycle).toEqual({ from: "2026-11-30", to: "2026-12-29" });
  });

  it("the typed due day is the due day of the open and the next bills", () => {
    const typed = card({ closingDay: 29, dueDay: 4, closingDaySource: "user" });
    expect(dec(typed).dueDate).toBe("2026-12-04");
    expect(jan(typed).dueDate).toBe("2027-01-04");
  });

  it("the bills the bank already closed keep the bank's dates", () => {
    const typed = card({ closingDay: 29, closingDaySource: "user" });
    const nov = statementForMonth(typed, [], cats, TODAY, "2026-11")!;
    expect(nov).toMatchObject({ closing: "2026-10-28", closingSource: "bank" });
  });

  it("a closing day before the due day in the same month works too (close on the 3rd, due on the 10th)", () => {
    const typed = card({ closingDay: 3, dueDay: 10, closingDaySource: "user" });
    expect(dec(typed)).toMatchObject({ closing: "2026-12-03", dueDate: "2026-12-10" });
  });
});

describe("a typed day that does not fit", () => {
  it("never makes a cycle end before it starts or overlap the bank's last bill", () => {
    // Due on the 28th with a typed closing of the 20th: the day before the due date lands inside the bank's last cycle.
    const odd = card({ closingDay: 20, dueDay: 28, closingDaySource: "user" });
    for (const m of ["2026-12", "2027-01", "2027-02"]) {
      const st = statementForMonth(odd, [], cats, TODAY, m)!;
      expect(st.cycle.from <= st.cycle.to, m).toBe(true);
      expect(st.cycle.from > "2026-10-28", m).toBe(true);
    }
  });

  it("a card typed by hand, without bank bills, still shows the fixed day as before", () => {
    const manual = card({ bills: undefined, closingDay: 29, dueDay: 4, closingDaySource: "user" });
    expect(statementForMonth(manual, [], cats, TODAY, "2026-12")!.closingSource).toBe("fixed");
  });
});

describe("how the closing is shown", () => {
  it("says it was typed by the person, as a day, never as a range", () => {
    expect(closingText({ closing: "2026-11-29", closingRange: null, closingSource: "user" })).toBe("dia 29 (informado por você)");
    expect(closingText({ closing: "2026-11-28", closingRange: null, closingSource: "bank" })).toBe("em 28/11");
    expect(closingText({ closing: "2026-11-28", closingRange: { from: "2026-11-26", to: "2026-11-30" }, closingSource: "forecast" })).toBe("por volta de 26 a 30/11");
  });
});
