import { test } from "node:test";
import assert from "node:assert/strict";
import { MailmanAPI, MailmanAPIError, parseMailRef } from "../dist/index.js";
import { parseAddress } from "../dist/cli.js";
import { mockServer } from "./helpers.mjs";

delete process.env.MAILMANAPI_KEY;

const to = { name: "R. Okafor", line1: "700 Poplar St", city: "Macon", state: "GA", zip: "31201" };
const from = { name: "Sam Rivera", line1: "206 Washington St SW", city: "Atlanta", state: "GA", zip: "30334" };
const piece = (url, extra = {}) => ({ id: "mp_abcdefghijklmnopqrst", state: "draft", product: "letter", service: "certified_err",
  total_cents: 1316, approval_url: `${url}/l/mp_abcdefghijklmnopqrst/approve?t=tok`, mail_url: `${url}/l/mp_abcdefghijklmnopqrst?t=tok`,
  next_step: "Show approval_url.", ...extra });

test("a test key, a move and a webhook reach their calls", async () => {
  const srv = await mockServer(r => ({ status: 200, body: r.url === "/v1/webhooks" && r.method === "GET" ? { webhooks: [{ id: "we_1" }] } : { key: "mm_test_x", id: "x" } }));
  try {
    const api = new MailmanAPI({ baseUrl: srv.url, apiKey: "mm_test_x" });
    await api.createTestKey();
    await api.simulate("mp_abcdefghijklmnopqrst", "delivered");
    await api.createWebhook("https://example.com/hooks");
    assert.deepEqual(await api.listWebhooks(), [{ id: "we_1" }]);
    await api.deleteWebhook("we_1");
    assert.deepEqual(srv.requests.map(r => [r.method, r.url, r.body]), [
      ["POST", "/v1/test-keys", undefined],
      ["POST", "/v1/mail/mp_abcdefghijklmnopqrst/simulate", { to: "delivered" }],
      ["POST", "/v1/webhooks", { url: "https://example.com/hooks" }],
      ["GET", "/v1/webhooks", undefined],
      ["DELETE", "/v1/webhooks/we_1", undefined],
    ]);
  } finally { await srv.close(); }
});

test("createMail sends the API's body, a generated Idempotency-Key, found_via, ref and the SDK User-Agent", async () => {
  const srv = await mockServer(r => ({ status: 201, body: piece(srv.url) }));
  try {
    const api = new MailmanAPI({ baseUrl: srv.url });
    const out = await api.createMail({ product: "letter", service: "certified_err", to, from, document: { text: "Hello" } },
      { foundVia: "Claude Code; npm", ref: "team-check-sdk" });
    assert.equal(out.id, "mp_abcdefghijklmnopqrst");
    const [r] = srv.requests;
    assert.equal(r.method, "POST");
    assert.equal(r.url, "/v1/mail?ref=team-check-sdk");
    assert.deepEqual(r.body, { product: "letter", service: "certified_err", to, from, document: { text: "Hello" }, found_via: "Claude Code; npm" });
    assert.match(r.headers["idempotency-key"], /^[A-Za-z0-9_.:-]{16,255}$/);
    assert.match(r.headers["user-agent"], /^mailman-sdk\/\d+\.\d+\.\d+ \(node\)$/);
    assert.doesNotMatch(r.headers["user-agent"], /^MailmanAPI-/i);
    assert.equal(r.headers.authorization, undefined);

    // A second draft gets a new key; a given key is sent as is; a body found_via wins over the option.
    await api.createMail({ product: "letter", service: "first_class", to, from, document: { text: "Hi" } });
    await api.createMail({ product: "letter", service: "first_class", to, from, document: { text: "Hi" }, found_via: "body" },
      { idempotencyKey: "my-own-key-0000000001", foundVia: "option" });
    assert.notEqual(srv.requests[1].headers["idempotency-key"], r.headers["idempotency-key"]);
    assert.equal(srv.requests[1].body.found_via, undefined);
    assert.equal(srv.requests[1].url, "/v1/mail");
    assert.equal(srv.requests[2].headers["idempotency-key"], "my-own-key-0000000001");
    assert.equal(srv.requests[2].body.found_via, "body");
  } finally { await srv.close(); }
});

