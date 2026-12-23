import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { PassThrough } from "node:stream";
import { runBridge as bridge } from "mailmanapi/bridge";
import { parseSse } from "../dist/index.js";
import { mockServer } from "./helpers.mjs";

const CLI = fileURLToPath(new URL("../dist/cli.js", import.meta.url));

/** Runs `mailmanapi mcp --url URL`, writes the lines, closes stdin and returns stdout lines and stderr. */
function runBridge(url, lines, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, "mcp", "--url", url], {
      env: { ...process.env, MAILMANAPI_KEY: "", ...env }, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    child.stdout.on("data", d => { out += d; });
    child.stderr.on("data", d => { err += d; });
    child.on("error", reject);
    child.on("close", code => resolve({ code, out: out.split("\n").filter(Boolean), err }));
    for (const l of lines) child.stdin.write(l + "\n");
    child.stdin.end();
  });
}

// The initialize exactly as a client sent it, odd spacing included, to prove it is forwarded unchanged.
const INIT = '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"Claude Desktop","version":"9.9"}}}';

test("bridge: SSE and JSON answers, session id, protocol version, notifications, unchanged initialize", async () => {
  const srv = await mockServer(r => {
    const m = r.body ?? {};
    if (m.method === "initialize") return { headers: { "content-type": "text/event-stream", "mcp-session-id": "sess-1" },
      body: `event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "mock" } } })}\n\n` };
    if (m.method === "notifications/initialized") return { status: 202 };
    if (m.method === "tools/list") return { body: { jsonrpc: "2.0", id: m.id, result: { tools: [{ name: "quote_mail" }] } } };
    if (m.method === "tools/call") {
      // Two events, one split over two data lines, with a comment and an event that isn't for us.
      const progress = { jsonrpc: "2.0", method: "notifications/progress", params: { progress: 1 } };
      const result = JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text: "line1\nline2" }] } });
      return { headers: { "content-type": "text/event-stream" },
        body: `: keepalive\n\ndata: ${JSON.stringify(progress)}\n\nid: 7\nevent: message\ndata: ${result.slice(0, 17)}\ndata: ${result.slice(17)}\n\n` };
    }
  });
  try {
    const { code, out, err } = await runBridge(srv.url, [
      INIT,
      '{"jsonrpc":"2.0","method":"notifications/initialized"}',
      '{"jsonrpc":"2.0","id":2,"method":"tools/list"}',
      '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"quote_mail","arguments":{}}}',
    ]);
    assert.equal(code, 0, err);
    const msgs = out.map(l => JSON.parse(l)); // every stdout line is one JSON-RPC message
    assert.equal(msgs.length, 4);
    assert.equal(msgs.find(m => m.id === 1).result.serverInfo.name, "mock");
    assert.equal(msgs.find(m => m.id === 2).result.tools[0].name, "quote_mail");
    assert.equal(msgs.find(m => m.method === "notifications/progress").params.progress, 1);
    assert.equal(msgs.find(m => m.id === 3).result.content[0].text, "line1\nline2");

    const posts = srv.requests.filter(r => r.method === "POST");
    assert.equal(posts[0].raw, INIT);
    assert.equal(posts[0].headers["mcp-session-id"], undefined);
    assert.match(posts[0].headers.accept, /application\/json/);
    assert.match(posts[0].headers.accept, /text\/event-stream/);
    assert.match(posts[0].headers["user-agent"], /^mailman-sdk-mcp\/\d+\.\d+\.\d+$/);
    assert.equal(posts[0].headers.authorization, undefined);
    for (const p of posts.slice(1)) {
      assert.equal(p.headers["mcp-session-id"], "sess-1");
      assert.equal(p.headers["mcp-protocol-version"], "2025-06-18");
    }
    // The session is closed when stdin ends.
    assert.ok(srv.requests.some(r => r.method === "DELETE" && r.headers["mcp-session-id"] === "sess-1"));
  } finally { await srv.close(); }
});

test("bridge: Bearer from MAILMANAPI_KEY, bad stdin line, HTTP error with no JSON-RPC body", async () => {
  const srv = await mockServer(r => r.body?.method === "tools/list"
    ? { status: 500, headers: { "content-type": "text/plain" }, body: "boom" }
    : { body: { jsonrpc: "2.0", id: r.body.id, result: {} } });
  try {
    const { out, err } = await runBridge(srv.url, ["not json", INIT, '{"jsonrpc":"2.0","id":"x","method":"tools/list"}'],
      { MAILMANAPI_KEY: "mm_test_example" });
    const msgs = out.map(l => JSON.parse(l));
    assert.equal(msgs.find(m => m.id === null).error.code, -32700);
    const failed = msgs.find(m => m.id === "x");
    assert.equal(failed.error.code, -32000);
    assert.match(failed.error.message, /HTTP 500/);
    assert.match(err, /HTTP 500/); // diagnostics on stderr, never stdout
    for (const r of srv.requests) assert.equal(r.headers.authorization, "Bearer mm_test_example");
  } finally { await srv.close(); }
});

test("parseSse joins multi-line data and skips comments", () => {
  assert.deepEqual(parseSse(": hi\n\nevent: message\ndata: a\ndata: b\n\ndata:c"), ["a\nb", "c"]);
});

test("bridge: an unexpanded ${MAILMANAPI_KEY} left by an installer counts as no key", async () => {
  const srv = await mockServer(r => ({ body: { jsonrpc: "2.0", id: r.body?.id, result: {} } }));
  try {
    const list = '{"jsonrpc":"2.0","id":1,"method":"tools/list"}';
    await runBridge(srv.url, [list], { MAILMANAPI_KEY: "${MAILMANAPI_KEY}" });
    await runBridge(srv.url, [list], { MAILMANAPI_KEY: " mm_test_example " });
    const auth = srv.requests.filter(r => r.method === "POST").map(r => r.headers.authorization);
    assert.deepEqual(auth, [undefined, "Bearer mm_test_example"]);
  } finally { await srv.close(); }
});

test("bridge: another package can start it and add its own name", async () => {
  const srv = await mockServer(r => ({ body: { jsonrpc: "2.0", id: r.body.id, result: {} } }));
  const input = new PassThrough(), output = new PassThrough();
  let out = "";
  output.on("data", d => { out += d; });
  try {
    input.end(INIT + "\n");
    await bridge({ url: srv.url, input, output, client: "acme-mail/1.2.0" });
    assert.equal(JSON.parse(out).id, 1);
    assert.match(srv.requests[0].headers["user-agent"], /^mailman-sdk-mcp\/[\d.]+ acme-mail\/1\.2\.0$/);
  } finally { await srv.close(); }
});
