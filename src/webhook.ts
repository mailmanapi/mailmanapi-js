import { createHmac, timingSafeEqual } from "node:crypto";
import type { MailState, Product, Service } from "./types.js";

/** One change to a letter made with your keys. It says what happened, never who the letter is for or what it says. */
export interface MailEvent {
  /** The same on every retry, so skip an id you have already handled. */
  id: string;
  type:
    | "mail.paid" | "mail.submitted" | "mail.printed" | "mail.mailed" | "mail.in_transit" | "mail.delivered"
    | "mail.receipt_ready" | "mail.returned" | "mail.canceled" | "mail.failed" | "mail.refunded"
    | "mail.replaced"
    | "mail.delivery_attempted" | "mail.refused" | "mail.unclaimed" | "mail.address_problem"
    /** A letter made while its address couldn't be checked has been checked. `data.address_check` says what we found. */
    | "mail.address_checked";
  /** When it happened. */
  timestamp: string;
  mode: "test" | "live";
  data: {
    /** The letter: pass it to `getMail` for the rest. */
    id: string;
    /** Counts up within one letter and can skip numbers. Events can arrive out of order; this puts them right. */
    sequence: number;
    /** The letter's state at this event. After a refund it stays what it was, such as `canceled`. */
    state: MailState;
    product: Product;
    service: Service;
    reference: string | null;
    tracking_number: string | null;
    /** Set when this is a free replacement: the letter it replaces. */
    reprint_of: string | null;
    /** Your customer changed the letter on our page: the ID you got when you made it. */
    replaces: string | null;
    /** On `mail.replaced`: the version your customer approved instead. */
    replaced_by: string | null;
    /** Why USPS couldn't deliver it, on the events about that and on `mail.returned`. */
    delivery_problem: { code: "refused" | "unclaimed" | "recipient_moved" | "address_problem" } | null;
    /** The day it goes to USPS, for a letter with a mailing date. */
    send_date: string | null;
    /** Only on `mail.address_checked`: the letter's `address_status` now, and the code of its `address_warning` or null. */
    address_check?: { status: "deliverable" | "unconfirmed"; warning: string | null };
  };
}

/**
 * Your prepaid balance runs low. `balance.low`: a letter brought it under your amount. `balance.empty`: a letter couldn't be
 * sent because it is too low, and is saved as a draft. Live webhooks only.
 */
export interface BalanceEvent {
  /** The same on every retry, so skip an id you have already handled. */
  id: string;
  type: "balance.low" | "balance.empty";
  timestamp: string;
  mode: "test" | "live";
  data: {
    /** What is left, in US cents. */
    balance_cents: number;
    /** The amount under which you hear from us. You set it in Account. */
    low_balance_cents: number;
    /** The letter that brought the balance there, or the draft that waits for it. */
    mail_id: string;
    /** Where you sign in and add funds. */
    top_up_url: string;
  };
}

/** What "Send a test event" sends. */
export interface TestEvent {
  id: string;
  type: "webhook.test";
  timestamp: string;
  mode: "test" | "live";
  data: Record<string, unknown>;
}

export type WebhookEvent = MailEvent | BalanceEvent | TestEvent;

/** The request isn't one we signed with this secret, or it is too old. Answer 400 and do nothing else. */
export class WebhookVerificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebhookVerificationError";
  }
}

type HeaderSource = { get(name: string): string | null } | Record<string, string | string[] | undefined>;

const TOLERANCE_SECONDS = 300;

/**
 * Checks that a webhook came from MailmanAPI and returns its event. `body` is the raw request body, before any JSON
 * parsing. `secret` is the webhook's `whsec_...` signing secret. Throws a WebhookVerificationError when it doesn't match.
 */
export function verifyWebhook(body: string | Uint8Array, headers: HeaderSource, secret: string | undefined): WebhookEvent {
  if (typeof body !== "string" && !(body instanceof Uint8Array)) {
    throw new TypeError("verifyWebhook needs the raw request body, not parsed JSON. In Express, use express.raw({ type: \"*/*\" }) on this route.");
  }
  // A placeholder such as "whsec_..." decodes to an empty key, and anyone can sign with that.
  const key = Buffer.from(typeof secret === "string" && secret.startsWith("whsec_") ? secret.slice("whsec_".length) : "", "base64");
  if (key.length < 24) {
    throw new TypeError("verifyWebhook needs the webhook's signing secret, which starts with whsec_.");
  }
  const read = (name: string) => {
    if (typeof headers.get === "function") return (headers as { get(name: string): string | null }).get(name) ?? undefined;
    const value = (headers as Record<string, string | string[] | undefined>)[name];
    return Array.isArray(value) ? value[0] : value;
  };
  const id = read("webhook-id"), timestamp = read("webhook-timestamp"), signature = read("webhook-signature");
  if (!id || !timestamp || !signature) throw new WebhookVerificationError("This request has no webhook signature.");
  if (!/^\d+$/.test(timestamp) || Math.abs(Date.now() / 1000 - Number(timestamp)) > TOLERANCE_SECONDS) {
    throw new WebhookVerificationError("This webhook's time is more than 5 minutes off.");
  }
  const expected = createHmac("sha256", key)
    .update(`${id}.${timestamp}.`).update(body).digest();
  const matches = signature.split(" ").some(part => {
    const [version, value] = part.split(",", 2);
    if (version !== "v1" || !value) return false;
    const given = Buffer.from(value, "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
  if (!matches) throw new WebhookVerificationError("This webhook's signature doesn't match your signing secret.");
  return JSON.parse(typeof body === "string" ? body : Buffer.from(body).toString("utf8")) as WebhookEvent;
}