test("send: true goes out in one call with the caller's own key, and an unsent draft comes back on the error", async () => {
  let refuse = false;
  const srv = await mockServer(() => refuse
    ? { status: 409, body: { error: { code: "insufficient_balance", message: "The prepaid balance is too low.", fix: "Top up.", field: null,
      draft: { id: "mp_abcdefghijklmnopqrst", approval_url: "https://mailmanapi.com/l/x/approve?t=tok", approval_hash: "a".repeat(64), total_cents: 1316 } } } }
    : { status: 201, body: piece(srv.url, { state: "paid", approval_url: null }) });
  try {
    const api = new MailmanAPI({ baseUrl: srv.url, apiKey: "mm_test_x" });
    const request = { product: "letter", service: "certified_err", to, from, document: { text: "Hello" }, send: true, max_total_cents: 1500 };
    await assert.rejects(api.createMail(request), /needs an idempotencyKey/);
    assert.equal(srv.requests.length, 0);
    assert.equal((await api.createMail(request, { idempotencyKey: "invoice-1042-reminder" })).state, "paid");
    assert.equal(srv.requests[0].headers["idempotency-key"], "invoice-1042-reminder");
    assert.deepEqual(srv.requests[0].body, request);
    refuse = true;
    await assert.rejects(api.createMail(request, { idempotencyKey: "invoice-1043-reminder" }), err => {
      assert.equal(err.code, "insufficient_balance");
      assert.match(err.draft.approval_url, /approve/);
      return true;
    });
  } finally { await srv.close(); }
});

test("quote, listMailTypes and getMail hit the right paths; getMail by mail_url sends the token", async () => {
  const srv = await mockServer(r => {
    if (r.url === "/v1/products") return { body: { products: [] } };
    if (r.url === "/v1/quotes") return { body: { product: "letter", service: "certified", pages: 2, line_items: [], total_cents: 1100, currency: "usd" } };
    if (r.url.startsWith("/v1/mail/mp_")) return { body: piece(srv.url) };
  });
  try {
    const api = new MailmanAPI({ baseUrl: srv.url + "/" });
    await api.listMailTypes();
    const q = await api.quote({ product: "letter", service: "certified", pages: 2 });
    assert.equal(q.total_cents, 1100);
    await api.getMail("https://mailmanapi.com/l/mp_abcdefghijklmnopqrst?t=secret_token");
    await api.getMail("mp_abcdefghijklmnopqrst");
    assert.deepEqual(srv.requests.map(r => `${r.method} ${r.url}`), [
      "GET /v1/products", "POST /v1/quotes", "GET /v1/mail/mp_abcdefghijklmnopqrst?t=secret_token", "GET /v1/mail/mp_abcdefghijklmnopqrst"]);
    assert.deepEqual(srv.requests[1].body, { product: "letter", service: "certified", pages: 2 });
    assert.equal(srv.requests[0].headers["idempotency-key"], undefined);
  } finally { await srv.close(); }
});

test("an API error becomes MailmanAPIError with the server's code, status, message, fix, field and request id", async () => {
  const srv = await mockServer(() => ({ status: 422, headers: { "request-id": "req_hdr" }, body: { error: {
    code: "address_undeliverable", message: "USPS doesn't recognize this address.", fix: "Check the street.", field: "to",
    reason: { code: "street_not_found", fields: ["to.line1"] }, request_id: "req_body" } } }));
  try {
    const api = new MailmanAPI({ baseUrl: srv.url });
    await assert.rejects(api.createMail({ product: "letter", service: "first_class", to, from, document: { text: "x" } }), err => {
      assert.ok(err instanceof MailmanAPIError);
      assert.equal(err.code, "address_undeliverable");
      assert.equal(err.status, 422);
      assert.equal(err.message, "USPS doesn't recognize this address.");
      assert.equal(err.fix, "Check the street.");
      assert.equal(err.field, "to");
      assert.deepEqual(err.reason, { code: "street_not_found", fields: ["to.line1"] });
      assert.equal(err.requestId, "req_body");
      return true;
    });
  } finally { await srv.close(); }
});

test("429 carries retryAfter; a non-JSON failure is http_error; an unreachable host is network_error", async () => {
  const srv = await mockServer(r => r.url === "/v1/quotes"
    ? { status: 429, headers: { "retry-after": "42" }, body: { error: { code: "rate_limited", message: "Too many.", fix: "Wait.", field: null } } }
    : { status: 502, headers: { "content-type": "text/html" }, body: "<html>bad gateway</html>" });
  try {
    const api = new MailmanAPI({ baseUrl: srv.url });
    await assert.rejects(api.quote({ product: "letter", service: "first_class", pages: 1 }),
      e => e.code === "rate_limited" && e.status === 429 && e.retryAfter === 42);
    await assert.rejects(api.listMailTypes(), e => e instanceof MailmanAPIError && e.code === "http_error" && e.status === 502);
  } finally { await srv.close(); }
  const dead = new MailmanAPI({ baseUrl: "http://127.0.0.1:9", timeoutMs: 3000 });
  await assert.rejects(dead.listMailTypes(), e => e.code === "network_error" && e.status === 0);
});

