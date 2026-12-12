// Live check of `mailmanapi mcp` against production: initialize, tools/list, then a quote_mail call (creates nothing).
// Usage: node scripts/live-bridge-check.mjs [command...]   (default: node dist/cli.js)
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

const [cmd, ...args] = process.argv.length > 2 ? process.argv.slice(2) : [process.execPath, "dist/cli.js"];
const child = spawn(cmd, [...args, "mcp"], { stdio: ["pipe", "pipe", "inherit"] });
const pending = new Map();
let nonJson = 0;
createInterface({ input: child.stdout }).on("line", line => {
  let m;
  try { m = JSON.parse(line); } catch { nonJson++; return; }
  pending.get(m.id)?.(m);
});
const call = (id, method, params) => new Promise(resolve => {
  pending.set(id, resolve);
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
});

const init = await call(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {},
  clientInfo: { name: "mailmanapi-js-live-check", version: "0" } });
console.log("initialize:", init.result?.serverInfo?.name, init.result?.protocolVersion);
child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
const list = await call(2, "tools/list", {});
console.log("tools:", list.result?.tools?.map(t => t.name).join(", "));
const quote = await call(3, "tools/call", { name: "quote_mail",
  arguments: { product: "letter", service: "certified_err", pages: 1 } });
const sc = quote.result?.structuredContent;
console.log("quote_mail:", sc ? `total_cents=${sc.total_cents}` : JSON.stringify(quote).slice(0, 300));
console.log("non-JSON stdout lines:", nonJson);
child.stdin.end();
child.on("close", code => { console.log("exit:", code); process.exit(init.result && list.result && quote.result && !nonJson ? 0 : 1); });
