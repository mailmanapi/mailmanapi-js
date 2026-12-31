import { randomUUID } from "node:crypto";
import { MailmanAPIError, type ApiErrorBody } from "./errors.js";
import type { AddressCheck, AddressCheckList, AddressRow, ApprovalBundle, CreateMailRequest, CreateNoticeInput, MailedOrder, Notice, Mailpiece, MailPage, NewWebhook, PostalAddress, Products, Quote, QuoteRequest, SimulatedStep, TestKey, Webhook, WebhookDelivery, WebhookTest } from "./types.js";
import { VERSION } from "./version.js";
import type { BalanceEvent } from "./webhook.js";

export const DEFAULT_BASE_URL = "https://mailmanapi.com";
export const USER_AGENT = `mailman-sdk/${VERSION} (node)`;

export interface ClientOptions {
  /** API key (`Authorization: Bearer`). Defaults to the MAILMANAPI_KEY environment variable. Not needed to quote or draft. */
  apiKey?: string;
  /** Defaults to https://mailmanapi.com, or the MAILMANAPI_BASE_URL environment variable. */
  baseUrl?: string;
  /** Per-request timeout in milliseconds. Default 60000. */
  timeoutMs?: number;
  /** Replaces the default User-Agent. Please don't start it with "MailmanAPI-". */
  userAgent?: string;
  /** A fetch implementation, for tests or proxies. Defaults to the global fetch. */
  fetch?: typeof fetch;
}

export interface CreateMailOptions {
  /** Reuse one key across retries of the same piece so a retry never makes a second draft. Generated when omitted. */
  idempotencyKey?: string;
  /** Who you are and how you found MailmanAPI, in a few words. Sent as `found_via`; a `found_via` in the body wins. */
  foundVia?: string;
  /** A campaign tag (lowercase letters, digits and hyphens, up to 40), sent as `?ref=` so drafts are credited to your app. */
  ref?: string;
}

export interface ListMailOptions {
  /** 1 to 100. Default 20. */
  limit?: number;
  /** `next_cursor` from the page before. */
  cursor?: string;
  /** Only pieces that changed after this time, the latest change first. */
  updatedSince?: Date | string;
  /** Only pieces made at or after this time. A day such as `2027-01-01` starts at midnight UTC. */
  createdSince?: Date | string;
  /** Only pieces made before this time. */
  createdBefore?: Date | string;
  /** Only pieces with exactly this `reference`: your own invoice or matter number. */
  reference?: string;
}

export interface Balance {
  mode: "test" | "live";
  balance_cents: number;
  currency: "usd";
  [key: string]: unknown;
}

/** A new random idempotency key. Your own, such as `invoice-1042`, can be up to 255 characters of [A-Za-z0-9_.:-]. */
export function newIdempotencyKey(): string {
  return `mailman-sdk-${randomUUID()}`;
}

/** Splits a piece's private `mail_url` (or approval_url, preview_url) into its id and token. A bare id passes through. */
export function parseMailRef(idOrUrl: string): { id: string; token?: string } {
  const value = idOrUrl.trim();
  if (!/^https?:\/\//i.test(value)) return { id: value };
  const url = new URL(value);
  const id = url.pathname.match(/\b(mp_[a-z2-7]+)\b/)?.[1];
  if (!id) {
    throw new MailmanAPIError({ code: "invalid_request", status: 0, field: "mail_url",
      message: `No mailpiece id (mp_...) in ${url.origin}${url.pathname}.`,
      fix: "Pass the full mail_url from the draft, or the piece's id." });
  }
  return { id, token: url.searchParams.get("t") ?? undefined };
}

/**
 * The key from the environment, or undefined when there isn't one. Some MCP installers leave an optional setting that
 * was skipped as its own placeholder, the literal text `${MAILMANAPI_KEY}`; sent as a key it would fail every call, so
 * it counts as no key.
 */
export function keyFromEnv(value: string | undefined): string | undefined {
  const key = value?.trim();
  return !key || /^\$\{[^}]*\}$/.test(key) ? undefined : key;
}