test("keyed calls: Bearer from MAILMANAPI_KEY, balance, top-up and approve with approval_hash", async () => {
  const srv = await mockServer(r => {
    if (r.url === "/v1/balance") return { body: { mode: "test", balance_cents: 2500, currency: "usd" } };
    if (r.url === "/v1/balance/top-up") return { status: 202, body: { account_url: "https://mailmanapi.com/account/top-up" } };
    if (r.url.includes("/approve")) return { body: piece(srv.url, { state: "paid", approval_url: null }) };
  });
  process.env.MAILMANAPI_KEY = "mm_test_example";
  try {
    const api = new MailmanAPI({ baseUrl: srv.url });
    assert.equal((await api.getBalance()).balance_cents, 2500);
    assert.equal((await api.topUp({ amountCents: 2000 })).account_url, "https://mailmanapi.com/account/top-up");
    const hash = "a".repeat(64);
    assert.equal((await api.approve("mp_abcdefghijklmnopqrst", hash)).state, "paid");
    for (const r of srv.requests) assert.equal(r.headers.authorization, "Bearer mm_test_example");
    assert.deepEqual(srv.requests[1].body, { amount_cents: 2000 });
    assert.equal(srv.requests[2].url, "/v1/mail/mp_abcdefghijklmnopqrst/approve");
    assert.deepEqual(srv.requests[2].body, { approval_hash: hash });
    // An explicit apiKey wins over the environment.
    await new MailmanAPI({ baseUrl: srv.url, apiKey: "mm_live_other" }).getBalance();
    assert.equal(srv.requests[3].headers.authorization, "Bearer mm_live_other");
  } finally { delete process.env.MAILMANAPI_KEY; await srv.close(); }
});

test("parseMailRef and the CLI's address parser", () => {
  assert.deepEqual(parseMailRef("https://mailmanapi.com/l/mp_abcdefghijklmnopqrst?t=abc"), { id: "mp_abcdefghijklmnopqrst", token: "abc" });
  assert.deepEqual(parseMailRef("mp_abcdefghijklmnopqrst"), { id: "mp_abcdefghijklmnopqrst" });
  assert.throws(() => parseMailRef("https://mailmanapi.com/rates"), MailmanAPIError);
  assert.deepEqual(parseAddress("R. Okafor, 700 Poplar St, Macon, GA 31201", "--to"), to);
  assert.deepEqual(parseAddress("A B, 1 Main St, Suite 4, Macon GA 31201-1234", "--to"),
    { name: "A B", line1: "1 Main St", line2: "Suite 4", city: "Macon", state: "GA", zip: "31201-1234" });
  assert.deepEqual(parseAddress(JSON.stringify({ organization: "City Hall", ...to, name: undefined }), "--to").organization, "City Hall");
  assert.throws(() => parseAddress("just a name", "--to"));
});

test("bundleApprovals sends every draft's link and returns one checkout page", async () => {
  const srv = await mockServer(r => r.url === "/v1/approvals/bundle"
    ? { body: { approval_url: `${srv.url}/b?o=abc`, total_cents: 334, pieces: [{ id: "mp_a", state: "draft", payable: true, card_total_cents: 167 }] } } : undefined);
  try {
    const links = [`${srv.url}/l/mp_a/approve?t=1`, `${srv.url}/l/mp_b/approve?t=2`], order = await new MailmanAPI({ baseUrl: srv.url }).bundleApprovals(links);
    assert.equal(order.approval_url, `${srv.url}/b?o=abc`);
    assert.equal(order.total_cents, 334);
    assert.equal(`${srv.requests[0].method} ${srv.requests[0].url}`, "POST /v1/approvals/bundle");
    assert.deepEqual(srv.requests[0].body, { approval_urls: links });
  } finally { await srv.close(); }
});

test("approveOrder pays for the order it was given, and an order that needs a look says which letters", async () => {
  let held = false;
  const srv = await mockServer(() => held
    ? { status: 409, body: { error: { code: "held_on_warning", message: "Nothing was charged.", fix: "Look first.", field: "hold_on_warning" }, check_first: [{ id: "mp_a", reference: "INV-1", message: "No such street." }] } }
    : { body: { approved: 2, total_cents: 250, balance_cents: 750, cancel_until: null, order_url: "https://x/b", pieces: [] } });
  try {
    const mailman = new MailmanAPI({ baseUrl: srv.url, apiKey: "mm_test_x" });
    assert.equal((await mailman.approveOrder(`${srv.url}/b?o=abc`, 250)).balance_cents, 750);
    assert.equal(`${srv.requests[0].method} ${srv.requests[0].url}`, "POST /v1/approvals/bundle/approve");
    assert.deepEqual(srv.requests[0].body, { approval_url: `${srv.url}/b?o=abc`, total_cents: 250 });
    held = true;
    await assert.rejects(mailman.approveOrder(`${srv.url}/b?o=abc`, 250, { hold_on_warning: true }), e => e.code === "held_on_warning" && e.body.check_first[0].reference === "INV-1");
    assert.equal(srv.requests[1].body.hold_on_warning, true);
  } finally { await srv.close(); }
});

