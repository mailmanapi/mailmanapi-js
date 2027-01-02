#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { runBridge, DEFAULT_MCP_URL } from "./bridge.js";
import { MailmanAPI } from "./client.js";
import { MailmanAPIError } from "./errors.js";
import type { CreateMailRequest, LetterDesign, MailDocument, Mailpiece, PostalAddress, Product, Quote, QuoteRequest, Service, SimulatedStep } from "./types.js";
import { VERSION } from "./version.js";

const SERVICES = ["first_class", "certified", "certified_err", "certified_green_card", "certified_restricted", "priority", "priority_express"];

const STEPS = ["printed", "mailed", "in_transit", "delivery_attempted", "refused", "unclaimed", "address_problem", "recipient_moved", "delivered", "receipt_ready", "returned"];

const HELP: Record<string, string> = {
  main: `mailmanapi ${VERSION}: print and mail real US letters, Certified Mail and postcards with MailmanAPI.

A draft is free and needs no account or key. You get a print preview, the price and an approval link;
nothing is mailed or charged until a person opens the link, approves and pays.

Usage: mailmanapi <command> [options]

Commands:
  types      What can be sent, with starting prices
  quote      Price a piece without making a draft
  send       Make a free draft and print its approval link
  get        Read a piece's state, timeline and tracking
  cancel     Cancel a draft, or a letter within 30 minutes of paying
  balance    Your prepaid balance (needs an API key)
  top-up     The link where you add funds (needs an API key)
  approve    Approve a draft from balance (needs an auto-send key) or a test key
  test-key   A free test key, without an account: nothing it sends is printed or charged
  simulate   Move a test piece to delivered, or any other step, now
  mcp        Run a stdio MCP server that bridges to ${DEFAULT_MCP_URL}

Options for every command:
  --json             Print the API's JSON answer
  --base-url URL     API base URL (default https://mailmanapi.com, or MAILMANAPI_BASE_URL)
  -h, --help         Help for a command, e.g. mailmanapi send --help
  -v, --version

Environment:
  MAILMANAPI_KEY     Optional API key, sent as a Bearer token. Not needed to quote or draft.

Examples:
  mailmanapi quote --service certified_err --pages 1
  mailmanapi send --service certified_err \\
    --to "R. Okafor, 700 Poplar St, Macon, GA 31201" \\
    --from "Sam Rivera, 300 S Adams St, Tallahassee, FL 32301" \\
    --file letter.txt

Docs: https://mailmanapi.com/developers   Prices: https://mailmanapi.com/rates`,

  types: `Usage: mailmanapi types [--json]

Lists each product and service with its starting price.`,

  quote: `Usage: mailmanapi quote --service SERVICE [options]

  --service S       ${SERVICES.join(", ")}
  --product P       letter (default) or postcard
  --pages N         Letter pages (default 1), or
  --file F.pdf      A letter PDF to count the pages of
  --size S          Postcard size: 4x6, 6x9 or 6x11
  --color           Print the letter in color
  --paper P         ivory or premium: heavier paper and a real stamp (First-Class)
  --duplex          Print the letter on both sides of the paper
  --json

Example: mailmanapi quote --service certified --pages 2`,

  send: `Usage: mailmanapi send --service SERVICE --to ADDRESS --from ADDRESS (--text TEXT | --file FILE) [options]

Makes a free draft and prints its approval_url and mail_url. Open approval_url to check the
preview and price, then approve and pay. Nothing is mailed or charged before that.

With --now it is mailed in this one call, from your balance. That needs MAILMANAPI_KEY (a test key
mails nothing) and your own --idempotency-key, so running it again never mails it twice.

  --service S          ${SERVICES.join(", ")}
  --to ADDRESS         "Name, Street[, Unit], City, ST ZIP", or JSON with the API's fields
                       (name, organization, line1, line2, city, state, zip), or @file.json
  --from ADDRESS       Your return address, the same way. Certified Mail needs a full one.
  --text TEXT          The letter body, from the greeting on. We add the sender, date and recipient.
  --file FILE          A .txt letter body, or a Word file, .html or .pdf to mail as is ("-" reads text from stdin)
  --attach FILE        A PDF or photo to print behind the letter. Give it again for more, up to 10
  --send-date DAY      The day it goes to USPS, such as 2027-01-20, up to 180 days ahead
  --product P          letter (default) or postcard
  --front FILE         Postcard front: a PNG, JPEG or one-page PDF
  --size S             Postcard size: 4x6, 6x9 or 6x11 (postcard back: --text or --file)
  --color              Print the letter in color
  --design D           A text letter in classic (book type), handwritten, handwritten_slanted
                       or handwritten_ballpoint
  --paper P            ivory or premium: heavier paper and a real stamp (First-Class)
  --duplex             Print the letter on both sides of the paper
  --notify-email E     Email the approval link to this person once the draft is ready
  --found-via TEXT     Who you are and how you found MailmanAPI (sent as found_via)
  --idempotency-key K  Reuse to retry the same draft without making a second one
  --now                Mail it now, without the approval page
  --max-total-cents N  With --now: the most it may cost. Above that nothing is sent
  --hold-on-warning    With --now: a doubtful address, or a blank left in, waits as a draft
  --reference R        Your own label, such as an invoice number. Never printed
  --ref TAG            Campaign tag credited with the draft (lowercase, digits, hyphens)
  --json`,

  get: `Usage: mailmanapi get <mail_url | id> [--token T] [--json]

Reads a piece's state, timeline and tracking. Without an API key, pass the full private mail_url.`,

  cancel: `Usage: mailmanapi cancel <mail_url | id> [--json]

Cancels a draft, or a letter in the 30 minutes after it was paid for. The money goes back.`,

  balance: `Usage: mailmanapi balance [--json]

Reads the prepaid balance of the account that owns MAILMANAPI_KEY.`,

  "top-up": `Usage: mailmanapi top-up [--amount-cents N] [--json]

Prints the account link where the owner signs in and adds funds. Needs MAILMANAPI_KEY.`,

  approve: `Usage: mailmanapi approve <mail_url | id> --approval-hash HASH [--json]

Approves a draft. With a live key this spends prepaid balance, and only works when the key's owner
enabled auto-send and set a cap. With a test key the piece is simulated: nothing is printed or charged.
Without a key, a person approves at approval_url instead.`,

  "test-key": `Usage: export MAILMANAPI_KEY=$(npx mailmanapi test-key)

Prints a new free test key. No account needed. Every command works with it and nothing is printed,
mailed or charged. It stops working after 30 days without mail.`,

  simulate: `Usage: mailmanapi simulate <mail_url | id> --step STEP [--json]

Moves an approved test piece to a step now, instead of after the 30-minute hold and the test clock.

  --step STEP   ${STEPS.join(", ")}`,

  mcp: `Usage: mailmanapi mcp [--url URL] [--verbose]

Runs a stdio MCP server for clients that can't connect to a URL. Each JSON-RPC message on stdin is
sent to the MailmanAPI MCP endpoint and each answer is written to stdout. Logs go to stderr.

  --url URL     Endpoint (default ${DEFAULT_MCP_URL}; also .../mcp/claude and .../mcp/chatgpt)
  --verbose     Log each exchange to stderr

Set MAILMANAPI_KEY to send an API key. Without one, drafts go to a person through an approval link.

Claude Desktop, Cursor and others:
  { "mcpServers": { "mailmanapi": { "command": "npx", "args": ["-y", "mailmanapi", "mcp"] } } }`,
};

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

