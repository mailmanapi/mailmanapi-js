export { MailmanAPI, DEFAULT_BASE_URL, USER_AGENT, newIdempotencyKey, parseMailRef } from "./client.js";
export type { ClientOptions, CreateMailOptions, Balance } from "./client.js";
export { MailmanAPIError } from "./errors.js";
export type { ApiErrorBody, UnsentDraft } from "./errors.js";
export { runBridge, parseSse, DEFAULT_MCP_URL, BRIDGE_USER_AGENT } from "./bridge.js";
export type { BridgeOptions } from "./bridge.js";
export { VERSION } from "./version.js";
export type * from "./types.js";
