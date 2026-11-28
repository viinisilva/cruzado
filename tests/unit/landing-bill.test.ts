// The landing page's bill story: at every step, the sum it shows is the sum of the rows that are in the bill, and the
// bank's total only appears with the last row. The component renders from these same functions (landing/content.ts).
import { describe, expect, it } from "vitest";
import { BANK_TOTAL_CENTS, BILL, STEP_CLOSED, STEP_MATCHED, billSum, rowStatus } from "@/components/landing/content";

const steps = Array.from({ length: STEP_MATCHED + 1 }, (_, i) => i);

describe("landing bill story", () => {
  it.each(steps)("step %i: the sum is exactly the rows that are in the bill", (step) => {
    const inBill = BILL.filter((_, i) => rowStatus(step, i) === "in").reduce((s, r) => s + r.cents, 0);
    expect(billSum(step)).toBe(inBill);
  });

  it("brings one row per step, in order, and never shows a row before its step", () => {
    for (let step = 0; step <= BILL.length; step++) {
      BILL.forEach((_, i) => expect(rowStatus(step, i) === "hidden").toBe(i + 1 > step));
    }
  });

  it("the sum grows only by the row that entered (the refund subtracts), step by step", () => {
    for (let step = 1; step <= BILL.length; step++) {
      expect(billSum(step) - billSum(step - 1)).toBe(BILL[step - 1]!.cents);
    }
  });

  it("the final total shows up only once the last row is visible", () => {
    for (const step of steps) {
      const allVisible = BILL.every((_, i) => rowStatus(step, i) !== "hidden");
      if (!allVisible) expect(billSum(step)).not.toBe(BANK_TOTAL_CENTS);
    }
    expect(BILL.every((_, i) => rowStatus(STEP_MATCHED, i) !== "hidden")).toBe(true);
    expect(billSum(STEP_MATCHED)).toBe(BANK_TOTAL_CENTS);
  });

  it("the pending row is in the sum until the bill closes, then it is left out", () => {
    const phantom = BILL.findIndex((r) => r.kind === "phantom");
    expect(rowStatus(STEP_CLOSED - 1, phantom)).toBe("in");
    expect(rowStatus(STEP_CLOSED, phantom)).toBe("left");
    expect(billSum(STEP_CLOSED - 1) - billSum(STEP_CLOSED)).toBe(BILL[phantom]!.cents);
  });
});
