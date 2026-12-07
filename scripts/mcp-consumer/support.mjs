import { Agent, fetch } from "undici";
import {
  Client,
  OAuthClientFlowError,
  OAuthError,
  OAuthErrorCode,
  PROTOCOL_VERSION_META_KEY,
  ProtocolError,
  RegistrationRejectedError,
  SdkError,
  SdkHttpError,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/client/validators/ajv";

const failures = new Set([
  "NODE_VERSION", "BACKEND_CONTRACT", "NETWORK_SCOPE", "NETWORK_BOUND",
  "OAUTH_STATE", "OAUTH_ISSUER", "OAUTH_PROVIDER", "CALLBACK",
  "SCHEMA", "PROTOCOL", "AUTHORIZATION", "PRIVACY", "DISCOVERY",
  "PAGINATION", "READ", "UNEXPECTED",
]);
const phases = new Set([
  "bootstrap", "oauth", "oauth-discovery", "oauth-login", "oauth-mfa",
  "oauth-authorize", "oauth-bind", "oauth-decision", "oauth-callback", "oauth-exchange",
  "modern", "legacy", "isolation", "identity", "cursor", "browser-auth", "refresh",
  "old-access", "rotated-read", "revocation", "surviving-read", "privacy", "cleanup",
  "inspector-anonymous", "inspector-legacy-list", "inspector-modern-list",
  "inspector-read", "inspector-tool-error", "inspector-revoked",
]);
const revisions = new Set(["2026-07-28", "2025-11-25", "2025-06-18"]);
const methods = new Set([
  "initialize", "notifications/initialized", "server/discover",
  "tools/list", "tools/call", "ping", "notifications/cancelled",
]);
const protocolCodes = new Set([-32700, -32600, -32601, -32602, -32603, -32020, -32021, -32022]);
const oauthCodes = new Set(Object.values(OAuthErrorCode));
const networkCodes = new Set([
  "ECONNREFUSED", "ENOTFOUND", "CERT_HAS_EXPIRED", "ERR_TLS_CERT_ALTNAME_INVALID",
  "DEPTH_ZERO_SELF_SIGNED_CERT", "UND_ERR_CONNECT_TIMEOUT", "ERR_INVALID_ARG_TYPE",
]);

export class ConsumerFailure extends Error {
  constructor(code) {
    super("Independent MCP consumer qualification failed.");
    this.code = failures.has(code) ? code : "UNEXPECTED";
  }
}

export function check(condition, code) {
  if (!condition) throw new ConsumerFailure(code);
}

export function checkRuntime() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  check(major > 22 || (major === 22 && minor >= 19), "NODE_VERSION");
  check(process.env.NODE_TLS_REJECT_UNAUTHORIZED !== "0", "NETWORK_SCOPE");
}

export function consumerOptions(argv, environment) {
  check(
    environment.FORMY_MCP_LIVE_E2E === "1" && argv.length === 1
      && /^--qualified-wiring=[a-f0-9]{40}$/.test(argv[0]),
    "BACKEND_CONTRACT",
  );
  check(
    ["DEBUG", "NODE_DEBUG", "NODE_DEBUG_NATIVE", "NODE_OPTIONS", "NODE_EXTRA_CA_CERTS", "SSLKEYLOGFILE", "PWDEBUG"]
      .every(key => environment[key] === undefined || environment[key] === ""),
    "NETWORK_SCOPE",
  );
  return { qualifiedWiringSha: argv[0].slice("--qualified-wiring=".length) };
}

