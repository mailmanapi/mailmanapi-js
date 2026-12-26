// Request and response shapes, with the API's own field names (https://mailmanapi.com/openapi.json).
// Money is always integer US cents.

export type Product = "letter" | "postcard";
export type Service = "first_class" | "certified" | "certified_err" | "priority" | "priority_express";
export type PostcardSize = "4x6" | "6x9" | "6x11";

export type MailState =
  | "draft" | "paid" | "screening" | "review" | "submitted" | "printed" | "mailed" | "in_transit"
  | "delivered" | "receipt_ready" | "canceled" | "failed" | "returned" | "refunded";

/** A US address. Give `name` or `organization` (or both). `state` is two capital letters; `zip` is 5 digits or ZIP+4. */
export interface PostalAddress {
  name?: string;
  organization?: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  zip: string;
}

/** Letters take `color` and `duplex`; postcards take only `size`, which they require. */
export interface MailOptions {
  color?: boolean;
  /** Print a First-Class or Certified letter on both sides of the paper. It never costs more than one side. */
  duplex?: boolean;
  size?: PostcardSize;
}

/** One content source: exactly one of these. */
export interface DocumentSource {
  text?: string;
  pdf_base64?: string;
  /** A public https link to the same file, fetched once when the draft is made. */
  pdf_url?: string;
}

/** Letters use `text`, `html`, `docx_base64`, `pdf_base64` or `pdf_url`. Postcards use `front` (a picture or one-page PDF) and `back`. */
export interface MailDocument extends DocumentSource {
  /** A letter as HTML, up to 2 MB, printed on US Letter. Pictures and fonts go in as data: addresses, CSS in a <style> tag;
   *  scripts don't run. Leave no space for the addresses. */
  html?: string;
  /** A letter as a Word file (.docx, also .doc, .rtf or .odt), up to 10 MB. It prints as it looks in Word; `preview_url` shows the pages.
   *  Open tracked changes print as accepted. */
  docx_base64?: string;
  /** Up to 10 files to print behind a letter, in this order: PDFs or photos (JPEG, PNG, HEIC, WebP). They count as pages. */
  attachments?: ({ pdf_base64: string } | { pdf_url: string })[];
  front?: DocumentSource;
  back?: DocumentSource;
}

export interface QuoteRequest {
  product: Product;
  service: Service;
  options?: MailOptions;
  /** Letter pages. A letter quote takes exactly one of `pages` or `document`. */
  pages?: number;
  /** The letter itself, as text or a PDF, to count its pages. Instead of `pages`. */
  document?: { text?: string; pdf_base64?: string };
}

export interface LineItem {
  code: "postage" | "printing" | "fee" | string;
  label: string;
  amount_cents: number;
}

export interface Quote {
  product: Product;
  service: Service;
  options: MailOptions;
  pages: number | null;
  line_items: LineItem[];
  provider: string;
  /** The all-in price in cents. */
  total_cents: number;
  card_total_cents?: number;
  currency: "usd";
  [key: string]: unknown;
}

export interface CreateMailRequest {
  product: Product;
  service: Service;
  options?: MailOptions;
  from: PostalAddress;
  to: PostalAddress;
  document: MailDocument;
  /** Email the approval link to this person, for when they won't see your chat. */
  notify_email?: string;
  /** In a few words, who you are and how you found MailmanAPI. Never changes the letter or the price. */
  found_via?: string;
  /** Your own label for the piece (an invoice, matter or unit number), up to 40 characters. Never printed. */
  reference?: string;
  /** The day it goes to USPS, as YYYY-MM-DD, up to 180 days ahead. Until it prints, the mailing day before, you can cancel it and get everything back. */
  send_date?: string;
  /** When your customer approves on our page: where its "Back to your-site.com" button leads afterwards. `https://`, or `http://localhost` while you build. */
  return_url?: string;
  /** `false` takes Edit off the approval page. Left out, your customer can change the letter, and the new version takes this one's place. */
  allow_edits?: boolean;
  /**
   * Mail it in this one call, paid from your prepaid balance. Needs a live key whose owner turned on "Send without
   * human approval" with a monthly cap; a test key runs it for free. Pass `idempotencyKey` with it. You can cancel
   * until `cancel_until`: 30 minutes later, or with a `send_date` until it prints.
   */
  send?: boolean;
  /** Only with `send`: the most you'll pay for this piece, in cents. Above it nothing is sent (`over_max_total`). */
  max_total_cents?: number;
  /**
   * Only with `send`: when we couldn't confirm the recipient's or the sender's address, or a blank such as [Your Name] is still in the text, nothing
   * is mailed or charged. The call fails with `held_on_warning`, and the error's `draft` has the letter to approve or fix.
   */
  hold_on_warning?: boolean;
}

export interface TimelineEvent {
  at: string;
  type: string;
  state: MailState | string;
  source?: string;
  note?: string;
  [key: string]: unknown;
}