class UsageError extends Error {}

/** "Name, 700 Poplar St[, Apt 2], Macon, GA 31201", JSON, or @file.json into a PostalAddress. */
export function parseAddress(value: string, flag: string): PostalAddress {
  let text = value.trim();
  if (text.startsWith("@")) text = readFileSync(text.slice(1), "utf8").trim();
  if (text.startsWith("{")) {
    try { return JSON.parse(text) as PostalAddress; } catch { throw new UsageError(`${flag}: the JSON doesn't parse.`); }
  }
  const parts = text.split(",").map(p => p.trim()).filter(Boolean);
  // "Macon, GA 31201" or "Macon GA 31201" at the end
  const last = parts[parts.length - 1] ?? "";
  const stZip = last.match(/^(?:(.+?)\s+)?([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)$/);
  if (!stZip || parts.length < 3) {
    throw new UsageError(`${flag}: write it as "Name, Street, City, ST ZIP" (for example "Sam Rivera, 300 S Adams St, Tallahassee, FL 32301"), or as JSON.`);
  }
  const [, cityInLast, state, zip] = stZip;
  const head = parts.slice(0, -1);
  const city = cityInLast ?? head.pop();
  const [name, line1, ...rest] = head;
  if (!city || !line1) throw new UsageError(`${flag}: missing the street or city. Write "Name, Street, City, ST ZIP".`);
  const address: PostalAddress = { name, line1, city, state: state!.toUpperCase(), zip: zip! };
  if (rest.length) address.line2 = rest.join(", ");
  return address;
}

function readFileArg(path: string): Buffer {
  return path === "-" ? readFileSync(0) : readFileSync(path);
}
const isWord = (path: string) => /\.(docx?|rtf|odt)$/i.test(path);
const isPdf = (path: string, bytes: Buffer) => /\.pdf$/i.test(path) || bytes.subarray(0, 5).toString() === "%PDF-";

function printPiece(piece: Mailpiece) {
  const lines = [
    `${piece.id}  ${piece.state}  ${piece.product} ${piece.service}  ${money(piece.total_cents)}`,
  ];
  if (piece.approval_url) lines.push(`Approve and pay: ${piece.approval_url}`);
  lines.push(`Track it:        ${piece.mail_url}`);
  if (piece.tracking_number) lines.push(`USPS tracking:   ${piece.tracking_number}`);
  if (piece.receipt_url) lines.push(`Return receipt:  ${piece.receipt_url}`);
  if (Array.isArray(piece.timeline) && piece.timeline.length && piece.state !== "draft") {
    lines.push("Timeline:");
    for (const e of piece.timeline) lines.push(`  ${e.at}  ${e.state}${e.note ? `  ${e.note}` : ""}`);
  }
  if (piece.next_step) lines.push(`Next: ${piece.next_step}`);
  console.log(lines.join("\n"));
}

function printQuote(q: Quote) {
  const what = q.product === "postcard" ? `postcard ${q.options?.size ?? ""}` : `letter, ${q.pages} page${q.pages === 1 ? "" : "s"}`;
  const lines = [`${q.service} ${what}: ${money(q.total_cents)}`];
  for (const item of q.line_items ?? []) lines.push(`  ${item.label}: ${money(item.amount_cents)}`);
  console.log(lines.join("\n"));
}

export async function main(argv: string[]): Promise<number> {
  const command = argv[0] && !argv[0].startsWith("-") ? argv[0] : undefined;
  const { values, positionals } = parseArgs({
    args: command ? argv.slice(1) : argv,
    allowPositionals: true,
    strict: true,
    options: {
      json: { type: "boolean" }, help: { type: "boolean", short: "h" }, version: { type: "boolean", short: "v" },
      "base-url": { type: "string" }, service: { type: "string" }, product: { type: "string" },
      pages: { type: "string" }, file: { type: "string" }, size: { type: "string" }, color: { type: "boolean" }, duplex: { type: "boolean" }, design: { type: "string" }, paper: { type: "string" },
      to: { type: "string" }, from: { type: "string" }, text: { type: "string" }, front: { type: "string" },
      "notify-email": { type: "string" }, "found-via": { type: "string" }, "idempotency-key": { type: "string" },
      ref: { type: "string" }, token: { type: "string" }, "approval-hash": { type: "string" },
      "amount-cents": { type: "string" }, step: { type: "string" }, now: { type: "boolean" }, "max-total-cents": { type: "string" },
      "hold-on-warning": { type: "boolean" }, attach: { type: "string", multiple: true }, "send-date": { type: "string" }, reference: { type: "string" }, url: { type: "string" }, verbose: { type: "boolean" },
    },
  });

  if (values.version) { console.log(VERSION); return 0; }
  if (!command || values.help) {
    const text = HELP[command ?? "main"];
    if (!text) throw new UsageError(`Unknown command "${command}". Run mailmanapi --help.`);
    console.log(text);
    return 0;
  }

  if (command === "mcp") {
    await runBridge({ url: values.url, verbose: values.verbose });
    return 0;
  }

  const api = new MailmanAPI({ baseUrl: values["base-url"] });
  const out = (data: unknown, pretty: () => void) => (values.json ? console.log(JSON.stringify(data, null, 2)) : pretty());
  const product = (values.product ?? "letter") as Product;
  const options = product === "postcard"
    ? (values.size ? { size: values.size as "4x6" } : undefined)
    : (values.color || values.duplex || values.paper ? { ...(values.color ? { color: true } : {}), ...(values.duplex ? { duplex: true } : {}), ...(values.paper ? { paper: values.paper as "ivory" } : {}) } : undefined);
  const needService = () => {
    if (!values.service) throw new UsageError(`--service is required: ${SERVICES.join(", ")}.`);
    return values.service as Service;
  };

  switch (command) {
    case "types": {
      const data = await api.listMailTypes();
      out(data, () => {
        for (const p of data.products) {
          console.log(p.product === "postcard" ? `postcard (${(p.sizes ?? []).join(", ")})` : "letter");
          for (const s of p.services) console.log(`  ${s.service.padEnd(17)} ${s.label}, from ${money(s.from_total_cents)}`);
        }
        console.log("Prices: https://mailmanapi.com/rates");
      });
      return 0;
    }
    case "quote": {
      const req: QuoteRequest = { product, service: needService(), ...(options ? { options } : {}) };
      if (product === "letter") {
        if (values.file && isWord(values.file)) throw new UsageError("A Word file's pages are counted when the draft is made. mailmanapi send makes one for free and prints its price.");
        if (values.file) req.document = { pdf_base64: readFileArg(values.file).toString("base64") };
        else req.pages = values.pages ? Number(values.pages) : 1;
      }
      const q = await api.quote(req);
      out(q, () => printQuote(q));
      return 0;
    }
    case "send": {
      if (!values.to || !values.from) throw new UsageError("send needs --to and --from. See mailmanapi send --help.");
      const document: MailDocument = {};
      const body = (): { text?: string; html?: string; docx_base64?: string; pdf_base64?: string } => {
        if (values.text !== undefined && values.file) throw new UsageError("Give --text or --file, not both.");
        if (values.text !== undefined) return { text: values.text };
        if (!values.file) throw new UsageError("send needs the letter: --text \"...\" or --file letter.txt (or .docx, .html or .pdf).");
        const bytes = readFileArg(values.file);
        if (isPdf(values.file, bytes)) return { pdf_base64: bytes.toString("base64") };
        if (isWord(values.file)) {
          if (product === "postcard") throw new UsageError("A postcard back takes text or a PDF, not a Word file.");
          return { docx_base64: bytes.toString("base64") };
        }
        const text = bytes.toString("utf8");
        if (!/\.html?$/i.test(values.file) && !/^\s*<(?:!doctype html|html)\b/i.test(text)) return { text };
        if (product === "postcard") throw new UsageError("A postcard back takes text or a PDF, not HTML.");
        return { html: text };
      };
      if (product === "postcard") {
        if (!values.front) throw new UsageError("A postcard needs --front (a PNG, JPEG or one-page PDF).");
        document.front = { pdf_base64: readFileArg(values.front).toString("base64") };
        document.back = body();
      } else Object.assign(document, body());
      const req: CreateMailRequest = {
        product, service: needService(), ...(options ? { options } : {}),
        to: parseAddress(values.to, "--to"), from: parseAddress(values.from, "--from"), document,
      };
      if (values.design) document.design = values.design as LetterDesign;
      if (values.attach) document.attachments = values.attach.map(file => ({ pdf_base64: readFileArg(file).toString("base64") }));
      if (values["send-date"]) req.send_date = values["send-date"];
      if (values["notify-email"]) req.notify_email = values["notify-email"];
      if (values.reference) req.reference = values.reference;
      if (values.now) {
        if (!values["idempotency-key"]) throw new UsageError("--now needs --idempotency-key, such as invoice-1042-reminder, so running it again never mails it twice.");
        req.send = true;
        if (values["max-total-cents"]) req.max_total_cents = Number(values["max-total-cents"]);
        if (values["hold-on-warning"]) req.hold_on_warning = true;
      }
      const piece = await api.createMail(req, {
        idempotencyKey: values["idempotency-key"], ref: values.ref,
        foundVia: values["found-via"],
      });
      out(piece, () => {
        printPiece(piece);
        if (!values.now) console.log("\nNothing is mailed or charged until someone opens the approval link and pays.");
      });
      return 0;
    }
    case "get": {
      const ref = positionals[0];
      if (!ref) throw new UsageError("get needs the piece's mail_url or id.");
      const piece = await api.getMail(ref, { token: values.token });
      out(piece, () => printPiece(piece));
      return 0;
    }
    case "cancel": {
      const ref = positionals[0];
      if (!ref) throw new UsageError("cancel needs the piece's mail_url or id.");
      const piece = await api.cancel(ref);
      out(piece, () => printPiece(piece));
      return 0;
    }
    case "balance": {
      const b = await api.getBalance();
      out(b, () => console.log(`${money(b.balance_cents)} (${b.mode} mode)`));
      return 0;
    }
    case "top-up": {
      const r = await api.topUp(values["amount-cents"] ? { amountCents: Number(values["amount-cents"]) } : {});
      out(r, () => console.log(`Add funds here: ${r.account_url}`));
      return 0;
    }
    case "test-key": {
      const k = await api.createTestKey();
      out(k, () => {
        console.log(k.key);
        console.error("Free test key: nothing is printed, mailed or charged. Set it as MAILMANAPI_KEY.");
      });
      return 0;
    }
    case "simulate": {
      const ref = positionals[0];
      if (!ref || !values.step) throw new UsageError(`simulate needs the piece's mail_url or id and --step (${STEPS.join(", ")}).`);
      const piece = await api.simulate(ref, values.step as SimulatedStep);
      out(piece, () => printPiece(piece));
      return 0;
    }
    case "approve": {
      const ref = positionals[0];
      if (!ref || !values["approval-hash"]) throw new UsageError("approve needs the piece's mail_url or id and --approval-hash.");
      const piece = await api.approve(ref, values["approval-hash"]);
      out(piece, () => printPiece(piece));
      return 0;
    }
    default:
      throw new UsageError(`Unknown command "${command}". Run mailmanapi --help.`);
  }
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
// npm's bin shims run this file through a symlink, so also accept any path ending in the bin name.
if (isMain || /[\\/](mailmanapi|cli\.js)$/.test(process.argv[1] ?? "")) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, err => {
    if (err instanceof MailmanAPIError) {
      console.error(`Error ${err.code}${err.status ? ` (HTTP ${err.status})` : ""}: ${err.message}`);
      if (err.fix) console.error(`Fix: ${err.fix}`);
      if (err.requestId) console.error(`Request ID: ${err.requestId}`);
      process.exitCode = 1;
    } else if (err instanceof UsageError || (err as { code?: string })?.code?.startsWith?.("ERR_PARSE_ARGS")) {
      console.error(`${(err as Error).message}`);
      process.exitCode = 2;
    } else {
      console.error(err);
      process.exitCode = 1;
    }
  });
}
