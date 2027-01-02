// Request and response shapes, with the API's own field names (https://mailmanapi.com/openapi.json).
// Money is always integer US cents.

export type Product = "letter" | "postcard";
export type Service = "first_class" | "certified" | "certified_err" | "certified_green_card" | "certified_restricted" | "priority" | "priority_express";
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

/** How a letter sent as text looks: set like good stationery, or in one of three handwritings. */
export type LetterDesign = "classic" | "handwritten" | "handwritten_slanted" | "handwritten_ballpoint";

/** Everything but `size` is for letters. Postcards take only `size`, which they require. The quote shows what each one costs. */
export interface MailOptions {
  color?: boolean;
  /** Print a First-Class or Certified letter on both sides of the paper. It never costs more than one side. */
  duplex?: boolean;
  /** Nicer paper with a real postage stamp, for First-Class letters within the U.S. up to 5 sheets: heavy ivory (black print) or heavy bright white. */
  paper?: "ivory" | "premium";
  /** An envelope your reader can mail back: First-Class within the U.S., on one side, up to 5 pages. They add the stamp. */
  return_envelope?: boolean;
  /** Keep the letter flat in a large envelope instead of folding it: First-Class and Certified within the U.S. */
  flat?: boolean;
  size?: PostcardSize;
}

/** One content source: exactly one of these. */
export interface DocumentSource {
  text?: string;
  pdf_base64?: string;
  /** A public https link to the same file, fetched once when the draft is made. */
  pdf_url?: string;
}

/** Our drawings for the top of a letter. */
export type LetterPicture = "rose" | "roses" | "iris" | "white-rose" | "birds" | "honeysuckle" | "sunflowers" | "snow";

/** Our paintings for the front of a postcard. */
export type PostcardPainting = "van-gogh-irises" | "redon-flowers" | "hokusai-wave" | "van-gogh-roses" | "morris-birds" | "monet-water-lilies" | "renoir-roses" | "hokusai-fuji" | "dutch-flowers" | "monet-sea" | "van-gogh-cypresses" | "monet-garden";