/** A mailpiece as the API returns it. Fields the API adds later still come through. */
export interface Mailpiece {
  id: string;
  object?: "mailpiece";
  mode?: "test" | "live";
  state: MailState;
  /** The state in words: a label, and a line for the person who sent it. */
  status?: { label: string; person: string; cancelable: boolean; [key: string]: unknown };
  product: Product;
  service: Service;
  options?: MailOptions;
  pages?: number | null;
  from?: PostalAddress;
  to?: PostalAddress;
  quote?: Quote;
  total_cents: number;
  approval_hash?: string;
  /** Where the person checks the preview and price, then approves and pays. Present while the piece is a draft. */
  approval_url?: string | null;
  /** The piece's private page: timeline, tracking, return receipt. Keep it; it is the only way back in without a key. */
  mail_url: string;
  preview_url?: string | null;
  receipt_url?: string | null;
  tracking_number?: string | null;
  payment?: Record<string, unknown> | null;
  cancel_until?: string | null;
  /** The day it goes to USPS, when you gave one. A day USPS is closed moves to the next mailing day. */
  send_date?: string;
  /** We couldn't fully confirm the recipient's address. On a draft, and in the answer to `send: true`. */
  address_warning?: { code: string; message: string };
  /** The same about the sender's address, where USPS returns what it can't deliver. */
  return_address_warning?: { code: string; message: string };
  /** The pages have color and the letter prints in black and white. The message says what color would cost. */
  color_warning?: { code: string; message: string };
  timeline?: TimelineEvent[];
  /** Why USPS couldn't hand it over. Present from the day USPS says so, and once the piece is `returned`. `recipient_moved`: they moved and left no new address. */
  delivery_problem?: { code: "refused" | "unclaimed" | "address_problem" | "recipient_moved"; message: string; at: string };
  /** Your own number for it, as you sent it. Never printed. */
  reference?: string | null;
  /** Your customer changed the letter on our page: the ID you got when you made it. */
  replaces?: string;
  /** Your customer changed this letter and approved the new version: the ID to follow now. This one is `canceled`. */
  replaced_by?: string;
  /** The private page of the piece that took this one's place. */
  replacement_url?: string | null;
  return_url?: string;
  allow_edits?: false;
  /** The same letter to the same address, approved with your key in the 24 hours before. */
  possible_duplicate?: { id: string; approved_at: string } | null;
  next_step: string;
  created_at?: string;
  updated_at?: string;
  [key: string]: unknown;
}

export interface ServiceInfo {
  service: Service;
  label: string;
  description: string;
  /** Starting price in cents. */
  from_total_cents: number;
  from_card_total_cents?: number;
  pages?: { min: number; max: number };
  options?: string[];
  [key: string]: unknown;
}

export interface ProductInfo {
  product: Product;
  pages?: { min: number; max: number };
  sizes?: PostcardSize[];
  options?: Record<string, unknown>;
  services: ServiceInfo[];
  [key: string]: unknown;
}

export interface Products {
  products: ProductInfo[];
  [key: string]: unknown;
}

/** One page of your mail. `next_cursor` is null on the last one. */
export interface MailPage {
  mail: Mailpiece[];
  next_cursor: string | null;
}

/** The steps `simulate` can take a test piece to. After `refused`, `unclaimed`, `address_problem` or `recipient_moved`, `returned` brings it back. */
export type SimulatedStep = "printed" | "mailed" | "in_transit" | "delivery_attempted" | "refused" | "unclaimed" | "address_problem"
  | "recipient_moved" | "delivered" | "receipt_ready" | "returned";

export interface TestKey {
  /** Shown only in this answer. */
  key: string;
  key_id: string;
  mode: "test";
  /** Where to make a key for real mail. */
  account_url: string;
}

export interface Webhook {
  id: string;
  url: string;
  /** The mode of the key that made it. A test key's webhook hears only about test pieces. */
  mode: "test" | "live";
  status: "active" | "paused";
  paused_reason: "gone" | "failing" | null;
  failing_since: string | null;
  created_at: string;
  [key: string]: unknown;
}

/** `secret` is what `verifyWebhook` needs. It is shown only in this answer, so store it now. */
export interface NewWebhook extends Webhook {
  secret: string;
}

/** What your server answered to a test event. `status_code` is null when it didn't answer. */
export interface WebhookTest {
  event_id: string;
  delivered: boolean;
  status_code: number | null;
}

/** One event we sent, or are still trying to send. */
export interface WebhookDelivery {
  event_id: string | null;
  type: string | null;
  mail_id: string;
  happened_at: string;
  attempts: number;
  status_code: number | null;
  delivered_at: string | null;
  failed_at: string | null;
  next_at: string | null;
}

export interface AddressCheck {
  /** `corrected`: `address` has the fix. `unconfirmed`: it can still be mailed. `undeliverable`: it can't, and `message` says why. */
  status: "deliverable" | "corrected" | "unconfirmed" | "undeliverable";
  address: PostalAddress;
  message: string;
  reason: { code: string; fields: string[] } | null;
}

/** One row to check: an address as a spreadsheet gives it. Empty cells and other columns are fine. */
export interface AddressRow {
  name?: string | null;
  organization?: string | null;
  line1?: string | null;
  line2?: string | null;
  city?: string | null;
  state?: string | null;
  zip?: string | number | null;
}

/** One answer for each row, in the order you sent them. */
export interface AddressCheckList {
  results: (Omit<AddressCheck, "address" | "status"> & {
    /** `unchecked`: we couldn't ask just now, so send that row again in a few minutes. */
    status: AddressCheck["status"] | "unchecked";
    /** With any fix. A row we couldn't read comes back as you sent it. */
    address: Partial<PostalAddress>;
  })[];
  counts: { deliverable: number; corrected: number; unconfirmed: number; undeliverable: number; unchecked: number };
}

/** One checkout page for several drafts. */
export interface ApprovalBundle {
  /** Where one person checks every draft and pays once. */
  approval_url: string;
  /** What the drafts that can be paid for now cost by card, in US cents. */
  total_cents: number;
  pieces: { id: string; state: string; payable: boolean; card_total_cents: number }[];
}
