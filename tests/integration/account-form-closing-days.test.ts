// The account form (src/app/actions/finance.ts, saveAccountAction) stores the closing and due day the person typed with
// closingDaySource "user", on edit and on creation, and a later bank sync does not change them. Pluggy is a fake; values synthetic.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as s from "@/db/schema";
import { createUser } from "@/lib/auth/users";
import { connectItem, syncConnection } from "@/lib/connectors/open-finance";
import { PluggyClient } from "@/lib/connectors/pluggy";
import { fakePluggy, type FakeState } from "../support/pluggy-fake";
import { testDb } from "../support/db";

process.env.APP_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");

const mocked = vi.hoisted(() => ({ db: undefined as unknown, user: undefined as unknown }));
vi.mock("@/db/client", () => ({ getDb: async () => mocked.db }));
vi.mock("@/lib/auth/session", () => ({ requireUser: async () => mocked.user, requireWriter: async () => mocked.user }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));

const { saveAccountAction } = await import("@/app/actions/finance");

const ITEM = "11111111-1111-4111-8111-111111111111";
const CARD = "33333333-3333-4333-8333-333333333333";
const at = (ymd: string) => `${ymd}T12:00:00.000Z`;
const bill = (id: string, closing: string, due: string, total: number) => ({ id, dueDate: at(due), billClosingDate: at(closing), totalAmount: total, totalAmountCurrencyCode: "BRL", payments: [] });
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

let db: Awaited<ReturnType<typeof testDb>>;
let userId: string;
let state: FakeState;
let client: PluggyClient;

beforeEach(async () => {
  db = await testDb();
  mocked.db = db;
  userId = await createUser(db, { name: "Dono", email: "dono@exemplo.test", password: "senha-de-teste-123" });
  const [user] = await db.select().from(s.users).where(eq(s.users.id, userId));
  mocked.user = user;
  state = {
    item: ITEM,
    connector: "Banco Teste",
    accounts: [{ id: CARD, type: "CREDIT", subtype: "CREDIT_CARD", number: "2", name: "Cartão", balance: 100, currencyCode: "BRL", creditData: { creditLimit: 5000, availableCreditLimit: 4900, balanceCloseDate: null, balanceDueDate: "2026-12-05" } }],
    txs: { [CARD]: [{ id: "a1", date: at("2026-10-10"), description: "COMPRA A", amount: 10, type: "DEBIT", status: "POSTED", creditCardMetadata: { billId: "OUT" } }] },
    bills: { [CARD]: [bill("SET", "2026-09-28", "2026-10-04", 10), bill("OUT", "2026-10-28", "2026-11-04", 10)] },
    calls: [],
  };
  client = new PluggyClient({ clientId: "id", clientSecret: "secret" }, fakePluggy(state));
});

const cards = () => db.select().from(s.creditCards).where(eq(s.creditCards.userId, userId));
const resync = async () => syncConnection(db, client, (await db.select().from(s.financialConnections))[0]!, new Date("2026-11-21T15:00:00Z"));

describe("saveAccountAction: closing and due day typed in the form", () => {
  it("editing a card that follows the bank: stores the days with source 'user', and a later sync leaves them", async () => {
    await connectItem(db, client, userId, ITEM, new Date("2026-11-20T15:00:00Z"));
    const [bank] = await cards();
    expect(bank).toMatchObject({ closingDay: 28, closingDaySource: "bank" });
    const result = await saveAccountAction({}, form({ id: bank!.accountId, name: "Cartão", institution: "Banco Teste", type: "credit_card", limit: "5.000,00", closingDay: "24", dueDay: "1" }));
    expect(result).toMatchObject({ ok: true });
    expect((await cards())[0]).toMatchObject({ closingDay: 24, dueDay: 1, closingDaySource: "user" });
    await resync();
    await resync();
    expect((await cards())[0]).toMatchObject({ closingDay: 24, dueDay: 1, closingDaySource: "user" });
  });

  it("creating a card by hand: stores the days with source 'user'", async () => {
    const result = await saveAccountAction({}, form({ name: "Cartão Novo", institution: "Banco Fictício", type: "credit_card", limit: "1.000,00", closingDay: "5", dueDay: "12" }));
    expect(result).toMatchObject({ ok: true });
    expect((await cards())[0]).toMatchObject({ closingDay: 5, dueDay: 12, closingDaySource: "user", limitCents: 100_000 });
  });

  it("a card needs both days: nothing is stored without them", async () => {
    const created = await saveAccountAction({}, form({ name: "Cartão Novo", institution: "Banco Fictício", type: "credit_card", limit: "1.000,00", closingDay: "5" }));
    expect(created.fieldErrors?.closingDay).toBeDefined();
    expect(await cards()).toEqual([]);
  });
});
