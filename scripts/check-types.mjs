// Names the fields the live API documents that src/types.ts doesn't have. Run before a release: node scripts/check-types.mjs
import { readFileSync } from "node:fs";
const PAIRS = { Notice: "Notice", Mailpiece: "Mailpiece", Quote: "Quote", Webhook: "Webhook", WebhookDelivery: "WebhookDelivery", AddressCheck: "AddressCheck", AddressCheckList: "AddressCheckList", DeliveryNotice: "DeliveryNotice", CreateMailRequest: "CreateMail" };
const src = readFileSync(new URL("../src/types.ts", import.meta.url), "utf8");
const spec = await (await fetch(process.env.OPENAPI_URL ?? "https://mailmanapi.com/openapi.json")).json();
let missing = 0;
for (const [type, schema] of Object.entries(PAIRS)) {
  const body = src.match(new RegExp(`export interface ${type}(?: extends \\w+)? \\{\\n([\\s\\S]*?)\\n\\}`))?.[1] ?? "";
  const ours = new Set([...body.matchAll(/^  (\w+)\??:/gm)].map(m => m[1]));
  const s = spec.components.schemas[schema];
  const props = Object.assign({}, s?.properties, ...(s?.allOf ?? []).map(p => p.properties));
  const gone = Object.keys(props).filter(k => !ours.has(k));
  if (!Object.keys(props).length) { console.log(`${type}: no fields found in the API's ${schema}`); missing++; }
  if (gone.length) { console.log(`${type} lacks: ${gone.join(", ")}`); missing += gone.length; }
}
// What can be asked for inside a letter: only the outer fields were compared until 2027-01-01, and seven of these were missing.
for (const [type, field] of [["MailOptions", "options"], ["MailDocument", "document"]]) {
  const body = src.match(new RegExp(`export interface ${type}(?: extends \\w+)? \\{\\n([\\s\\S]*?)\\n\\}`))?.[1] ?? "";
  const ours = new Set([...(body + (type === "MailDocument" ? "\n" + src.match(/export interface DocumentSource \{\n([\s\S]*?)\n\}/)[1] : "")).matchAll(/^  (\w+)\??:/gm)].map(m => m[1]));
  const gone = Object.keys(spec.components.schemas.CreateMail.properties[field].properties).filter(k => !ours.has(k));
  if (gone.length) { console.log(`${type} lacks: ${gone.join(", ")}`); missing += gone.length; }
}
if (missing) process.exit(1);
console.log("Every documented field has a type.");
