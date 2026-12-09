import { Agent } from "undici";
import { check, ConsumerFailure } from "./support.mjs";

export const inspectorLimits = Object.freeze({
  requests: 32,
  controlRequests: 64,
  totalRequests: 256,
  requestBytes: 262144,
  responseBytes: 262144,
  headerBytes: 16384,
  outputBytes: 1048576,
  telemetryBytes: 65536,
  pipeBytes: 32768,
  requestMs: 10000,
  processMs: 30000,
});
const revisions = new Set(["2026-07-28", "2025-11-25", "2025-06-18"]);
const methods = new Set(["initialize", "notifications/initialized", "server/discover", "tools/list", "tools/call", "ping"]);
const surfaces = new Map([
  ["/mcp", "resource"],
  ["/.well-known/oauth-protected-resource/mcp", "resource_metadata"],
  ["/.well-known/oauth-authorization-server", "server_metadata"],
]);
const failures = new Set([
  "ECONNREFUSED", "ECONNRESET", "CERT_HAS_EXPIRED", "ERR_TLS_CERT_ALTNAME_INVALID",
  "DEPTH_ZERO_SELF_SIGNED_CERT", "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT", "UND_ERR_RES_EXCEEDED_MAX_SIZE",
]);

function responseHeader(headers, name) {
  const value = headers[name];
  return typeof value === "string" ? value : Array.isArray(value) ? value.join(",") : "";
}

export function inspectorRequest(options, origin) {
  let target;
  try {
    target = new URL(options.origin);
  } catch {
    throw new ConsumerFailure("NETWORK_SCOPE");
  }
  check(target.origin === origin && target.pathname === "/" && !target.search
    && !target.hash && !target.username && !target.password, "NETWORK_SCOPE");
  check(!options.query && !options.upgrade && surfaces.has(options.path), "NETWORK_SCOPE");
  const surface = surfaces.get(options.path);
  check(
    surface === "resource" ? ["GET", "POST", "DELETE"].includes(options.method) : options.method === "GET",
    "NETWORK_SCOPE",
  );
  const headers = options.headers;
  let entries;
  if (Array.isArray(headers) && headers.every(value => typeof value === "string")) {
    check(headers.length % 2 === 0, "NETWORK_SCOPE");
    entries = Array.from({ length: headers.length / 2 }, (_, index) => [headers[index * 2], headers[index * 2 + 1]]);
  } else if (headers?.[Symbol.iterator]) {
    entries = Array.from(headers);
  } else {
    entries = Object.entries(headers ?? {});
  }
  check(entries.every(entry => Array.isArray(entry) && entry.length === 2
    && typeof entry[0] === "string" && typeof entry[1] === "string"), "NETWORK_SCOPE");
  check(entries.reduce((bytes, [key, value]) => bytes + Buffer.byteLength(key + value), 0) <= inspectorLimits.headerBytes, "NETWORK_BOUND");
  const normalized = new Headers(entries);
  const version = normalized.get("mcp-protocol-version");
  const method = normalized.get("mcp-method");
  const contentLength = normalized.get("content-length");
  check(contentLength === null || (/^\d+$/.test(contentLength)
    && Number(contentLength) <= inspectorLimits.requestBytes), "NETWORK_BOUND");
  if (typeof options.body === "string" || Buffer.isBuffer(options.body) || options.body instanceof Uint8Array) {
    check(Buffer.byteLength(options.body) <= inspectorLimits.requestBytes, "NETWORK_BOUND");
  }
  return {
    surface,
    method: options.method,
    rpc: methods.has(method) ? method : "absent_or_other",
    revision: revisions.has(version) ? version : "absent_or_other",
    bearer_present: /^Bearer [^\s]+$/.test(normalized.get("authorization") ?? ""),
    status: null,
    mode: null,
    no_store: false,
    resource_challenge: false,
    session: false,
    request_bytes: 0,
    response_bytes: 0,
    failure: null,
  };
}

function boundedBody(body, rejected, abort) {
  if (body == null || typeof body === "string" || Buffer.isBuffer(body) || body instanceof Uint8Array) return body;
  check(typeof body[Symbol.asyncIterator] === "function" || typeof body[Symbol.iterator] === "function", "NETWORK_BOUND");
  return (async function* () {
    let bytes = 0;
    for await (const chunk of body) {
      const valid = typeof chunk === "string" || chunk instanceof Uint8Array;
      if (valid) bytes += Buffer.byteLength(chunk);
      if (!valid || bytes > inspectorLimits.requestBytes) {
        rejected.budget++;
        const error = new ConsumerFailure("NETWORK_BOUND");
        // Iterator cleanup may wait for fetch cancellation, so abort before unwinding.
        abort(error);
        throw error;
      }
      yield chunk;
    }
  })();
}