test("cancel, listMail, getReceipt and verifyAddress hit the right paths, and a receipt that isn't ready is an API error", async () => {
  const pdf = Buffer.from("%PDF-1.7 receipt");
  const srv = await mockServer(r => {
    if (r.url.includes("/cancel")) return { body: piece(srv.url, { state: "canceled" }) };
    if (r.url.startsWith("/v1/mail?")) return { body: { mail: [piece(srv.url)], next_cursor: null } };
    if (r.url.includes("early")) return { status: 404, body: { error: { code: "receipt_not_ready", message: "The receipt isn't here yet." } } };
    if (r.url.includes("/receipt")) return { body: pdf.toString(), headers: { "content-type": "application/pdf" } };
    if (r.url === "/v1/addresses/verify-list") return { body: { results: [], counts: { deliverable: 0, corrected: 0, unconfirmed: 0, undeliverable: 0, unchecked: 0 } } };
    if (r.url === "/v1/addresses/verify") return { body: { status: "deliverable", address: to, message: "ok", reason: null } };
  });
  try {
    const api = new MailmanAPI({ baseUrl: srv.url, apiKey: "mm_test_example" });
    assert.equal((await api.cancel(`${srv.url}/l/mp_abcdefghijklmnopqrst?t=tok`)).state, "canceled");
    assert.equal((await api.listMail({ limit: 5, reference: "INV-1042", updatedSince: new Date("2026-12-23T10:00:00Z"), createdSince: "2026-12-01", createdBefore: "2027-01-01" })).next_cursor, null);
    assert.deepEqual(Buffer.from(await api.getReceipt("mp_abcdefghijklmnopqrst")), pdf);
    assert.equal((await api.verifyAddress(to)).status, "deliverable");
    await assert.rejects(api.getReceipt("mp_earlyearlyearlyearly"), e => e instanceof MailmanAPIError && e.code === "receipt_not_ready");
    assert.deepEqual(srv.requests.slice(0, 4).map(r => `${r.method} ${r.url}`), ["POST /v1/mail/mp_abcdefghijklmnopqrst/cancel?t=tok",
      "GET /v1/mail?limit=5&updated_since=2026-12-23T10%3A00%3A00.000Z&created_since=2026-12-01T00%3A00%3A00.000Z&created_before=2027-01-01T00%3A00%3A00.000Z&reference=INV-1042", "GET /v1/mail/mp_abcdefghijklmnopqrst/receipt", "POST /v1/addresses/verify"]);
    assert.deepEqual(srv.requests[3].body, { address: to });
    const rows = [{ line1: "24 Beacon St", line2: "", city: "Boston", state: "ma", zip: 2108, rent: 950 }];
    assert.deepEqual((await api.verifyAddresses(rows)).results, []);
    assert.deepEqual([srv.requests.at(-1).url, srv.requests.at(-1).body], ["/v1/addresses/verify-list", { addresses: rows }]);
  } finally { await srv.close(); }
});

test("calls fetch on its own, as Cloudflare Workers require", async () => {
  let self = "not called";
  const mailman = new MailmanAPI({ baseUrl: "https://mail.example", fetch: function () { self = this; return Promise.resolve(Response.json({ key: "mm_test_x" })); } });
  await mailman.createTestKey();
  assert.equal(self, undefined);
});

test("notices need a stable key to send and keep the token in the job id", async () => {
  const id = "job_" + "a".repeat(32) + "." + "b".repeat(41) + "_-";
  const srv = await mockServer(() => ({ body: { id } }));
  try {
    const api = new MailmanAPI({ baseUrl: srv.url, apiKey: "mm_test_x" });
    const job = { state: "FL", site: "300 S Adams St, Tallahassee, FL 32301" };
    const send = { ...job, send: true, max_total_cents: 5000 };
    await assert.rejects(api.createNotice(send), TypeError);
    assert.equal(srv.requests.length, 0);
    await api.createNotice(job);
    await api.createNotice(send, { idempotencyKey: "job-1042" });
    await api.getNotice(id);
    await api.approveNotice(id, "hash");
    await api.cancelNotice(id);
    assert.ok(srv.requests[0].headers["idempotency-key"].length >= 16);
    assert.equal(srv.requests[1].headers["idempotency-key"], "job-1042");
    assert.ok(srv.requests.every(r => r.headers.authorization === "Bearer mm_test_x"));
    assert.deepEqual(srv.requests.map(r => [r.method, r.url, r.body]), [
      ["POST", "/v1/notices", job],
      ["POST", "/v1/notices", send],
      ["GET", `/v1/notices/${id}`, undefined],
      ["POST", `/v1/notices/${id}/approve`, { approval_hash: "hash" }],
      ["POST", `/v1/notices/${id}/cancel`, {}],
    ]);
  } finally { await srv.close(); }
});
