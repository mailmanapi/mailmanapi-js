# MailmanAPI examples for Node

Print and mail real US letters from an app: USPS Certified Mail with a return receipt, First-Class letters and postcards.
Every example here runs with a free test key (`curl -X POST https://mailmanapi.com/v1/test-keys`, no account needed),
which does the whole trip on a simulated print partner. Nothing is printed, mailed or charged until you use a live key,
or someone opens an `approval_url` and pays.

```sh
npm install mailmanapi
```

The later examples share these:

```js
import { MailmanAPI, MailmanAPIError, verifyWebhook } from "mailmanapi";
import { readFile, writeFile } from "node:fs/promises";

const mailman = new MailmanAPI(); // reads MAILMANAPI_KEY if it is set

const from = { name: "Sam Rivera", line1: "300 S Adams St", city: "Tallahassee", state: "FL", zip: "32301" };
const to = { name: "R. Okafor", line1: "700 Poplar St", city: "Macon", state: "GA", zip: "31201" };
```

## Mail an overdue invoice reminder automatically

Your app pays, and nobody clicks anything. Add funds at [mailmanapi.com/account](https://mailmanapi.com/account), create
a live key, and turn on "Send without human approval" with a monthly cap. The price comes out of your balance.

```js
async function mailReminder(invoice) {
  return mailman.createMail({
    product: "letter",
    service: "first_class",
    from,
    to: invoice.customerAddress,
    document: {
      text: `Dear ${invoice.customerName},\n\nInvoice ${invoice.number} for ${invoice.total} was due on ${invoice.dueDate}. ` +
        `Please send payment, or call us if you have already paid.\n\nSam Rivera`,
    },
    reference: invoice.number, // comes back with the letter and in webhooks, and is never printed
    send: true,
    max_total_cents: 300,      // refuse to pay more than $3.00
    hold_on_warning: true,     // a doubtful address, a blank left in or a repeat waits as a draft
  }, { idempotencyKey: `invoice-${invoice.number}-reminder` }); // a retry never mails it twice
}

const reminder = await mailReminder({
  number: "INV-1042", customerName: "R. Okafor", customerAddress: to, total: "$480.00", dueDate: "November 20, 2026",
});
console.log(reminder.id, reminder.state, reminder.total_cents);
```

Save `reminder.id` on the invoice. You can cancel until `reminder.cancel_until`, 30 minutes after it was sent.

## Mail invoices that go out on a date

A billing job can make its letters on any day, and each one goes to USPS on its `send_date`. The invoice prints behind the
letter. Run the job twice and nothing mails twice: the same key gives you the letter it already made, also when the PDF was
built again.

```js
async function mailInvoice(invoice) {
  return mailman.createMail({
    product: "letter",
    service: "first_class",
    from,
    to: invoice.customerAddress,
    document: {
      text: `Dear ${invoice.customerName},\n\nYour invoice ${invoice.number} is behind this page.\n\nSam Rivera`,
      attachments: [{ pdf_base64: invoice.pdf.toString("base64") }], // or pdf_url. Up to 10, photos too
    },
    reference: invoice.number,
    send: true,
    send_date: invoice.mailOn, // the day USPS gets it, up to 180 days ahead
    max_total_cents: 500,
    hold_on_warning: true,
  }, { idempotencyKey: `invoice-${invoice.number}` });
}

const dated = await mailInvoice({
  number: "INV-1043", customerName: "R. Okafor", customerAddress: to, pdf: await readFile("letter.pdf"),
  mailOn: new Date(Date.now() + 21 * 86400_000).toISOString().slice(0, 10),
});
console.log(dated.status.person); // It goes to USPS on Wed, Jan 20. You can cancel until Jan 19, 9:00 AM Eastern.

await mailman.cancel(dated.id);   // until then, everything goes back to your balance

const january = await mailman.listMail({ createdSince: "2027-01-01", createdBefore: "2027-02-01", limit: 100 });
```

The price comes out of your balance when you send it. Sundays and postal holidays move to the next mailing day.

## Let your staff approve letters in your own program

Leave `send` out and you get a draft: every page as a PDF, the price, and a word about the address if it's doubtful. Show them
that. When they press Approve, call `approve` with the draft's `approval_hash`, and the letter is paid from your balance. The
hash covers the pages and the price, so what they saw is what we mail. A live key needs "My program" under "Who approves each
letter?" for this. A test key does it as it is.

```js
const draft = await mailman.createMail({
  product: "letter",
  service: "certified_err",
  from,
  to,
  document: { text: "Rent for unit 12 is past due..." },
  reference: "unit-12",
}, { idempotencyKey: "notice-unit-12-january" });

const pdf = await mailman.getPreview(draft.id);   // show them the pages
console.log(draft.total_cents);                   // and the price
console.log(draft.address_warning?.message);      // and what's doubtful

const letter = await mailman.approve(draft.id, draft.approval_hash);  // they pressed Approve
console.log(letter.state, letter.cancel_until);                       // paid, and until when it can be stopped

await mailman.cancel(letter.id);                  // they changed their mind within 30 minutes
```

For your customer, `mailman.getRecord(letter.id, { forCustomer: true })` is the proof as one PDF, without the price and
without our name.

## Let each user pay for their own letter

This needs no payment code. Make a draft on your server and send the user to `approval_url`, a hosted checkout page. They see
every page and the price, pay by card there, and we mail it. With a live key, which is free and needs no balance, your webhook
hears when they pay. It works without a key too.

```js
const draft = await mailman.createMail({
  product: "letter",
  service: "certified",
  from,
  to,
  document: { text: "Dear R. Okafor,\n\nPlease return my security deposit.\n\nSam Rivera" },
  reference: "deposit-1042",                             // your own ID for it
  return_url: "https://app.example.com/letters/1042",    // the page's "Back to app.example.com" button
});

console.log(draft.approval_url); // redirect the user here
console.log(draft.mail_url);     // keep this to read the letter's status later
```

`mail_url` is private and works without a key: `await mailman.getMail(draft.mail_url)`.

They can edit the letter before they pay. The new version keeps your `reference` and your webhooks: `mail.replaced` comes for
the letter you made, with the new ID in `data.replaced_by`. Send `allow_edits: false` to keep the letter as your app wrote it.

## Let one person pay for many letters at once

Make a draft for each letter, then put up to 500 of them on one hosted checkout page. One card payment covers them all.

```js
const drafts = [];
for (const customer of customers) {
  drafts.push(await mailman.createMail({
    product: "letter",
    service: "first_class",
    from,
    to: customer.address,
    document: { text: customer.letter },
  }));
}

const order = await mailman.bundleApprovals(drafts.map(d => d.approval_url));
console.log(order.approval_url); // one page: they check every letter and pay once
console.log(order.total_cents);
```

## Send USPS Certified Mail with a return receipt

`certified_err` is Certified Mail with an electronic return receipt: a tracking number, and a PDF of the signature once
USPS has it.
USPS has no electronic return receipt for U.S. territories (such as Puerto Rico) and military addresses. Use `certified` there.

```js
const notice = await mailman.createMail({
  product: "letter",
  service: "certified_err",
  from,
  to,
  document: { text: "Dear R. Okafor,\n\nThis is formal notice under section 12 of the lease.\n\nSam Rivera" },
  reference: "Unit 4B notice",
  send: true,
  max_total_cents: 1500,
  hold_on_warning: true,
}, { idempotencyKey: "notice-unit-4b-2026-12" });

const now = await mailman.getMail(notice.id);
console.log(now.state, now.tracking_number); // the number is there once the letter has gone to print
```

## Send a Florida Notice to Owner for each job

Leave out `owner_name` and `owner_address` and we'll look up the owner by the job's address.
When we find one, `held_on_warning` means nothing went out. The error's draft has the id and price.
Read the notice to check the owner and any other warnings before you approve it.
`owner_needed` means nothing was made: we found no owner, or the property is public and the job needs another notice. The
message says which.

```js
import { createInterface } from "node:readline/promises";

async function sendNotice(job) {
  try {
    return await mailman.createNotice({
      state: "FL", first_day: job.firstDay, site: job.site,
      hired_by: "contractor", hired_by_name: job.customer,
      work: "Lumber and building materials", reference: job.number,
      company_name: "Example Supply Co", signer: "Maria Example",
      company_address: "300 S Adams St, Tallahassee, FL 32301",
      send: true, max_total_cents: 5000,
    }, { idempotencyKey: `nto-${job.number}` });
  } catch (error) {
    if (!(error instanceof MailmanAPIError) || error.code !== "held_on_warning" || !error.draft) throw error;
    const draft = error.draft;
    const notice = await mailman.getNotice(draft.id);
    console.log(notice.site, notice.owner, notice.warnings, draft.total_cents);
    const reader = createInterface({ input: process.stdin, output: process.stdout });
    try {
      if (await reader.question("Mail every copy? Type yes to approve: ") === "yes") {
        return await mailman.approveNotice(draft.id, draft.approval_hash);
      }
      return notice;
    } finally {
      reader.close();
    }
  }
}
```

## Save the signed return receipt as a PDF

```js
async function saveReceipt(id) {
  const letter = await mailman.getMail(id);
  if (letter.state !== "receipt_ready") return false; // not signed for yet, or the receipt isn't in
  await writeFile(`${id}-receipt.pdf`, await mailman.getReceipt(id));
  return true;
}

await saveReceipt(notice.id);
```

If the letter was refused or nobody picked it up, there is no receipt. `delivery_problem` says which it was, and `state` becomes
`returned` when USPS sends it back.

## Get a webhook when a letter is delivered

Add your server's address under [Webhooks](https://mailmanapi.com/account/webhooks) and keep the signing secret it shows
once. `verifyWebhook` needs the raw body, so don't parse the JSON first.

```js
import express from "express";

const app = express();
app.post("/hooks/mail", express.raw({ type: "*/*" }), async (req, res) => {
  let event;
  try {
    event = verifyWebhook(req.body, req.headers, process.env.WEBHOOK_SECRET);
  } catch (err) {
    console.error(err);
    return res.sendStatus(400);
  }
  res.sendStatus(204);

  const { id, state, reference, tracking_number } = event.data;
  if (event.type === "mail.delivered") console.log(`${reference} was delivered`, tracking_number);
  if (event.type === "mail.returned") console.log(`${reference} came back`, id, state);
  if (event.type === "mail.receipt_ready") await saveReceipt(id);
});
```

The same event can arrive twice, so skip an `event.id` you have already handled. In a Next.js route handler or a
Cloudflare Worker, use `verifyWebhook(await request.text(), request.headers, secret)`.

Events: `mail.paid`, `mail.submitted`, `mail.printed`, `mail.mailed`, `mail.in_transit`, `mail.delivered`,
`mail.receipt_ready`, `mail.returned`, `mail.canceled`, `mail.replaced`, `mail.failed`, `mail.refunded`, `mail.delivery_attempted`,
`mail.refused`, `mail.unclaimed` and `mail.address_problem`. In those and in `mail.returned`,
`data.delivery_problem.code` says why: `refused`, `unclaimed`, `recipient_moved` or `address_problem`.

## Send a test event to your webhook

No letter needed: your server gets one signed event now, and you see what it answered.

```js
const webhook = await mailman.createWebhook("https://example.com/hooks/mail"); // webhook.secret is shown once
const test = await mailman.testWebhook(webhook.id);
console.log(test.delivered, test.status_code); // true 200

await mailman.testWebhook(webhook.id, "balance.low"); // what your program does before the balance runs out
```

## Check on letters from a scheduled job

If you can't take webhooks, ask for what changed since your last run.

```js
async function changedSince(lastRun) {
  const letters = [];
  let cursor;
  do {
    const page = await mailman.listMail({ updatedSince: lastRun, limit: 100, cursor });
    letters.push(...page.mail);
    cursor = page.next_cursor;
  } while (cursor);
  return letters;
}

for (const letter of await changedSince(new Date(Date.now() - 60 * 60 * 1000))) {
  console.log(letter.reference, letter.state, letter.tracking_number);
}
```

## Mail a letter from your own HTML

Put the CSS in a `<style>` tag and pictures in as `data:` addresses. Nothing loads from outside and scripts don't run. It
prints on US Letter with 1-inch margins unless your CSS sets others. The addresses print on their own page, so leave no
space for them.

Nobody signs a letter we print by hand. If it needs a signature, put a picture of it in your HTML or PDF, or type the name under the closing.

```js
const html = `<!doctype html><html><head><style>
  body { font: 12pt Arial, sans-serif } td { padding: 4pt 12pt 4pt 0 }
</style></head><body>
  <h1>Statement</h1>
  <table><tr><td>Invoice INV-1042</td><td>$480.00</td></tr></table>
</body></html>`;

const statement = await mailman.createMail({ product: "letter", service: "first_class", from, to, document: { html } });
console.log(statement.pages, statement.total_cents, statement.approval_url);
```

## Mail a PDF

Portrait US Letter, up to 10 MB. Use `pdf_url` instead when the file already has a public https link.
A share link from Google Docs, Google Drive or Dropbox works too, if anyone with the link can open it.

```js
const pdf = await readFile("letter.pdf");
const fromPdf = await mailman.createMail({
  product: "letter", service: "certified", from, to,
  document: { pdf_base64: pdf.toString("base64") },
});
console.log(fromPdf.pages, fromPdf.approval_url);
```

## Mail this month's letters from your balance, with nobody clicking

Each letter says something different, and all of them go out as one order: from 25 letters, one page is $1.25 instead of $1.49.
With a test key this runs free and nothing is mailed. For real letters it needs your live key with "Send without human
approval" turned on, a monthly cap and enough balance. `rows` come from your own system.

```js
const drafts = [], notMailed = [];
for (const row of rows) {
  try {
    drafts.push(await mailman.createMail({
      product: "letter", service: "first_class", from, to: row.to,
      document: { text: row.letter }, reference: row.id,
    }, { idempotencyKey: `january-${row.id}` })); // run it again after a crash: no letter is made or paid for twice
  } catch (error) {
    notMailed.push([row.id, error.message]); // an address USPS can't deliver to, for example
  }
}
const order = await mailman.bundleApprovals(drafts.map(d => d.mail_url)); // up to 500 letters
const mailed = await mailman.approveOrder(order.approval_url, order.total_cents);
console.log(mailed.approved, mailed.total_cents, mailed.order_url, notMailed);
```

`mailed.pieces` gives each letter's `warning`, such as an address USPS doesn't list, and you have 30 minutes to cancel that
letter. Pass `{ hold_on_warning: true }` to `approveOrder` if doubtful letters should stop the order instead. Then nothing is
paid, and `error.body.check_first` names each letter and says why: bundle the others and approve that order. With
`error.code === "still_checking"` nothing is wrong. We are still checking addresses, so call it again after a minute.

## Mail the same PDF to everyone on a list

One finished PDF, a list of names and addresses, one payment for up to 500 letters. A one-page letter is $1.49, or
$1.25 each from 25 letters, with no minimum. `people` are the rows of your Excel or CSV list.

```js
const notice = (await readFile("notice.pdf")).toString("base64");
const letters = [];
for (const person of people) {
  letters.push(await mailman.createMail({
    product: "letter", service: "first_class", from,
    to: { name: person.name, line1: person.street, city: person.city, state: person.state, zip: person.zip },
    document: { pdf_base64: notice },
  }, { idempotencyKey: `february-notice-${person.id}` }));
}
const everyone = await mailman.bundleApprovals(letters.map(l => l.approval_url));
console.log(everyone.approval_url, everyone.total_cents); // one page to check every letter and pay once
```

No code? Do the same in the browser: [mailmanapi.com/letters/list](https://mailmanapi.com/letters/list).

## Send a postcard

The front is a PNG, a JPEG or a one-page PDF. Sizes are `4x6`, `6x9` and `6x11`.

```js
const front = await readFile("front.png");
const card = await mailman.createMail({
  product: "postcard", service: "first_class", options: { size: "4x6" }, from, to,
  document: { front: { pdf_base64: front.toString("base64") }, back: { text: "We moved! Come see the new shop." } },
});
console.log(card.total_cents, card.approval_url);
```

## Show the price before sending

A quote stores nothing and needs no key.

```js
const quote = await mailman.quote({ product: "letter", service: "certified_err", pages: 2 });
console.log(quote.total_cents, quote.line_items);
```

## Check an address first

A draft runs the same check, so this is for a form where you want to tell the user right away.

```js
const check = await mailman.verifyAddress(to);
if (check.status === "undeliverable") console.log(check.message);      // it can't be mailed
else if (check.status === "corrected") console.log(check.address);     // use this one
```

### A whole spreadsheet

One call checks up to 300 rows, and each row gets its own answer. An empty `line2`, a state in small letters and a ZIP Code
that lost its first zero in Excel are fine, and other columns are left out.

```js
const { results, counts } = await mailman.verifyAddresses(rows);       // name, line1, line2, city, state and zip in each row
console.log(counts);
results.forEach((result, i) => {
  if (["unconfirmed", "undeliverable", "unchecked"].includes(result.status)) console.log(rows[i].name, "-", result.message);
});
```

## How many letters can I mail?

As many as you want. There is no daily or monthly limit on letters, and no minimum. The only cap on spending is the
monthly one you set on your own live key. One person can pay for up to 500 letters at once with `bundleApprovals`.

If your server makes the drafts for many users, set a live key. It's free, and a draft needs no balance.

## Handle errors and retries

Every error has a `code` to branch on and a `fix` that says what to change. After a timeout or a 5xx, call again with the
same `idempotencyKey` and body: you get the same letter, never a second one. A key is remembered for 2 years, not just 24 hours.

```js
try {
  await mailman.createMail({ product: "letter", service: "first_class", from,
    to: { ...to, name: "Test Address Refused" }, document: { text: "Hello" } });
} catch (err) {
  if (!(err instanceof MailmanAPIError)) throw err;
  if (err.code === "address_undeliverable") console.log("Ask for a better address:", err.message);
  else if (err.code === "rate_limited") console.log(`Try again in ${err.retryAfter} seconds`);
  else console.log(err.code, err.fix, err.draft?.approval_url); // with send: true, a person can still pay here
}
```

## Cancel a letter

Free for a draft, and for 30 minutes after a letter is paid for. After that it has gone to print.

```js
const canceled = await mailman.cancel(reminder.id);
console.log(canceled.state); // "canceled"
```

## Test without mailing anything

Use a test key, and pick what happens by the recipient's name:

| Recipient name | What happens |
| --- | --- |
| Test Delivered | Printed, mailed, in transit, delivered, then the receipt for `certified_err` |
| Test Refused | The recipient refuses it, and it comes back (Certified and Priority) |
| Test Unclaimed | USPS leaves a notice, nobody picks it up, and it comes back (Certified) |
| Test Returned | The recipient has moved, and it comes back (Certified and Priority) |
| Test Undeliverable | A draft with `address_warning`: the street could not be found. Sent anyway, Certified and Priority come back as `returned` |
| Test Address Refused | The address is refused, so there is no draft |
| Test Print Failure | The print partner rejects it |
| Test Empty Balance | Your send is refused with `insufficient_balance`, as with no money left. The draft is saved |

The 30-minute cancel window applies in test mode too. After it, a Certified letter with a return receipt takes about 25
minutes to reach `receipt_ready`, and your test webhook hears each step. To skip the wait, `mailman.simulate(id, "receipt_ready")`
takes the piece through every step now. A First-Class test letter stops at `mailed` until you move it on.

Practise a letter that comes back, too. `certified` is the body of any Certified letter:

```js
const { id } = await mailman.createMail({ ...certified, send: true }, { idempotencyKey: "refused-1" });
await mailman.simulate(id, "refused");              // your webhook gets mail.refused
const back = await mailman.simulate(id, "returned"); // and mail.returned
console.log(back.delivery_problem.code);            // "refused"
```

`unclaimed`, `address_problem` and `delivery_attempted` work the same way.
