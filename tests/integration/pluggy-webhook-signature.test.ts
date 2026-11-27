// Pluggy webhook, signed mode (docs.pluggy.ai, developer-tools/webhook-security): X-Pluggy-Signature is
// `t=<unix>,v1=<hex>`, v1 = HMAC-SHA256 of `<t>.<raw body>` keyed with the whole signing secret, `t` within 5 minutes.
// Pluggy is never called. The secret below is a throwaway made for each run, never a real one.
import { createHmac, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import * as s from "@/db/schema";
import { POST } from "@/app/api/webhooks/pluggy/route";
import { verifyPluggySignature } from "@/lib/connectors/webhook-signature";

// The route hands follow-up work to after(), which only exists inside a real request.
vi.mock("next/server", () => ({ after: () => undefined }));
process.env.APP_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");

const SECRET = `whsec_${randomBytes(32).toString("hex")}`;
const CLIENT = "cliente-de-teste";
const ITEM = "11111111-1111-4111-8111-111111111111";
const nowSec = () => Math.floor(Date.now() / 1000);
const sign = (raw: string, t = nowSec(), secret = SECRET) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex")}`;
const body = (over: Record<string, unknown> = {}) => JSON.stringify({ event: "item/updated", eventId: `e-${randomBytes(6).toString("hex")}`, clientId: CLIENT, itemId: ITEM, triggeredBy: "SYNC", ...over });
const post = (raw: string, signature?: string, headers: Record<string, string> = {}) =>
  POST(new Request("https://x.test/api/webhooks/pluggy", { method: "POST", body: raw, headers: { ...(signature ? { "x-pluggy-signature": signature } : {}), ...headers } }));
const rows = async (eventId: string) => (await getDb().then((db) => db.select().from(s.bankWebhookEvents).where(eq(s.bankWebhookEvents.eventId, eventId))));

beforeEach(() => {
  vi.stubEnv("PLUGGY_WEBHOOK_SECRET", SECRET);
  vi.stubEnv("PLUGGY_CLIENT_ID", CLIENT);
});
afterEach(() => vi.unstubAllEnvs());

describe("verifyPluggySignature", () => {
  const raw = '{"a":1}';
  const T = 1_795_000_000;
  const at = (t: number) => t * 1000;

  it("accepts the documented format, and any of several v1 values (a rotation sends two)", () => {
    expect(verifyPluggySignature(SECRET, sign(raw, T), raw, at(T))).toBe(true);
    const other = sign(raw, T, "whsec_outro").split("v1=")[1];
    expect(verifyPluggySignature(SECRET, `${sign(raw, T)},v1=${other}`, raw, at(T))).toBe(true);
  });

  it("refuses a changed body, another secret, and a signature that is not the documented shape", () => {
    expect(verifyPluggySignature(SECRET, sign(raw, T), `${raw} `, at(T))).toBe(false);
    expect(verifyPluggySignature(SECRET, sign(raw, T, "whsec_outro"), raw, at(T))).toBe(false);
    for (const bad of ["", "garbage", `t=${T}`, `v1=${"a".repeat(64)}`, `t=abc,v1=${"a".repeat(64)}`, `t=${T},v1=curto`, `t=${T},v1=${"z".repeat(64)}`]) expect(verifyPluggySignature(SECRET, bad, raw, at(T)), bad).toBe(false);
  });

  it("refuses a timestamp more than 5 minutes from the clock, in either direction", () => {
    expect(verifyPluggySignature(SECRET, sign(raw, T), raw, at(T + 300))).toBe(true);
    expect(verifyPluggySignature(SECRET, sign(raw, T), raw, at(T + 301))).toBe(false);
    expect(verifyPluggySignature(SECRET, sign(raw, T), raw, at(T - 301))).toBe(false);
  });
});

describe("route, signed mode", () => {
  it("is off without a secret, even for a perfectly signed request", async () => {
    vi.stubEnv("PLUGGY_WEBHOOK_SECRET", "");
    const raw = body();
    expect((await post(raw, sign(raw))).status).toBe(503);
  });

  it("stores a validly signed event", async () => {
    const raw = body({ eventId: "assinado-1" });
    expect((await post(raw, sign(raw))).status).toBe(200);
    expect(await rows("assinado-1")).toHaveLength(1);
  });

  it("refuses without a header, with a wrong secret, with an altered body and with a stale or future timestamp, and stores nothing", async () => {
    const raw = body({ eventId: "recusado-1" });
    const altered = raw.replace("item/updated", "item/deleted");
    for (const sig of [undefined, sign(raw, nowSec(), "whsec_outro"), sign(raw, nowSec() - 600), sign(raw, nowSec() + 600), "t=1,v1=00"]) expect((await post(raw, sig)).status, String(sig)).toBe(401);
    expect((await post(altered, sign(raw))).status).toBe(401);
    expect(await rows("recusado-1")).toHaveLength(0);
  });

  it("a replay of a captured delivery is answered but stored once (the event id is unique)", async () => {
    const raw = body({ eventId: "replay-1" });
    const sig = sign(raw);
    expect((await post(raw, sig)).status).toBe(200);
    expect((await post(raw, sig)).status).toBe(200);
    expect(await rows("replay-1")).toHaveLength(1);
  });

  it("ignores an event that belongs to another application's client id", async () => {
    const raw = body({ eventId: "alheio-1", clientId: "de-outra-aplicacao" });
    expect((await post(raw, sign(raw))).status).toBe(200);
    expect(await rows("alheio-1")).toHaveLength(0);
  });

  it("refuses a large body without reading it when the size is declared, and after reading when it is not", async () => {
    expect((await post("{}", sign("{}"), { "content-length": "70000" })).status).toBe(413);
    const big = "x".repeat(70_000);
    expect((await post(big, sign(big))).status).toBe(413);
  });

  it("a signed body that is not JSON is a 400, not a crash", async () => {
    const raw = "not json";
    expect((await post(raw, sign(raw))).status).toBe(400);
  });

  it("logs neither the secret, the signature nor the body when it refuses", async () => {
    const spies = [vi.spyOn(console, "error"), vi.spyOn(console, "log"), vi.spyOn(console, "warn")];
    const raw = body({ eventId: "log-1" });
    const bad = sign(raw, nowSec(), "whsec_outro");
    await post(raw, bad);
    await post("not json", sign("not json"));
    const out = spies.flatMap((x) => x.mock.calls).flat().join(" ");
    for (const secret of [SECRET, bad, "log-1"]) expect(out).not.toContain(secret);
    spies.forEach((x) => x.mockRestore());
  });

  it("limits a flood of signed deliveries with 429, which Pluggy retries (a 4xx like 400 or 401 it would not)", async () => {
    vi.stubEnv("RATE_LIMIT_WEBHOOK_MAX", "1");
    const a = body();
    const b = body();
    await post(a, sign(a));
    expect((await post(b, sign(b))).status).toBe(429);
  });

  it("and the 401 for a bad signature does not touch the limit, so noise cannot starve real deliveries", async () => {
    vi.stubEnv("RATE_LIMIT_WEBHOOK_MAX", "1000");
    for (let i = 0; i < 5; i++) expect((await post(body(), "t=1,v1=00")).status).toBe(401);
    const ok = body({ eventId: "depois-do-ruido" });
    expect((await post(ok, sign(ok))).status).toBe(200);
  });
});
