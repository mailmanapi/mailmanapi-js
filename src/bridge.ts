// A stdio-to-HTTP bridge for MCP clients that only speak stdio. It reads newline-delimited JSON-RPC on stdin, POSTs
// each message unchanged to the Streamable HTTP endpoint, and writes every JSON-RPC message that comes back to stdout,
// one per line. stdout carries protocol messages only; anything for people goes to stderr.
import { createInterface } from "node:readline";
import { keyFromEnv } from "./client.js";
import { VERSION } from "./version.js";

export const DEFAULT_MCP_URL = "https://mailmanapi.com/mcp";
export const BRIDGE_USER_AGENT = `mailman-sdk-mcp/${VERSION}`;

export interface BridgeOptions {
  /** The MCP endpoint. Default https://mailmanapi.com/mcp (also /mcp/claude and /mcp/chatgpt). */
  url?: string;
  /** Sent as `Authorization: Bearer`. Defaults to MAILMANAPI_KEY. Without one, drafts go through an approval link. */
  apiKey?: string;
  /** Your package's name and version, such as "acme-mail/1.2.0", if it wraps this bridge. Added to the User-Agent. */
  client?: string;
  /** A Node stream, such as process.stdin. Written out, so a project without @types/node compiles. */
  input?: { on(event: string, listener: (...args: any[]) => void): unknown };
  /** A Node stream, such as process.stdout. */
  output?: { write(text: string): unknown };
  /** Where diagnostics go. Default stderr. */
  log?: (line: string) => void;
  verbose?: boolean;
  /** Per-request timeout in milliseconds. Default 120000. */
  timeoutMs?: number;
  fetch?: typeof fetch;
}

type JsonRpc = { jsonrpc?: string; id?: string | number | null; method?: string; result?: { protocolVersion?: unknown } };

/** Splits an SSE body into the data of each event. */
export function parseSse(text: string): string[] {
  const events: string[] = [];
  let data: string[] = [];
  for (const raw of text.split(/\r\n|\r|\n/)) {
    if (raw === "") {
      if (data.length) events.push(data.join("\n"));
      data = [];
      continue;
    }
    if (raw.startsWith(":")) continue;
    const colon = raw.indexOf(":");
    const field = colon === -1 ? raw : raw.slice(0, colon);
    let value = colon === -1 ? "" : raw.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "data") data.push(value);
  }
  if (data.length) events.push(data.join("\n"));
  return events;
}

/** Runs the bridge until stdin closes and every request in flight has answered. */
export async function runBridge(options: BridgeOptions = {}): Promise<void> {
  const url = options.url ?? DEFAULT_MCP_URL;
  const apiKey = options.apiKey ?? keyFromEnv(process.env.MAILMANAPI_KEY);
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  const log = options.log ?? ((line: string) => process.stderr.write(`mailmanapi mcp: ${line}\n`));
  const timeoutMs = options.timeoutMs ?? 120_000;
  const fetchImpl = options.fetch ?? globalThis.fetch;

  let sessionId: string | undefined;
  let protocolVersion: string | undefined;
  // Messages after an initialize wait for its answer, so they carry the session id and protocol version it sets.
  let initialized: Promise<void> = Promise.resolve();
  const inFlight = new Set<Promise<void>>();

  const write = (message: unknown) => { output.write(JSON.stringify(message) + "\n"); };
  const rpcError = (id: JsonRpc["id"], code: number, message: string, data?: unknown) =>
    write({ jsonrpc: "2.0", id: id ?? null, error: { code, message, ...(data === undefined ? {} : { data }) } });

  if (options.verbose) log(`bridging stdio to ${url}${apiKey ? " with an API key" : ""}`);

  async function forward(line: string, message: JsonRpc | JsonRpc[]): Promise<void> {
    const requests = (Array.isArray(message) ? message : [message]).filter(m => m && m.method && m.id !== undefined);
    const isInit = requests.some(m => m.method === "initialize");
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "User-Agent": options.client ? `${BRIDGE_USER_AGENT} ${options.client}` : BRIDGE_USER_AGENT,
    };
    if (sessionId) headers["Mcp-Session-Id"] = sessionId;
    if (protocolVersion && !isInit) headers["MCP-Protocol-Version"] = protocolVersion;
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    let res: Response;
    try {
      res = await fetchImpl(url, { method: "POST", headers, body: line, signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      log(`request failed: ${(err as Error)?.message ?? err}`);
      for (const m of requests) rpcError(m.id, -32000, `Could not reach ${url}: ${(err as Error)?.message ?? err}`);
      return;
    }

    const newSession = res.headers.get("mcp-session-id");
    if (newSession) sessionId = newSession;
    if (res.status === 404 && sessionId && !newSession) sessionId = undefined; // the server ended the session

    const type = res.headers.get("content-type") ?? "";
    const text = res.status === 202 || res.status === 204 ? "" : await res.text();
    const bodies = type.includes("text/event-stream") ? parseSse(text) : text.trim() ? [text] : [];

    const answered = new Set<unknown>();
    for (const body of bodies) {
      let parsed: unknown;
      try { parsed = JSON.parse(body); } catch { log(`ignored a non-JSON reply: ${body.slice(0, 200)}`); continue; }
      for (const m of (Array.isArray(parsed) ? parsed : [parsed]) as JsonRpc[]) {
        if (!m || typeof m !== "object" || m.jsonrpc !== "2.0") continue;
        if ("id" in m && (m.result !== undefined || "error" in m)) answered.add(m.id);
        if (typeof m.result?.protocolVersion === "string" && requests.some(r => r.method === "initialize" && r.id === m.id)) {
          protocolVersion = m.result.protocolVersion;
        }
        write(m);
      }
    }
    // A request the server didn't answer still gets an answer, so the client isn't left waiting.
    for (const m of requests) {
      if (answered.has(m.id)) continue;
      const detail = text.trim().slice(0, 500);
      if (options.verbose || !res.ok) log(`HTTP ${res.status} for ${m.method}: ${detail}`);
      rpcError(m.id, -32000, `MCP server answered HTTP ${res.status} with no JSON-RPC response.`, detail || undefined);
    }
  }

  const lines = createInterface({ input: input as NodeJS.ReadableStream, crlfDelay: Infinity });
  for await (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    let message: JsonRpc | JsonRpc[];
    try { message = JSON.parse(line); } catch { rpcError(null, -32700, "Parse error: each stdin line must be one JSON-RPC message."); continue; }
    const isInit = (Array.isArray(message) ? message : [message]).some(m => m?.method === "initialize");
    const before = initialized;
    const task = before.then(() => forward(line, message)).catch(err => log(`bridge error: ${err?.stack ?? err}`));
    if (isInit) initialized = task;
    inFlight.add(task);
    task.finally(() => inFlight.delete(task));
  }
  await Promise.all([...inFlight]);

  if (sessionId) {
    // Ending a session is a courtesy; a failure here changes nothing.
    await fetchImpl(url, { method: "DELETE", headers: { "Mcp-Session-Id": sessionId, "User-Agent": BRIDGE_USER_AGENT },
      signal: AbortSignal.timeout(5000) }).catch(() => undefined);
  }
}