/** What you leave out comes from the sender: the name, and the address lines. */
export interface Letterhead {
  saved?: true;
  name?: string;
  tagline?: string;
  /** Up to three address lines. */
  lines?: string[];
  phone?: string;
  email?: string;
  web?: string;
  /** Such as "#1a3a8f". */
  color?: string;
  logo_base64?: string;
  logo_url?: string;
  /** The look, `side` when you leave it out. */
  layout?: "band" | "columns" | "signboard" | "side" | "seal" | "initial" | "panel" | "frame" | "bar" | "lines" | "center" | "foot";
  /** The logo already shows the name, so it isn't printed a second time. */
  logo_has_name?: boolean;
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
  /** Sets a letter sent as `text` in book type or in a handwriting. By First-Class within the U.S. it goes on heavy ivory paper with a real
   *  stamp; by Certified or Priority it costs nothing more and prints on our regular paper. Left out, it is a plain business letter. */
  design?: LetterDesign;
  /** A drawing of ours or your own photo above a letter sent as `text`, printed in color on heavy white paper: one page, First-Class within the U.S. */
  picture?: { art?: LetterPicture; photo_base64?: string; photo_url?: string; words?: string };
  /** Your business letterhead over a letter sent as `text`. `{ saved: true }` uses the one saved in your account. */
  letterhead?: Letterhead;
  /** A postcard's front: a picture, a one-page PDF, or one of our paintings (`art`, with up to 40 characters of `words`). */
  front?: DocumentSource & { art?: PostcardPainting; words?: string };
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
  /** What paying by card adds, if anything. */
  payment_processing?: Record<string, unknown>;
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
/** A Certified, Priority or Express piece that is late, or a Certified letter waiting at the post office. */
export interface DeliveryNotice {
  /** `no_recent_scan`: no USPS scan for 5 days (Priority: 3). `not_delivered`: still on its way 7 days after mailing (Priority: 5, Express: 3). */
  reason: "no_recent_scan" | "not_delivered";
  /** One plain paragraph to show the person. */
  message: string;
  mailed_at: string;
  last_scan_at: string | null;
  last_scan_place: string | null;
  /** The day from which USPS takes a Missing Mail search. */
  missing_mail_search_from: string;
}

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
  /** For an AI with a wallet of its own, such as Stripe's Link: it pays for the draft here, if the person it works for told it to mail this. Otherwise
   *  give them `approval_url`. */
  pay_url?: string;
  /** The piece's private page: timeline, tracking, return receipt. Keep it; it is the only way back in without a key. */
  mail_url: string;
  preview_url?: string | null;
  receipt_url?: string | null;
  tracking_number?: string | null;
  payment?: Record<string, unknown> | null;
  cancel_until?: string | null;
  /** The day it goes to USPS, when you gave one. A day USPS is closed moves to the next mailing day. */
  send_date?: string;
  /** The street as it prints on the envelope, when USPS's list shortens its name ("1200 Ptree St NE"). The letter keeps your spelling. */
  envelope_street?: string;
  /** We couldn't fully confirm the recipient's address. On a draft, and in the answer to `send: true`. */
  address_warning?: { code: string; message: string };
  /** The same about the sender's address, where USPS returns what it can't deliver. */
  return_address_warning?: { code: string; message: string };
  /** The pages have color and the letter prints in black and white. The message says what color would cost. */
  color_warning?: { code: string; message: string };
  /** Present when the letter is set in a design, chosen in your request or by the person on its page. */
  design?: LetterDesign;
  /** What stands over the letter: one of our drawings, or "photo" for your own. */
  picture?: LetterPicture | "photo";
  /** Present when the letter prints on your letterhead. */
  letterhead?: true;
  /** The painting on a postcard's front, with the words printed on it. */
  front?: { art: PostcardPainting; words?: string };
  timeline?: TimelineEvent[];
  /** Why USPS couldn't hand it over. Present from the day USPS says so, and once the piece is `returned`. `recipient_moved`: they moved and left no new address. */
  delivery_problem?: { code: "refused" | "unclaimed" | "address_problem" | "recipient_moved"; message: string; at: string };
  /** While a tracked piece is late or waits at the post office: the last scan, and what to do. */
  delivery_notice?: DeliveryNotice;
  /** `unconfirmed`: USPS's list doesn't confirm the recipient's address, and `address_warning` says what to check. */
  address_status?: "deliverable" | "corrected" | "unconfirmed";
  /** true while we haven't been able to check the recipient's address. We check it before anything prints. */
  address_unchecked?: boolean;
  /** true when only the city and ZIP Code could be checked, as at the IRS. Check the street line yourself. */
  street_unchecked?: boolean;
  /** The recipient as you sent it, when the address check changed it. */
  to_as_given?: PostalAddress | null;
  /** Template blanks still in the letter, such as "[Your Name]". They print as they are. */
  unfilled_blanks?: string[];
  /** When it was approved, and how. null on a draft. */
  approval?: { at: string; via: string } | null;
  /** true while it can still be canceled, and the same in a sentence. */
  cancelable?: boolean;
  cancel_summary?: string | null;
  /** One PDF for your files: the letter, both addresses, the payment, every USPS scan and the receipt. */
  record_url?: string;
  /** A page to pass on as proof. It can't pay or cancel, and leaves out your reference. */
  share_url?: string;
  /** Where the addresses go on the paper, for a preview of your own. */
  proof?: { address_layout: { kind: "separate_sheet" | "first_page"; windows: { x_pt: number; y_pt: number; w_pt: number; h_pt: number; page: 0 | 1 }[] }; [key: string]: unknown };
  /** SHA-256 of the PDF we print from. It doesn't change after approval. */
  document_sha256?: string;
  /** When the buyer deleted our copy of the document on its page. `preview_url` answers 404 from then on. The mailing record keeps every date and `document_sha256`. */
  document_deleted_at?: string;
  /** Who prints it. In test mode the printer is simulated and called `fake`. */
  route?: { provider: string; provider_product: string };
  /** Where the draft was made: `api`, `mcp` or our own form (`counter`). */
  drafted_via?: string;
  /** The piece this one was printed again for. */
  reprint_of?: string;
  /** A card payment that didn't go through, a line about it for the person, and what went back to the card. */
  payment_refused?: "refused" | "refunded" | null;
  payment_notice?: string | null;
  refused_payment_cents?: number | null;
  /** true while somebody has this draft's card page open. */
  checkout_pending?: boolean;
  /** true when the card has approved the amount and is charged once the piece goes to print. */
  card_held?: boolean;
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
  /** What this key does, and how the same code mails real letters. */
  next_step: string;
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
  /** For an AI with a wallet of its own, such as Stripe's Link: it pays for the draft here, if the person it works for told it to mail this. Otherwise
   *  give them `approval_url`. */
  pay_url?: string;
  /** What the drafts that can be paid for now cost by card, in US cents. */
  total_cents: number;
  pieces: { id: string; state: string; payable: boolean; card_total_cents: number }[];
}