export class MailmanAPI {
  readonly baseUrl: string;
  private readonly apiKey?: string;
  private readonly timeoutMs: number;
  private readonly userAgent: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ClientOptions = {}) {
    const env = typeof process !== "undefined" ? process.env : {};
    this.baseUrl = (options.baseUrl ?? env.MAILMANAPI_BASE_URL ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.apiKey = options.apiKey ?? keyFromEnv(env.MAILMANAPI_KEY);
    this.timeoutMs = options.timeoutMs ?? 60_000;
    this.userAgent = options.userAgent ?? USER_AGENT;
    this.fetchImpl = options.fetch ?? globalThis.fetch;
  }

  /** What can be sent, the services and options, and starting prices (`GET /v1/products`). */
  listMailTypes(): Promise<Products> {
    return this.request<Products>("GET", "/v1/products");
  }

  /** An itemized price without making a draft (`POST /v1/quotes`). Nothing is stored. */
  quote(request: QuoteRequest): Promise<Quote> {
    return this.request<Quote>("POST", "/v1/quotes", { body: request });
  }

  /**
   * Makes a free draft (`POST /v1/mail`). Nothing is mailed or charged until someone pays: a person at
   * `approval_url`, who sees the preview and the price, or an AI with a wallet at `pay_url`.
   *
   * With `send: true` it is mailed in this one call, from your prepaid balance. That needs your own `idempotencyKey`:
   * a key made up for each call would let a retry mail, and pay for, a second letter.
   */
  async createMail(request: CreateMailRequest, options: CreateMailOptions = {}): Promise<Mailpiece> {
    if (request.send && !options.idempotencyKey) {
      throw new TypeError("createMail with send: true needs an idempotencyKey, such as `invoice-${id}-reminder`, so a retry never mails the letter twice.");
    }
    const body: CreateMailRequest = { ...request };
    if (options.foundVia && body.found_via === undefined) body.found_via = options.foundVia;
    const idempotencyKey = options.idempotencyKey ?? newIdempotencyKey();
    return this.request<Mailpiece>("POST", "/v1/mail", {
      body, query: options.ref ? { ref: options.ref } : undefined, headers: { "Idempotency-Key": idempotencyKey } });
  }

  /** Makes a Florida Notice to Owner or California 20-day preliminary notice. Reuse the same key on retries. */
  async createNotice(input: CreateNoticeInput, options: { idempotencyKey?: string } = {}): Promise<Notice> {
    if (input.send && !options.idempotencyKey) {
      throw new TypeError("createNotice with send: true needs an idempotencyKey so a retry never mails the notice twice.");
    }
    return this.request<Notice>("POST", "/v1/notices", {
      body: input, headers: { "Idempotency-Key": options.idempotencyKey ?? newIdempotencyKey() } });
  }

  /** Reads the notice and where each copy is. */
  getNotice(id: string): Promise<Notice> {
    return this.request<Notice>("GET", `/v1/notices/${encodeURIComponent(id)}`);
  }

  /** Pays for every copy together. Pass the draft's exact approval_hash. */
  approveNotice(id: string, approvalHash: string): Promise<Notice> {
    return this.request<Notice>("POST", `/v1/notices/${encodeURIComponent(id)}/approve`, { body: { approval_hash: approvalHash } });
  }

  /** Cancels a draft, or every paid copy until cancel_until. */
  cancelNotice(id: string): Promise<Notice> {
    return this.request<Notice>("POST", `/v1/notices/${encodeURIComponent(id)}/cancel`, { body: {} });
  }

  /** Reads a piece by its full private `mail_url`, or by id (with the creating key, or a token). */
  getMail(idOrMailUrl: string, options: { token?: string } = {}): Promise<Mailpiece> {
    const { id, token } = parseMailRef(idOrMailUrl);
    const t = options.token ?? token;
    return this.request<Mailpiece>("GET", `/v1/mail/${encodeURIComponent(id)}`, { query: t ? { t } : undefined });
  }

  /** The pieces made with your key, newest first (`GET /v1/mail`). Pass `next_cursor` back as `cursor` until it is null. */
  listMail(options: ListMailOptions = {}): Promise<MailPage> {
    const query: Record<string, string> = {};
    if (options.limit !== undefined) query.limit = String(options.limit);
    if (options.cursor) query.cursor = options.cursor;
    if (options.updatedSince) query.updated_since = new Date(options.updatedSince).toISOString();
    if (options.createdSince) query.created_since = new Date(options.createdSince).toISOString();
    if (options.createdBefore) query.created_before = new Date(options.createdBefore).toISOString();
    if (options.reference) query.reference = options.reference;
    return this.request<MailPage>("GET", "/v1/mail", { query });
  }

  /** Cancels a draft, or a letter that hasn't gone to print: until its `cancel_until` (`POST /v1/mail/{id}/cancel`). The money goes back. */
  cancel(idOrMailUrl: string): Promise<Mailpiece> {
    const { id, token } = parseMailRef(idOrMailUrl);
    return this.request<Mailpiece>("POST", `/v1/mail/${encodeURIComponent(id)}/cancel`, { body: {}, query: token ? { t: token } : undefined });
  }

  /** Puts up to 500 drafts on one checkout page, so one person pays for all of them once (`POST /v1/approvals/bundle`).
   *  Pass each draft's `approval_url` and send them the `approval_url` you get back. */
  bundleApprovals(approvalUrls: string[]): Promise<ApprovalBundle> {
    return this.request<ApprovalBundle>("POST", "/v1/approvals/bundle", { body: { approval_urls: approvalUrls } });
  }

  /**
   * Mails every letter of an order and pays for all of them at once, from your prepaid balance (`POST /v1/approvals/bundle/approve`), with nobody
   * clicking. Pass the `approval_url` and `total_cents` you got from `bundleApprovals`. It needs the live key that made the drafts, with sending
   * without approval turned on; with a test key nothing is mailed or charged. All letters are paid for, or none. The same order is never paid
   * twice, so repeat the call if it got no answer. With `hold_on_warning: true`, letters that need a look stop it (409 `held_on_warning`), and the
   * error's `body.check_first` names them; 409 `still_checking` means addresses are still being checked, so call it again after `retryAfter` seconds.
   * Without it, only an envelope that would show another street than the one you gave stops the order,
   * and with `false` nothing does. Each paid piece's `warning` says what was doubtful.
   */
  approveOrder(approvalUrl: string, totalCents: number, options: { hold_on_warning?: boolean } = {}): Promise<MailedOrder> {
    return this.request<MailedOrder>("POST", "/v1/approvals/bundle/approve", { body: { approval_url: approvalUrl, total_cents: totalCents, ...options } });
  }

  /** The USPS electronic return receipt as PDF bytes, for `certified_err` once `state` is `receipt_ready`. */
  getReceipt(idOrMailUrl: string): Promise<Uint8Array> {
    return this.file(idOrMailUrl, "receipt");
  }

  /** The mailing record as PDF bytes: the letter, both addresses, the payment, every USPS scan, and the return receipt once
   *  there is one. It is there from the draft on and grows as the piece moves. `forCustomer` leaves out the price, the payment, your
   *  reference and our name, so you can hand it to your own customer. */
  getRecord(idOrMailUrl: string, { forCustomer }: { forCustomer?: boolean } = {}): Promise<Uint8Array> {
    return this.file(idOrMailUrl, "record", forCustomer ? { for: "customer" } : {});
  }

  /** The piece as it will print, as PDF bytes. It is there as soon as the draft is. */
  getPreview(idOrMailUrl: string): Promise<Uint8Array> {
    return this.file(idOrMailUrl, "preview");
  }

  /** One page of the piece as a PNG, to show in your app. Pages start at 1; 0 is the address sheet, when `proof.pages` has one. */
  getPageImage(idOrMailUrl: string, page = 1): Promise<Uint8Array> {
    return this.file(idOrMailUrl, `pages/${page}.png`);
  }

  /** Sets your own reference on a piece, before or after it is paid. `null` clears it. It is never printed. */
  setReference(idOrMailUrl: string, reference: string | null): Promise<Mailpiece> {
    const { id, token } = parseMailRef(idOrMailUrl);
    return this.request<Mailpiece>("POST", `/v1/mail/${encodeURIComponent(id)}/reference`, { body: { reference }, query: token ? { t: token } : undefined });
  }

  /** A First-Class draft of the same letter, addressed to its sender. It has its own price and approval. */
  createSampleCopy(idOrMailUrl: string): Promise<Mailpiece> {
    const { id, token } = parseMailRef(idOrMailUrl);
    return this.request<Mailpiece>("POST", `/v1/mail/${encodeURIComponent(id)}/sample`, { query: token ? { t: token } : undefined });
  }

  /** Checks a US address before you draft (`POST /v1/addresses/verify`). It needs no name. Drafting runs the same check. */
  verifyAddress(address: PostalAddress): Promise<AddressCheck> {
    return this.request<AddressCheck>("POST", "/v1/addresses/verify", { body: { address } });
  }

  /** Checks up to 300 addresses in one call, such as a spreadsheet's rows. `results` has an answer for each, in the same order. */
  verifyAddresses(addresses: readonly (AddressRow | Record<string, unknown>)[]): Promise<AddressCheckList> {
    return this.request<AddressCheckList>("POST", "/v1/addresses/verify-list", { body: { addresses } });
  }

  /** The key owner's prepaid balance (`GET /v1/balance`). Needs an API key. */
  getBalance(): Promise<Balance> {
    return this.request<Balance>("GET", "/v1/balance");
  }

  /** The account link where the owner signs in and adds funds (`POST /v1/balance/top-up`). Needs an API key. */
  topUp(options: { amountCents?: number } = {}): Promise<{ account_url: string }> {
    return this.request("POST", "/v1/balance/top-up",
      { body: options.amountCents === undefined ? {} : { amount_cents: options.amountCents } });
  }

  /**
   * Approves a draft (`POST /v1/mail/{id}/approve`). With a live key this spends prepaid balance, and works only when
   * the key's owner enabled auto-send and set a cap. With a test key it approves the simulated piece; nothing is
   * charged. Pass the draft's exact `approval_hash`, so approval covers only what was quoted.
   */
  approve(idOrMailUrl: string, approvalHash: string): Promise<Mailpiece> {
    const { id, token } = parseMailRef(idOrMailUrl);
    return this.request<Mailpiece>("POST", `/v1/mail/${encodeURIComponent(id)}/approve`,
      { body: { approval_hash: approvalHash }, query: token ? { t: token } : undefined });
  }

  /**
   * A free test key, without an account (`POST /v1/test-keys`). Every call works with it and nothing is printed, mailed
   * or charged. It can have one webhook, and stops working after 30 days without mail.
   */
  createTestKey(): Promise<TestKey> {
    return this.request<TestKey>("POST", "/v1/test-keys");
  }

  /**
   * Moves an approved test piece to a step now (`POST /v1/mail/{id}/simulate`), so your webhook gets each event within
   * seconds. First-Class and postcards end at `mailed`; `receipt_ready` needs `certified_err`. `refused`, `unclaimed` or
   * `recipient_moved`, then `returned`, rehearse a letter that comes back: `delivery_problem` on the piece says why. Real mail can't be moved.
   */
  simulate(idOrMailUrl: string, to: SimulatedStep): Promise<Mailpiece> {
    const { id, token } = parseMailRef(idOrMailUrl);
    return this.request<Mailpiece>("POST", `/v1/mail/${encodeURIComponent(id)}/simulate`, { body: { to }, query: token ? { t: token } : undefined });
  }

  /** Tells your server about each change (`POST /v1/webhooks`). Store the `secret` you get back: `verifyWebhook` needs it. */
  createWebhook(url: string): Promise<NewWebhook> {
    return this.request<NewWebhook>("POST", "/v1/webhooks", { body: { url } });
  }

  /** Your webhooks (`GET /v1/webhooks`). */
  async listWebhooks(): Promise<Webhook[]> {
    return (await this.request<{ webhooks: Webhook[] }>("GET", "/v1/webhooks")).webhooks;
  }

  /** Stops a webhook and removes it (`DELETE /v1/webhooks/{id}`). */
  deleteWebhook(id: string): Promise<Webhook> {
    return this.request<Webhook>("DELETE", `/v1/webhooks/${encodeURIComponent(id)}`);
  }

  /** Sends a signed test event to your server now, and says what it answered. Name a balance event to try that one. */
  testWebhook(id: string, type?: BalanceEvent["type"]): Promise<WebhookTest> {
    return this.request<WebhookTest>("POST", `/v1/webhooks/${encodeURIComponent(id)}/test`, type ? { body: { type } } : {});
  }

  /** What we sent lately, what your server answered, and when we try again. */
  async listWebhookDeliveries(id: string): Promise<WebhookDelivery[]> {
    return (await this.request<{ deliveries: WebhookDelivery[] }>("GET", `/v1/webhooks/${encodeURIComponent(id)}/deliveries`)).deliveries;
  }

  /** Starts a paused webhook again and sends every event of the last 30 days that your server hasn't taken. */
  resumeWebhook(id: string): Promise<Webhook> {
    return this.request<Webhook>("POST", `/v1/webhooks/${encodeURIComponent(id)}/resume`);
  }

  /** A new signing secret, shown once. For 24 hours events carry a signature from the old one too. */
  rotateWebhookSecret(id: string): Promise<NewWebhook> {
    return this.request<NewWebhook>("POST", `/v1/webhooks/${encodeURIComponent(id)}/rotate`);
  }

  private file(idOrMailUrl: string, path: string, more: Record<string, string> = {}): Promise<Uint8Array> {
    const { id, token } = parseMailRef(idOrMailUrl);
    return this.request<Uint8Array>("GET", `/v1/mail/${encodeURIComponent(id)}/${path}`, { bytes: true, query: token ? { t: token, ...more } : more });
  }

  private async request<T>(method: string, path: string, init: {
    body?: unknown; query?: Record<string, string>; headers?: Record<string, string>; bytes?: boolean;
  } = {}): Promise<T> {
    const url = new URL(this.baseUrl + path);
    for (const [k, v] of Object.entries(init.query ?? {})) url.searchParams.set(k, v);
    const headers: Record<string, string> = { Accept: init.bytes ? "application/pdf, application/json" : "application/json", "User-Agent": this.userAgent, ...init.headers };
    if (init.body !== undefined) headers["Content-Type"] = "application/json";
    if (this.apiKey) headers.Authorization = `Bearer ${this.apiKey}`;

    let res: Response;
    try {
      // Cloudflare Workers refuse a fetch that is called as a method of another object ("Illegal invocation").
      const { fetchImpl } = this;
      res = await fetchImpl(url, {
        method, headers, body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (cause) {
      throw new MailmanAPIError({ code: "network_error", status: 0, cause,
        message: `Could not reach ${url.origin}: ${(cause as Error)?.message ?? cause}`,
        fix: "Check the network connection and base URL, then retry with the same idempotency key." });
    }

    const requestId = res.headers.get("request-id") ?? undefined;
    if (res.ok && init.bytes) return new Uint8Array(await res.arrayBuffer()) as T;
    const text = await res.text();
    let data: unknown;
    try { data = text ? JSON.parse(text) : undefined; } catch { data = undefined; }

    if (res.ok && data !== undefined) return data as T;

    const err = (data as { error?: ApiErrorBody } | undefined)?.error;
    if (err && typeof err.code === "string") {
      const retryHeader = Number(res.headers.get("retry-after"));
      throw new MailmanAPIError({
        code: err.code, status: res.status, message: err.message ?? err.code, fix: err.fix, field: err.field,
        reason: err.reason, retryAfter: err.retry_after ?? (Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : undefined),
        requestId: err.request_id ?? requestId, draft: err.draft, body: data,
      });
    }
    throw new MailmanAPIError({ code: "http_error", status: res.status, requestId, body: text.slice(0, 2000),
      message: `${method} ${path} answered HTTP ${res.status}${res.ok ? " with no JSON body" : ""}.`,
      fix: "Retry once with the same idempotency key; if it fails again, contact support@mailmanapi.com with the request ID." });
  }
}
