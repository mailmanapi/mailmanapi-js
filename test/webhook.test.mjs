import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { verifyWebhook, WebhookVerificationError } from "../dist/index.js";

const secretOf = bytes => `whsec_${bytes.toString("base64")}`;
const key = randomBytes(32), secret = secretOf(key);
const event = { id: "evt_0123456789abcdef01234567", type: "mail.receipt_ready", timestamp: "2026-12-23T15:20:31.276Z", mode: "live",
  data: { id: "mp_abc", sequence: 9, state: "receipt_ready", product: "letter", service: "certified_err", reference: "Müller – 1042 ✓", tracking_number: "9407", reprint_of: null } };
const body = JSON.stringify(event);
const sign = (k, id, at, text) => `v1,${createHmac("sha256", k).update(`${id}.${at}.${text}`).digest("base64")}`;
const headers = ({ k = key, id = event.id, at = Math.floor(Date.now() / 1000), text = body } = {}) =>
  ({ "webhook-id": id, "webhook-timestamp": String(at), "webhook-signature": sign(k, id, at, text) });
const refused = (...args) => assert.throws(() => verifyWebhook(...args), WebhookVerificationError);

test("verifyWebhook returns the event for a string, a Buffer and a fetch Request's headers", () => {
  assert.deepEqual(verifyWebhook(body, headers(), secret), event);
  assert.deepEqual(verifyWebhook(Buffer.from(body), headers(), secret), event);
  assert.deepEqual(verifyWebhook(body, new Headers(headers()), secret), event);
});

test("it accepts either secret while both sign, and skips signature versions it doesn't know", () => {
  const old = randomBytes(32), h = headers();
  h["webhook-signature"] = `v2,abc ${sign(old, event.id, h["webhook-timestamp"], body)} ${h["webhook-signature"]}`;
  assert.equal(verifyWebhook(body, h, secret).id, event.id);
  assert.equal(verifyWebhook(body, h, secretOf(old)).id, event.id);
});

test("it refuses a changed body, id or time, another secret, no headers, and anything over 5 minutes old", () => {
  refused(body.replace("1042", "1043"), headers(), secret);
  refused(body, { ...headers(), "webhook-id": "evt_other" }, secret);
  refused(body, { ...headers(), "webhook-timestamp": String(Math.floor(Date.now() / 1000) - 5) }, secret);
  refused(body, headers(), secretOf(randomBytes(32)));
  refused(body, {}, secret);
  refused(body, { ...headers(), "webhook-signature": "v1," }, secret);
  refused(body, headers({ at: Math.floor(Date.now() / 1000) - 301 }), secret);
  refused(body, headers({ at: Math.floor(Date.now() / 1000) + 400 }), secret);
});

test("it says what's wrong when the body was already parsed or the secret isn't one", () => {
  assert.throws(() => verifyWebhook(event, headers(), secret), /raw request body/);
  assert.throws(() => verifyWebhook(body, headers(), undefined), /starts with whsec_/);
});

test("a placeholder secret is refused, even when the event is signed with the empty key it decodes to", () => {
  const forged = headers({ k: Buffer.alloc(0) });
  for (const placeholder of ["whsec_", "whsec_..."]) assert.throws(() => verifyWebhook(body, forged, placeholder), /needs the webhook's signing secret/);
  assert.throws(() => verifyWebhook(body, headers({ k: Buffer.alloc(23, 1) }), secretOf(Buffer.alloc(23, 1))), /needs the webhook's signing secret/);
});
