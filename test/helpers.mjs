import { createServer } from "node:http";

/** A local server that records each request and answers with handler(req, body) => { status, headers, body }. */
export async function mockServer(handler) {
  const requests = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString("utf8");
    const entry = { method: req.method, url: req.url, headers: req.headers, raw, body: raw ? safeJson(raw) : undefined };
    requests.push(entry);
    const reply = (await handler(entry)) ?? { status: 404, body: { error: { code: "not_found", message: "no route", fix: "", field: null } } };
    const headers = { ...(reply.headers ?? {}) };
    let payload = reply.body;
    if (payload !== undefined && typeof payload !== "string") {
      payload = JSON.stringify(payload);
      headers["content-type"] ??= "application/json";
    }
    res.writeHead(reply.status ?? 200, headers);
    res.end(payload ?? "");
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}`;
  return { url, requests, close: () => new Promise(r => server.close(r)) };
}

function safeJson(text) {
  try { return JSON.parse(text); } catch { return undefined; }
}
