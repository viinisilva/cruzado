// Pluggy webhook. It must answer 2xx within 10 seconds, so it only stores the event. Two ways to prove origin, chosen
// by the shape of PLUGGY_WEBHOOK_SECRET:
//   - `whsec_…`: the signing secret generated in the Pluggy Dashboard. Every delivery carries X-Pluggy-Signature, an
//     HMAC of the raw body with a timestamp (src/lib/connectors/webhook-signature.ts).
//   - anything else: a secret header chosen at registration, sent as `Authorization: Bearer <secret>` (the original way).
// With no secret the route is off (503): it never accepts an unproven delivery.
import { createHash, timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { getDb } from "@/db/client";
import { processBankWork, storeBankEvent } from "@/lib/connectors/bank-work";
import { pluggyClientFromEnv } from "@/lib/connectors/pluggy";
import { isSigningSecret, verifyPluggySignature } from "@/lib/connectors/webhook-signature";
import { errorSummary } from "@/lib/log";
import { rateLimitShared } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MAX_BYTES = 64 * 1024;
const digest = (v: string) => createHash("sha256").update(v).digest();
const reply = (body: string, status: number) => new Response(body, { status, headers: { "content-type": "text/plain", "cache-control": "no-store" } });

export async function POST(req: Request) {
  const secret = process.env.PLUGGY_WEBHOOK_SECRET;
  const clientId = process.env.PLUGGY_CLIENT_ID;
  if (!secret || !clientId) return reply("not configured", 503);

  let raw: string;
  if (isSigningSecret(secret)) {
    // A declared size is refused before reading; an undeclared one is checked after, and only then verified.
    if (Number(req.headers.get("content-length")) > MAX_BYTES) return reply("too large", 413);
    raw = await req.text();
    if (Buffer.byteLength(raw) > MAX_BYTES) return reply("too large", 413);
    if (!verifyPluggySignature(secret, req.headers.get("x-pluggy-signature"), raw)) return reply("unauthorized", 401);
  } else {
    if (!timingSafeEqual(digest(req.headers.get("authorization") ?? ""), digest(`Bearer ${secret}`))) return reply("unauthorized", 401);
    raw = await req.text();
    if (Buffer.byteLength(raw) > MAX_BYTES) return reply("too large", 413);
  }

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return reply("invalid json", 400);
  }
  // Another application's event is not ours to act on (the docs say to ignore it). Answered 200: a 4xx is never retried anyway.
  const from = json && typeof json === "object" ? (json as { clientId?: unknown }).clientId : undefined;
  if (from !== undefined && from !== clientId) return reply("ignored", 200);

  const db = await getDb();
  try {
    // Only after the proof of origin, so noise from outside cannot use up the limit. 429 is retried by Pluggy, 4xx like 401 is not.
    if (!(await rateLimitShared(db, "webhook", "pluggy")).ok) return reply("slow down", 429);
    const result = await storeBankEvent(db, json);
    if (result === "invalid") return reply("invalid", 400);
    // Only a speed-up: the event is stored, and the scheduled endpoint picks up whatever this misses.
    if (result === "stored") after(() => processBankWork(db, pluggyClientFromEnv()).catch((e) => console.error("[bank-work]", errorSummary(e))));
    return reply("ok", 200);
  } catch (e) {
    console.error("[bank-webhook]", errorSummary(e));
    return reply("retry", 500);
  }
}