/** An order `approveOrder` paid for from your balance. */
export interface MailedOrder {
  approved: number;
  total_cents: number;
  /** What the prepaid balance holds now, in US cents. */
  balance_cents: number;
  /** Until then each letter can be canceled, and what it cost goes back to the balance. */
  cancel_until: string | null;
  /** The order's private page, with every letter and its status. */
  order_url: string;
  /** `warning` says what to look at, such as an address USPS doesn't list. The letter goes out unless you cancel it before `cancel_until`. */
  pieces: { id: string; reference: string | null; state: string; total_cents: number; warning: string | null }[];
}

/** Street, city, state and ZIP Code on one line, or in parts. */
type NoticeAddress = string | Pick<PostalAddress, "line1" | "line2" | "city" | "state" | "zip">;

export interface CreateNoticeInput {
  state: "FL" | "CA";
  /** First day of work or first delivery, YYYY-MM-DD. For goods made to order, the day the making began. */
  first_day: string;
  /** Who hired you or ordered from you. sub_subcontractor is for Florida suppliers only. */
  hired_by: "owner" | "contractor" | "subcontractor" | "sub_subcontractor";
  hired_by_name: string;
  site: NoticeAddress;
  /** What you do or deliver there. */
  work: string;
  /** California only, and required there. Estimated total price of your work. */
  price?: string;
  /** In Florida leave both owner fields out to look up the owner by the job's address. */
  owner_name?: string;
  owner_address?: NoticeAddress;
  /** General contractor, when someone else hired you. */
  contractor_name?: string;
  /** Needed in California, and in Florida when a subcontractor hired you. */
  contractor_address?: NoticeAddress;
  /** Florida, hired by the general contractor. Send the contractor a copy too. */
  contractor_copy?: boolean;
  /** Florida, hired by a subcontractor's subcontractor. The subcontractor, if known. */
  subcontractor_name?: string;
  subcontractor_address?: NoticeAddress;
  /** California. Name and address of a worker the company still owes wages, if any. */
  laborer?: string;
  /** California, unless the owner hired you. "yes" needs lender_name and lender_address. */
  lender?: "yes" | "none" | "unknown";
  lender_name?: string;
  lender_address?: NoticeAddress;
  company_name: string;
  company_address: NoticeAddress;
  signer: string;
  signer_title?: string;
  /** Your name or number for the job, up to 40 characters. It isn't printed. */
  reference?: string;
  /** Pay from the prepaid balance and mail every copy in this call. */
  send?: boolean;
  /** The most you'll pay for all copies, only with send: true. */
  max_total_cents?: number;
  /** By default a send waits when we looked up the owner or the job was paid for before. */
  hold_on_warning?: boolean;
  found_via?: string;
}

export interface Notice {
  id: string;
  object: "notice";
  mode: "test" | "live";
  status: "draft" | "print_yourself" | "paid" | "mailed" | "delivered" | "problem" | "canceled";
  state: "FL" | "CA";
  reference: string | null;
  site: string;
  first_day: string;
  /** from_record says where we found the owner. Null when you named them. */
  owner: { name: string; address: string; from_record: string | null } | null;
  recipients: Array<{
    /** Read this copy with getMail. Null when we don't mail it. */
    mail_id: string | null;
    role: string;
    name: string;
    address: string;
    address_as_given?: string;
    state: string | null;
    tracking_number: string | null;
    total_cents: number;
    problem?: string;
  }>;
  /** All copies together, everything included, in US cents. */
  total_cents: number;
  /** Last safe day to approve by 7 PM Eastern, YYYY-MM-DD. */
  order_by: string | null;
  deadline: string | null;
  warnings: Array<{
    code: "owner_from_record" | "already_paid" | "job_address" | "sender_address" | "recipient_address";
    message: string;
  }>;
  /** Null once nothing is left to approve. */
  approval_hash: string | null;
  /** Private page to read, change and pay for the notice. */
  notice_url: string;
  pdf_url: string;
  print_url: string;
  /** One PDF with the notice, tracking numbers and signed receipts. */
  proof_url: string | null;
  cancel_until: string | null;
  created_at: string;
  next_step: string;
}
