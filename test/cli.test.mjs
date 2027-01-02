import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { mockServer } from "./helpers.mjs";

const CLI = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const run = args => new Promise(resolve => {
  const child = spawn(process.execPath, [CLI, ...args], { env: { ...process.env, MAILMANAPI_KEY: "" }, stdio: ["ignore", "ignore", "pipe"] });
  let err = "";
  child.stderr.on("data", d => { err += d; });
  child.on("close", code => resolve({ code, err }));
});

test("send --design and --paper reach the API, and a quote knows the paper", async () => {
  const srv = await mockServer(() => ({ status: 201, body: { id: "mp_x", state: "draft", approval_url: "https://x.test/a", mail_url: "https://x.test/m", quote: { total_cents: 299, line_items: [] }, total_cents: 299, line_items: [] } }));
  const who = ["--to", "R. Okafor, 700 Poplar St, Macon, GA 31201", "--from", "Sam Rivera, 206 Washington St SW, Atlanta, GA 30334", "--base-url", srv.url];
  const { err } = await run(["send", "--service", "first_class", "--text", "Dear R.,\n\nThank you.", "--design", "handwritten", "--paper", "ivory", ...who]);
  assert.ok(srv.requests.length, err);
  const sent = srv.requests.at(-1).body;
  assert.equal((typeof sent === "string" ? JSON.parse(sent) : sent).document.design, "handwritten");
  assert.deepEqual((typeof sent === "string" ? JSON.parse(sent) : sent).options, { paper: "ivory" });
  await run(["quote", "--service", "first_class", "--pages", "2", "--paper", "premium", "--base-url", srv.url]);
  const asked = srv.requests.at(-1).body;
  assert.deepEqual((typeof asked === "string" ? JSON.parse(asked) : asked).options, { paper: "premium" });
  srv.close?.();
});

test("send --file: a page of HTML goes as html, words as text, a PDF as a PDF", async () => {
  const srv = await mockServer(() => ({ status: 201, body: { id: "mp_x", state: "draft", approval_url: "https://x.test/a", mail_url: "https://x.test/m", quote: { total_cents: 167, line_items: [] } } }));
  const dir = mkdtempSync(join(tmpdir(), "mailmanapi-cli-"));
  const send = async (name, content) => {
    writeFileSync(join(dir, name), content);
    const from = srv.requests.length;
    const { err } = await run(["send", "--service", "first_class", "--to", "R. Okafor, 700 Poplar St, Macon, GA 31201",
      "--from", "Sam Rivera, 206 Washington St SW, Atlanta, GA 30334", "--file", join(dir, name), "--base-url", srv.url]);
    assert.ok(srv.requests.length > from, err);
    return srv.requests.find((r, i) => i >= from && r.method === "POST" && r.url.startsWith("/v1/mail")).body.document;
  };
  try {
    const page = "<p>Dear R. Okafor,</p>";
    assert.deepEqual(await send("letter.html", page), { html: page });
    assert.deepEqual(await send("letter", "\n<!DOCTYPE html><p>Hi</p>"), { html: "\n<!DOCTYPE html><p>Hi</p>" });
    assert.deepEqual(await send("letter.txt", "Dear R. Okafor,\n\nx < y"), { text: "Dear R. Okafor,\n\nx < y" });
    assert.deepEqual(await send("Letter.docx", "PK"), { docx_base64: Buffer.from("PK").toString("base64") });
    assert.deepEqual(await send("letter.pdf", "%PDF-1.4"), { pdf_base64: Buffer.from("%PDF-1.4").toString("base64") });
  } finally { await srv.close(); }
});
