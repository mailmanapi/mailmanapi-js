/** The error body the API sends: every error says how to fix the call. */
export interface ApiErrorBody {
  code: string;
  message: string;
  fix?: string;
  field?: string | null;
  reason?: { code: string; fields: string[] };
  retry_after?: number;
  request_id?: string;
  [key: string]: unknown;
}

/**
 * Thrown for any failed call. `code`, `status`, `message`, `fix` and `field` come from the server's error body.
 * A failure with no API error body uses code `http_error` (unexpected reply) or `network_error` (status 0).
 */
export class MailmanAPIError extends Error {
  readonly code: string;
  readonly status: number;
  readonly fix?: string;
  readonly field?: string | null;
  readonly reason?: { code: string; fields: string[] };
  /** Seconds to wait before retrying, on a 429 `rate_limited`. */
  readonly retryAfter?: number;
  /** Give this to support@mailmanapi.com to find the request. */
  readonly requestId?: string;
  readonly body?: unknown;

  constructor(init: {
    code: string; status: number; message: string; fix?: string; field?: string | null;
    reason?: { code: string; fields: string[] }; retryAfter?: number; requestId?: string; body?: unknown; cause?: unknown;
  }) {
    super(init.message, init.cause === undefined ? undefined : { cause: init.cause });
    this.name = "MailmanAPIError";
    this.code = init.code;
    this.status = init.status;
    this.fix = init.fix;
    this.field = init.field;
    this.reason = init.reason;
    this.retryAfter = init.retryAfter;
    this.requestId = init.requestId;
    this.body = init.body;
  }
}