export function privateFailure(error, phase) {
  const result = {
    ok: false,
    phase: phases.has(phase) ? phase : "bootstrap",
    failure: error instanceof ConsumerFailure && failures.has(error.code) ? error.code : "UNEXPECTED",
  };
  if (error instanceof ProtocolError) {
    result.failure = "PROTOCOL";
    if (protocolCodes.has(error.code)) result.protocol_code = error.code;
  } else if (error instanceof SdkHttpError) {
    result.failure = "HTTP";
    const status = error.data?.status;
    if (Number.isInteger(status) && status >= 100 && status <= 599) result.status = status;
  } else if (error instanceof SdkError) {
    result.failure = "SDK";
  } else if (error instanceof RegistrationRejectedError) {
    result.failure = "REGISTRATION";
    if (Number.isInteger(error.status) && error.status >= 100 && error.status <= 599) result.status = error.status;
    if (typeof error.body === "string" && Buffer.byteLength(error.body) <= 8192) {
      try {
        const body = JSON.parse(error.body);
        if (oauthCodes.has(body?.error)) result.oauth_code = body.error;
      } catch {
        result.registration_body_json = false;
      }
    }
  } else if (error instanceof OAuthError) {
    result.failure = "OAUTH";
    if (oauthCodes.has(error.code)) result.oauth_code = error.code;
  } else if (error instanceof OAuthClientFlowError) {
    result.failure = "OAUTH_FLOW";
  } else if (error instanceof TypeError) {
    result.failure = "TYPE";
    if (networkCodes.has(error.cause?.code)) result.network_code = error.cause.code;
  } else if (error instanceof SyntaxError) {
    result.failure = "JSON";
  }
  return result;
}

