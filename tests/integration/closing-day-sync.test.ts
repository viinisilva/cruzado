// The sync never overwrites a closing or due day the person typed (closing_day_source = "user"), even when the bank
// sends its own dates. A day from the bank or an estimate still follows the bank. Pluggy is a fake; values synthetic.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import * as s from "@/db/schema";
import { createUser } from "@/lib/auth/users";
import { connectItem, syncConnection } from "@/lib/connectors/open-finance";
import { PluggyClient } from "@/lib/connectors/pluggy";
import { fakePluggy, type FakeState } from "../support/pluggy-fake";
import { testDb } from "../support/db";

process.env.APP_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");

const ITEM = "11111111-1111-4111-8111-111111111111";
const CARD = "33333333-3333-4333-8333-333333333333";
const at = (ymd: string) => `${ymd}T12:00:00.000Z`;
const bill = (id: string, closing: string, due: string, total: number) => ({ id, dueDate: at(due), billClosingDate: at(closing), totalAmount: total, totalAmountCurrencyCode: "BRL", payments: [] });

let db: Awaited<ReturnType<typeof testDb>>;
let userId: string;
let state: FakeState;
let client: PluggyClient;

beforeEach(async () => {
  db = await testDb();
  userId = await createUser(db, { name: "Dono", email: "dono@exemplo.test", password: "senha-de-teste-123" });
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

const row = async () => (await db.select().from(s.creditCards).where(eq(s.creditCards.userId, userId)))[0]!;
const resync = async () => syncConnection(db, client, (await db.select().from(s.financialConnections))[0]!, new Date("2026-11-21T15:00:00Z"));

describe("typed closing day and the sync", () => {
  it("follows the bank when the person typed nothing", async () => {
    await connectItem(db, client, userId, ITEM, new Date("2026-11-20T15:00:00Z"));
    expect(await row()).toMatchObject({ closingDay: 28, closingDaySource: "bank" });
  });

  it("never overwrites the closing and due day typed by the person, in any later sync", async () => {
    await connectItem(db, client, userId, ITEM, new Date("2026-11-20T15:00:00Z"));
    await db.update(s.creditCards).set({ closingDay: 29, dueDay: 4, closingDaySource: "user" }).where(eq(s.creditCards.userId, userId));
    await resync();
    await resync();
    expect(await row()).toMatchObject({ closingDay: 29, dueDay: 4, closingDaySource: "user" });
  });
});
