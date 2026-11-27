// Pluggy webhook signature (docs.pluggy.ai, developer-tools/webhook-security). Header:
//   X-Pluggy-Signature: t=<unix seconds>,v1=<hex>[,v1=<hex>]
// v1 is the HMAC-SHA256 of `<t>.<raw body>`, keyed with the whole signing secret (the `whsec_` prefix included).
// A rotation can send two v1 values. Each retry carries a fresh `t`, so the event id, not the signature, is what
// stops a repeat from being stored twice (bank_webhook_events.event_id is unique).
import { createHmac, timingSafeEqual } from "node:crypto";

/** The documented window: a `t` farther than this from our clock is refused. */
export const SIGNATURE_TOLERANCE_SEC = 300;

/** Signing secrets are generated in the Pluggy Dashboard and always start with this. Anything else is a header secret. */
export const isSigningSecret = (secret: string) => secret.startsWith("whsec_");

const HEX_SHA256 = /^[0-9a-f]{64}$/i;

export function verifyPluggySignature(secret: string, header: string | null | undefined, raw: string, nowMs: number = Date.now()): boolean {
  if (!secret || !header) return false;
  let t: string | undefined;
  const candidates: string[] = [];
  for (const part of header.split(",")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const key = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (key === "t") t = value;
    else if (key === "v1") candidates.push(value);
  }
  if (!t || !/^\d{1,12}$/.test(t)) return false;
  if (Math.abs(nowMs / 1000 - Number(t)) > SIGNATURE_TOLERANCE_SEC) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${raw}`).digest();
  // Every candidate is compared, in constant time, so the number that matched is not revealed by the time taken.
  let ok = false;
  for (const c of candidates) if (HEX_SHA256.test(c) && timingSafeEqual(expected, Buffer.from(c, "hex"))) ok = true;
  return ok;
}