export function createPinnedHttp({ origin, ca }) {
  let base;
  try {
    base = new URL(origin);
  } catch {
    throw new ConsumerFailure("BACKEND_CONTRACT");
  }
  check(
    base.protocol === "https:" && base.origin === origin && base.port !== ""
      && base.hostname === "localhost" && !base.username && !base.password
      && typeof ca === "string" && ca.length <= 16384
      && ca.startsWith("-----BEGIN CERTIFICATE-----"),
    "BACKEND_CONTRACT",
  );
  check(process.env.NODE_TLS_REJECT_UNAUTHORIZED !== "0", "NETWORK_SCOPE");
  const dispatcher = new Agent({
    connections: 2,
    maxHeaderSize: 16384,
    maxResponseSize: 262144,
    connect: {
      ca,
      rejectUnauthorized: true,
      timeout: 2000,
      lookup(hostname, options, callback) {
        if (hostname !== base.hostname) {
          callback(new ConsumerFailure("NETWORK_SCOPE"));
        } else if (options?.all) {
          callback(null, [{ address: "127.0.0.1", family: 4 }]);
        } else {
          callback(null, "127.0.0.1", 4);
        }
      },
    },
  });
  const observations = [];
  const controlObservations = [];
  let requests = 0;
  const scopedFetch = async (input, init = {}) => {
    const inputUrl = typeof input === "string" || input instanceof URL ? String(input) : input.url;
    let url;
    try {
      url = new URL(inputUrl);
    } catch {
      throw new ConsumerFailure("NETWORK_SCOPE");
    }
    check(url.origin === origin && !url.username && !url.password && !url.hash, "NETWORK_SCOPE");
    check(++requests <= 512, "NETWORK_BOUND");
    check(typeof input !== "object" || input.body == null || init.body !== undefined, "NETWORK_BOUND");
    check(
      init.body === undefined || typeof init.body === "string" || init.body instanceof URLSearchParams,
      "NETWORK_BOUND",
    );
    check(init.body === undefined || Buffer.byteLength(String(init.body)) <= 262144, "NETWORK_BOUND");
    const headers = new Headers(init.headers ?? (typeof input === "object" ? input.headers : undefined));
    headers.set("User-Agent", "Formy-independent-MCP-qualification/1");
    const response = await fetch(input, {
      ...init,
      headers,
      dispatcher,
      credentials: "omit",
      redirect: "manual",
      signal: init.signal
        ? AbortSignal.any([init.signal, AbortSignal.timeout(10000)])
        : AbortSignal.timeout(10000),
    });
    const method = init.method ?? (typeof input === "object" ? input.method : undefined) ?? "GET";
    const noStore = response.headers.get("cache-control")?.includes("no-store") === true;
    if (url.pathname === "/mcp") {
      let message;
      if (typeof init.body === "string") {
        try {
          message = JSON.parse(init.body);
        } catch {
          throw new ConsumerFailure("PROTOCOL");
        }
      }
      const contentType = response.headers.get("content-type")?.split(";")[0];
      const version = headers.get("mcp-protocol-version");
      const envelopeVersion = message?.params?._meta?.[PROTOCOL_VERSION_META_KEY];
      observations.push({
        method: ["GET", "POST", "DELETE", "HEAD"].includes(method) ? method : "other",
        rpc: methods.has(message?.method) ? message.method : "other",
        version: revisions.has(version) ? version : "absent_or_other",
        status: response.status,
        mode: [202, 204].includes(response.status) ? "empty" : contentType === "application/json" ? "json"
          : contentType === "text/event-stream" ? "sse" : "other",
        no_store: noStore,
        session: response.headers.has("mcp-session-id"),
        resource_challenge: response.headers.get("www-authenticate")?.includes(
          `resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
        ) === true,
        envelope_matches_header: envelopeVersion === version,
        method_matches_header: message?.method === headers.get("mcp-method"),
        tool_name_matches_header: message?.params?.name === headers.get("mcp-name"),
      });
    } else {
      const surface = new Map([
        ["/.well-known/oauth-protected-resource/mcp", "resource_metadata"],
        ["/.well-known/oauth-authorization-server", "server_metadata"],
        ["/mcp/oauth/register", "registration"],
        ["/mcp/oauth/authorize", "authorization"],
        ["/mcp/oauth/token", "token"],
        ["/api/login", "login"],
        ["/api/auth/two-factor/verify", "mfa"],
      ]).get(url.pathname) ?? (/^\/mcp\/consent-requests\/[a-f0-9-]{36}\/(bind|decision)$/.test(url.pathname)
        ? "consent" : /^\/mcp\/connections\/[a-f0-9-]{36}$/.test(url.pathname) ? "connection" : "other");
      const resources = surface === "token" && init.body !== undefined
        ? new URLSearchParams(init.body).getAll("resource") : [];
      controlObservations.push({
        surface, status: response.status, no_store: noStore,
        method: ["GET", "POST", "DELETE", "HEAD"].includes(method) ? method : "other",
        resource_parameter_matches: resources.length === 1 && resources[0] === `${origin}/mcp`,
      });
    }
    return response;
  };
  return {
    fetch: scopedFetch,
    observations,
    controlObservations,
    requestCount: () => requests,
    close: () => dispatcher.close(),
  };
}

export function createSdk({ origin, http, token, revision, partition }) {
  check(revisions.has(revision) && typeof partition === "string" && partition.length <= 128, "PROTOCOL");
  const modern = revision === "2026-07-28";
  const client = new Client(
    { name: "Formy independent qualification", version: "1.0.0" },
    {
      capabilities: {},
      supportedProtocolVersions: [revision],
      versionNegotiation: {
        mode: modern ? { pin: revision } : "legacy",
        probe: { timeoutMs: 10000, maxRetries: 0 },
      },
      listMaxPages: 16,
      defaultCacheTtlMs: 0,
      cachePartition: partition,
      inputRequired: { autoFulfill: false },
      jsonSchemaValidator: new AjvJsonSchemaValidator(),
    },
  );
  const transport = new StreamableHTTPClientTransport(new URL("/mcp", origin), {
    fetch: http.fetch,
    authProvider: { token },
    onInsufficientScope: "throw",
    maxStepUpRetries: 0,
    reconnectionOptions: {
      maxReconnectionDelay: 1000,
      initialReconnectionDelay: 1000,
      reconnectionDelayGrowFactor: 1,
      maxRetries: 0,
    },
  });
  return { client, transport };
}

export function validateStructured(tool, value) {
  check(tool && typeof tool.outputSchema === "object" && tool.outputSchema !== null, "SCHEMA");
  const validate = new AjvJsonSchemaValidator().getValidator(tool.outputSchema);
  check(validate(value).valid, "SCHEMA");
  return validate;
}