export function createInspectorNetwork({ origin, ca }) {
  let base;
  try {
    base = new URL(origin);
  } catch {
    throw new ConsumerFailure("BACKEND_CONTRACT");
  }
  check(
    base.origin === origin && base.protocol === "https:" && base.hostname === "localhost"
      && base.port !== "" && !base.username && !base.password
      && typeof ca === "string" && ca.length <= 16384 && ca.startsWith("-----BEGIN CERTIFICATE-----"),
    "BACKEND_CONTRACT",
  );
  check(process.env.NODE_TLS_REJECT_UNAUTHORIZED !== "0", "NETWORK_SCOPE");
  const rows = [];
  const rejected = { scope: 0, budget: 0 };
  const agent = new Agent({
    connections: 2,
    maxHeaderSize: inspectorLimits.headerBytes,
    maxResponseSize: inspectorLimits.responseBytes,
    headersTimeout: inspectorLimits.requestMs,
    bodyTimeout: inspectorLimits.requestMs,
    connect: {
      ca,
      rejectUnauthorized: true,
      timeout: 2000,
      lookup(hostname, options, callback) {
        if (hostname !== "localhost") callback(new ConsumerFailure("NETWORK_SCOPE"));
        else if (options?.all) callback(null, [{ address: "127.0.0.1", family: 4 }]);
        else callback(null, "127.0.0.1", 4);
      },
    },
  });
  const dispatcher = agent.compose(dispatch => (options, handler) => {
    let row;
    try {
      check(rows.length < inspectorLimits.requests, "NETWORK_BOUND");
      row = inspectorRequest(options, origin);
    } catch (error) {
      if (!(error instanceof ConsumerFailure)) throw error;
      rejected[error.code === "NETWORK_BOUND" ? "budget" : "scope"]++;
      throw error;
    }
    rows.push(row);
    let controller;
    return dispatch({ ...options, body: boundedBody(options.body, rejected, error => controller.abort(error)) }, {
      onRequestStart(value, context) {
        controller = value;
        return handler.onRequestStart?.(value, context);
      },
      onResponseStart(value, status, headers, statusMessage) {
        row.status = status;
        const type = responseHeader(headers, "content-type").split(";")[0];
        row.mode = [202, 204].includes(status) ? "empty"
          : type === "application/json" ? "json" : type === "text/event-stream" ? "sse" : "other";
        row.no_store = responseHeader(headers, "cache-control").includes("no-store");
        row.resource_challenge = responseHeader(headers, "www-authenticate").includes(
          `resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
        );
        row.session = responseHeader(headers, "mcp-session-id") !== "";
        if (status >= 300 && status < 400) {
          rejected.scope++;
          value.abort(new ConsumerFailure("NETWORK_SCOPE"));
          return;
        }
        return handler.onResponseStart?.(value, status, headers, statusMessage);
      },
      onResponseData(value, chunk) {
        row.response_bytes += chunk.byteLength;
        if (row.response_bytes > inspectorLimits.responseBytes) {
          rejected.budget++;
          value.abort(new ConsumerFailure("NETWORK_BOUND"));
          return;
        }
        return handler.onResponseData?.(value, chunk);
      },
      onResponseEnd(value, trailers) {
        return handler.onResponseEnd?.(value, trailers);
      },
      onResponseError(value, error) {
        row.failure = failures.has(error.code) ? error.code
          : error instanceof ConsumerFailure ? error.code : "NETWORK";
        return handler.onResponseError?.(value, error);
      },
      onBodySent(chunk) {
        row.request_bytes += chunk.byteLength ?? Buffer.byteLength(chunk);
        if (row.request_bytes > inspectorLimits.requestBytes) {
          rejected.budget++;
          controller.abort(new ConsumerFailure("NETWORK_BOUND"));
          return;
        }
        return handler.onBodySent?.(chunk);
      },
      onRequestSent() {
        return handler.onRequestSent?.();
      },
      onResponseStarted() {
        return handler.onResponseStarted?.();
      },
    });
  });
  return { dispatcher, receipt: () => ({ requests: rows, rejected }), close: () => agent.close() };
}
