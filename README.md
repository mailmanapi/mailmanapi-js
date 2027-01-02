# mailmanapi

Mail a physical letter from an AI agent, Node or the command line: no signup, no account, no API key. How an agent does it, with
a whole example:
https://mailmanapi.com/guides/ai-agent-send-letter-no-account

The agent writes a prefilled URL with the letter and both addresses in it, or calls the API or MCP server and gets a payment
link back. A person checks the pages and pays by card at checkout, and [MailmanAPI](https://mailmanapi.com) prints the letter
and mails it by USPS.

One page is $1.49 by First-Class, $9.80 by USPS Certified Mail, $13.16 with the signed return receipt as USPS's PDF or $16.04
with the paper green card, postage included and no monthly fee. You can cancel for 30 minutes after paying. An agent that can only open web pages needs no POST
request: it [writes the link](#mail-one-letter-with-nothing-to-install). The whole job as an agent skill, in plain text:
https://raw.githubusercontent.com/mailmanapi/postal-mail-mcp/main/skills/send-postal-mail/SKILL.md

Building it into something? You or your AI agent can build the whole system and prove it with a test letter before anybody
signs up: the test key needs no account, no email address and no card. You need an account only for webhooks and for a
program that mails by itself from a prepaid balance. From 25 First-Class letters in one order, one page is $1.25.
[Test a letter](#test-a-letter-from-your-code-without-an-account), then see
[all of it](#in-code-the-command-line-or-an-ai-agent). In Python it's
[`pip install mailmanapi-sdk`](https://pypi.org/project/mailmanapi-sdk/), then `import mailmanapi`.

## Test a letter from your code, without an account

`npm install mailmanapi`, then run this as it is. It gets a free test key, sends one letter and takes it to delivered. You see the PDF we'd
print. Nothing is printed or charged.

```js
import { MailmanAPI } from "mailmanapi";

const { key } = await new MailmanAPI().createTestKey(); // free, no sign-up
const mailman = new MailmanAPI({ apiKey: key });

const letter = await mailman.createMail({
  product: "letter",
  service: "first_class",
  from: { name: "Alder Bike Works", line1: "300 S Adams St", city: "Tallahassee", state: "FL", zip: "32301" },
  to: { name: "Nora Feld", line1: "1600 Pennsylvania Ave NW", city: "Washington", state: "DC", zip: "20500" },
  document: { text: "Dear Nora,\n\nYour bike is ready.\n\nAlder Bike Works" },
  send: true,
}, { idempotencyKey: crypto.randomUUID() });

const done = await mailman.simulate(letter.id, "delivered");
console.log(done.state, done.preview_url); // delivered, and the PDF we'd print
```

Your text goes in as it is, so there's no PDF or template to build. HTML, Word files and PDFs work too. Already wrote the code for
Lob's API? [It runs here after two changes](https://mailmanapi.com/guides/lob-code-without-lob-account).

## Mail one letter, with nothing to install

Open a link to the order form with the letter and both addresses already in it. ChatGPT, Claude or any other assistant can
write that link for you from this example:

```text
https://mailmanapi.com/send?ref=ai-link#to_name=R.%20Okafor&to_line1=700%20Poplar%20St&to_city=Macon&to_state=GA&to_zip=31201&from_name=Sam%20Rivera&from_line1=300%20S%20Adams%20St&from_city=Tallahassee&from_state=FL&from_zip=32301&letter=Dear%20R.%20Okafor%2C%0A%0AI%20moved%20out%20of%2012%20Elm%20Court%20on%20November%2030.%20Please%20return%20my%20%241%2C450%20deposit%20within%2014%20days.%0A%0ASincerely%2C%0ASam%20Rivera
```

The form asks how to send it. If the person already said so, add `service=first_class`, `service=certified` or
`service=certified_err` (Certified Mail with the return receipt) to the part after the `#`. Percent-encode every value. You
check the pages and pay there; nothing is mailed or charged before that. The form fills in when a person opens the link in a
browser. An assistant that opens it sees an empty form, because only a browser reads the part after the `#`.

## In code, the command line or an AI agent

This package is the Node SDK and command line, plus a stdio MCP server. (Not related to GNU Mailman, the mailing-list
software.)

```sh
npm install mailmanapi
```

Node 18 or later. No dependencies.

### Try it in a minute

A test key needs no account, and nothing it sends is printed or charged.

```sh
export MAILMANAPI_KEY=$(npx mailmanapi test-key)

npx mailmanapi send --now --idempotency-key first-letter-0001 --service certified_err \
  --to   "R. Okafor, 700 Poplar St, Macon, GA 31201" \
  --from "Sam Rivera, 300 S Adams St, Tallahassee, FL 32301" \
  --text "Dear R. Okafor, your lease ends on January 31, 2027."

npx mailmanapi simulate mp_your_letter --step receipt_ready
```

Put the id it printed in place of `mp_your_letter`. The letter goes through every step at once, ending with the signed
return receipt.

### Who pays

Your program can mail by itself: with a live key and a prepaid balance, `send: true` prints and mails a letter or postcard in
one call, up to a price you set, and nobody clicks anything. Repeat the call with the same `idempotencyKey` and it never
mails twice. We remember the key for 2 years. Or your user pays: a draft is free and needs no account or key, and its
`approval_url` is a hosted checkout page with the print preview and the price. We mail it once they pay there. An AI with a
wallet of its own, such as Stripe's Link, can mail a letter and pay for it in one call to `POST /v1/pay`, without an account, or
pay for a draft at its `pay_url`: [how an AI pays](https://mailmanapi.com/llms.txt).

## From the command line

Price a piece first. Quotes store nothing.

```sh
npx mailmanapi quote --service certified_err --pages 1
```

Then make the draft:

```sh
npx mailmanapi send --service certified_err \
  --to   "R. Okafor, 700 Poplar St, Macon, GA 31201" \
  --from "Sam Rivera, 300 S Adams St, Tallahassee, FL 32301" \
  --file letter.txt
```

It prints the price, the `approval_url` to open, and the `mail_url` where you follow the piece. Use your own addresses:
the ones above are public buildings that pass the address check.

`--file` takes a `.txt` letter body, or a Word file, `.html` or `.pdf` to mail as is (portrait US Letter, with any pictures
and fonts inside the HTML). `--text "..."` works too. For text, write the letter from the greeting on; we add the date and both
addresses. Add `--design handwritten` and the text prints in handwriting (`classic` sets it in book type). By First-Class
within the U.S. it goes on heavy ivory paper with a real stamp.

In code, a letter sent as text can also go on your letterhead: `document: { text, letterhead: { name, phone, web, logo_url } }`.

Other commands:

| Command | What it does |
| --- | --- |
| `mailmanapi types` | What can be sent, with starting prices |
| `mailmanapi get <mail_url>` | Where the piece is now, with its timeline and tracking |
| `mailmanapi cancel <mail_url>` | Cancel a draft, or a letter within 30 minutes of paying |
| `mailmanapi balance` | Your prepaid balance (needs a key) |
| `mailmanapi top-up` | The link to add funds (needs a key) |
| `mailmanapi approve <id> --approval-hash H` | Approve from balance (needs a key, see below) |
| `mailmanapi test-key` | A free test key, without an account |
| `mailmanapi simulate <id> --step delivered` | Move a test piece to any step now |
| `mailmanapi mcp` | Run the stdio MCP server |

Add `--json` to any command for the API's own JSON, and `--help` for every option.

Services for letters: `first_class`, `certified`, `certified_err` (the signed return receipt as USPS's PDF),
`certified_green_card` (on the paper green card, which USPS mails to you), `certified_restricted` (only the person named
may sign, with the green card), `priority` and `priority_express`. For postcards: `first_class` (`--product postcard
--size 4x6 --front picture.png --text "..."`). Prices: [mailmanapi.com/rates](https://mailmanapi.com/rates).
USPS has no electronic return receipt for U.S. territories (such as Puerto Rico) and military addresses. Use `certified` there.

## From code

```js
import { MailmanAPI, MailmanAPIError } from "mailmanapi";

const mailman = new MailmanAPI(); // no key and no account: a person pays at approval_url

const quote = await mailman.quote({ product: "letter", service: "certified_err", pages: 1 });
console.log(quote.total_cents); // integer US cents

const draft = await mailman.createMail({
  product: "letter",
  service: "certified_err",
  to:   { name: "R. Okafor", line1: "700 Poplar St", city: "Macon", state: "GA", zip: "31201" },
  from: { name: "Sam Rivera", line1: "300 S Adams St", city: "Tallahassee", state: "FL", zip: "32301" },
  document: { text: "Dear R. Okafor,\n\n..." },
}, { foundVia: "my-app; npm" });

console.log(draft.approval_url); // show this to the person
console.log(draft.mail_url);     // keep this to check on it later

const piece = await mailman.getMail(draft.mail_url);
console.log(piece.state, piece.next_step);
```

Field names are the API's own (`total_cents`, `approval_url`, `found_via` and so on), and money is always integer
cents. The full schema is at [mailmanapi.com/openapi.json](https://mailmanapi.com/openapi.json).

- `createMail` sends an `Idempotency-Key`. It makes one per call unless you pass `{ idempotencyKey }`. To retry a draft
  safely, pass the same key again: the same key and body return the same piece instead of a second one.
- To mail with nobody clicking, add `send: true`. It needs a key whose owner turned on "Send without human approval"
  with a monthly cap, and your own `idempotencyKey`. The price comes out of your prepaid balance:

  ```js
  const letter = await mailman.createMail({
    ...request,
    send: true,
    max_total_cents: 1500, // never pay more than this
    hold_on_warning: true, // a doubtful address, a blank left in or a repeat waits as a draft
  }, { idempotencyKey: `invoice-${invoice.id}-reminder` });
  ```

  If it can't be sent, the error's `draft` has the `approval_url` of the draft it made. You can cancel for 30 minutes with
  `mailman.cancel(letter.id)`.
- For mail that goes out on a day, add `send_date: "2027-01-20"`, up to 180 days ahead. It is paid when you send it, and you
  can cancel until it prints, the mailing day before, and get everything back.
- `document: { docx_base64 }` mails a Word file as it looks in Word, with its letterhead, pictures and tables.
- `document: { text, attachments: [{ pdf_base64 }] }` prints an invoice, a contract or a photo behind the letter.
- One person can pay for up to 500 letters at once: `mailman.bundleApprovals(drafts.map(d => d.approval_url))` returns one
  hosted checkout page for all of them. From 25 letters of a kind in one order, each costs less. Nobody should have to click?
  `mailman.approveOrder(order.approval_url, order.total_cents)` pays for all of them from your balance.
- To hear about each change, call `mailman.createWebhook(url)` once, or add your server's address under
  [Webhooks](https://mailmanapi.com/account/webhooks) in your account. Keep the `secret` it answers with, and check every
  request with `verifyWebhook`. It needs the raw body, so in Express:

  ```js
  import { verifyWebhook } from "mailmanapi";

  app.post("/hooks/mail", express.raw({ type: "*/*" }), (req, res) => {
    let event;
    try { event = verifyWebhook(req.body, req.headers, process.env.WEBHOOK_SECRET); }
    catch (err) {
      console.error(err);
      return res.sendStatus(400);
    }

    res.sendStatus(204);
    if (event.type === "mail.receipt_ready") saveReceipt(event.data.id);
  });
  ```

  Anywhere a request is a `Request`, pass `await request.text()` and `request.headers`. The same event can come twice:
  skip an `event.id` you have already handled.
- `foundVia` is sent as `found_via`: a few words on who you are and how you found MailmanAPI. It never changes the
  letter or the price.
- `getMail` takes the full private `mail_url`, or an id when you use the key that made the piece.
- `getReceipt(id)` is the signed return receipt as PDF bytes, once a `certified_err` letter's `state` is `receipt_ready`.
- `getRecord(id)` is one PDF for your files: the letter, both addresses, the payment, every USPS scan and the receipt. `getRecord(id, { forCustomer: true })` is a copy for your own customer, without the price or our name. `getPreview(id)` is the letter as it will print, and `getPageImage(id, 1)` one page of it as a PNG.
- Before your prepaid balance runs out, your live webhook gets `balance.low`, and `balance.empty` when a letter had to wait. `testWebhook(id, "balance.low")` sends you one now.
- `testWebhook(id)` sends your server a signed event now and says what it answered. `listWebhookDeliveries(id)` shows what was sent lately, `resumeWebhook(id)` starts a paused one again, and `rotateWebhookSecret(id)` makes a new secret.
- `options: { duplex: true }` prints a First-Class or Certified letter on both sides of the paper. It never costs more.
- `listMail({ reference: "INV-1042" })` finds a letter by your own number, `listMail({ updatedSince })` lists what changed since then, `listMail({ createdSince: "2027-01-01", createdBefore: "2027-02-01" })` lists a month, `verifyAddress(address)` checks an address first, and `verifyAddresses(rows)` up to 300 in one call.
- With a test key, `simulate(id, "delivered")` moves a letter there now, and your webhook gets each step within seconds.
- A First-Class letter has no tracking number. USPS still reports most of them as `in_transit` and `delivered`, worked out from the carrier's route, so it isn't proof, and don't wait for it. We can't promise word of one that comes back, and postcards end at `mailed`. When you need to know, send Certified.
- The recipient's name picks how a test ends: `Test Returned`, `Test Refused`, `Test Empty Balance` (your send is refused, as with no money left) and [others](https://mailmanapi.com/developers#test-recipients).
- Every call of the API has its own method: also `setReference(id, reference)`, `createSampleCopy(id)`, `createTestKey()`, `listWebhooks()`, `deleteWebhook(id)`, `listMailTypes()`, `getBalance()`, `topUp()` and `approve(id, approvalHash)`.
- `createNotice`, `getNotice`, `approveNotice` and `cancelNotice` work for a Florida
  [Notice to Owner](https://github.com/mailmanapi/mailmanapi-js/blob/main/docs/examples.md#send-a-florida-notice-to-owner-for-each-job)
  or a California 20-day preliminary notice.
- Worked examples by task: [docs/examples.md](https://github.com/mailmanapi/mailmanapi-js/blob/main/docs/examples.md).

A failed call throws `MailmanAPIError` with the server's `code`, `status`, `message`, `fix` and `field`. The `fix` says
what to change:

```js
try {
  await mailman.createMail(request);
} catch (err) {
  if (err instanceof MailmanAPIError) console.error(err.code, err.message, err.fix);
  else throw err;
}
```

## Connect an AI agent (MCP)

MailmanAPI's MCP server is hosted at `https://mailmanapi.com/mcp` with no sign-in. If your app can add a server by URL,
use that. If it only runs local commands, use `npx -y mailmanapi mcp`, which passes each message to the hosted server
unchanged and writes the answers back over stdio. The same server is also a package of its own,
[postal-mail-mcp](https://github.com/mailmanapi/postal-mail-mcp). Either way the agent gets the same tools: `list_mail_types`,
`quote_mail`, `send_mail`, `draft_letters`, `change_letters`, `draft_contractor_notice`, `get_mail`, `list_mail`, `cancel_mail`,
`verify_address`, `get_balance`, `approve_mail`, `bundle_approvals` and, with your key, `approve_order`.

**Claude Code**

```sh
claude mcp add --transport http mailmanapi https://mailmanapi.com/mcp
# or, over stdio:
claude mcp add mailmanapi -- npx -y mailmanapi mcp
```

**Claude (web and desktop).** MailmanAPI is in Claude's connector directory:
[claude.ai/directory/connectors/mailmanapi](https://claude.ai/directory/connectors/mailmanapi). Or open Customize →
Connectors → + Add → Add custom connector, name it MailmanAPI, paste `https://mailmanapi.com/mcp`, choose No sign in,
then Add. For stdio, add this to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "mailmanapi": { "command": "npx", "args": ["-y", "mailmanapi", "mcp"] }
  }
}
```

**Cursor.** In `.cursor/mcp.json`, either:

```json
{ "mcpServers": { "mailmanapi": { "url": "https://mailmanapi.com/mcp" } } }
```

or:

```json
{ "mcpServers": { "mailmanapi": { "command": "npx", "args": ["-y", "mailmanapi", "mcp"] } } }
```

Then ask in plain words, for example: "Send a Certified letter to my landlord at ... asking for my deposit back." The
agent writes and drafts it and gives you the approval link.

`mailmanapi mcp --url https://mailmanapi.com/mcp/claude` (or `/mcp/chatgpt`) points the bridge at another of our
endpoints. Logs go to stderr only.

## How approval and payment work

1. A draft (`send`, `createMail`, the `send_mail` tool) is free. It returns `approval_url` and `mail_url`.
2. The person opens `approval_url`, looks over the preview and price, and pays there. Or your program adds `send: true`
   and pays from your balance, with no draft to approve.
3. Approval starts a 30-minute hold. Cancel before `cancel_until` and nothing is charged. After the hold we check the
   piece, charge for it and send it to print.
4. `mail_url` shows the timeline, any USPS tracking and, for `certified_err`, the return receipt.

If the person won't see your chat, add `notify_email` to the draft and we email them the link.

There is no daily or monthly limit on letters.

## API keys (optional)

You need no key and no account to mail real letters that a person pays for at `approval_url`. `npx mailmanapi test-key` prints
a free test key. A live key is for a program that pays from your prepaid balance: create one at
[mailmanapi.com/account](https://mailmanapi.com/account), then set `MAILMANAPI_KEY` (or pass `new MailmanAPI({ apiKey })`). The CLI and `mailmanapi mcp` send it as a Bearer
token.

- A **test key** runs every piece through a simulated print partner. Nothing is printed, mailed or charged, so you can
  try the whole flow, approval included, for free. Made without an account it makes 1,000 test letters a day. One from your
  free account has no daily count and can have more than one webhook.
- A **live key** sees only its own pieces and can read the account's balance. It approves from prepaid balance
  (`approve`, or the `approve_mail` tool) only when the account owner turned on auto-send for that key and set a cap.
  Otherwise a person approves at `approval_url`, as with no key.

## Links

- Developer docs: [mailmanapi.com/developers](https://mailmanapi.com/developers)
- Prices: [mailmanapi.com/rates](https://mailmanapi.com/rates)
- Connect an assistant: [mailmanapi.com/assistants](https://mailmanapi.com/assistants)
- Questions: support@mailmanapi.com

[![Listed on chen.media/mcp](https://chen.media/mcp/badge/com-mailmanapi-mailmanapi.svg)](https://chen.media/mcp/com-mailmanapi-mailmanapi)

MIT license.
