import { spawn } from "node:child_process";
import { mkdir, readdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { processEnvironment } from "../mcp-live/support.mjs";
import { inspectorLimits } from "./inspector-network.mjs";
import { check, ConsumerFailure } from "./support.mjs";

const packageRoot = fileURLToPath(new URL("./", import.meta.url));
const inspectorRoot = join(packageRoot, "node_modules/@modelcontextprotocol/inspector");
const entrypoint = join(inspectorRoot, "clients/launcher/build/index.js");
const preload = fileURLToPath(new URL("./inspector-preload.mjs", import.meta.url));
const cases = new Set(["anonymous", "legacy-list", "modern-list", "read", "tool-error", "revoked"]);
const rules = new Set(["boolean-schema", "type-union", "untyped-schema", "remote-ref"]);
const errorCodes = new Set(["auth_required", "tool_is_error", "schema_unportable", "error", "unreachable"]);
const networkFailures = new Set([
  "ECONNREFUSED", "ECONNRESET", "CERT_HAS_EXPIRED", "ERR_TLS_CERT_ALTNAME_INVALID",
  "DEPTH_ZERO_SELF_SIGNED_CERT", "SELF_SIGNED_CERT_IN_CHAIN", "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_RES_EXCEEDED_MAX_SIZE", "NETWORK", "NETWORK_SCOPE", "NETWORK_BOUND",
]);

export function assertInspectorPackage() {
  const manifest = JSON.parse(readFileSync(join(inspectorRoot, "package.json"), "utf8"));
  check(manifest.version === "2.7.0"
    && manifest.bin?.["mcp-inspector"] === "./clients/launcher/build/index.js", "BACKEND_CONTRACT");
}

export function inspectorInvocation({ origin, home, token, mode, method, tool, invalidInput = false }) {
  check(["legacy", "modern"].includes(mode) && ["tools/list", "tools/call"].includes(method), "PROTOCOL");
  check(typeof home === "string" && home.startsWith("/") && home.length <= 1024, "PRIVACY");
  check(token === undefined || (typeof token === "string" && token.length > 0
    && token.length <= 16384 && !/[\r\n]/.test(token)), "PRIVACY");
  check(method !== "tools/call" || (typeof tool === "string" && /^[A-Za-z0-9_.-]{1,128}$/.test(tool)), "PROTOCOL");
  const config = JSON.stringify({
    mcpServers: {
      formy: {
        type: "http",
        url: `${origin}/mcp`,
        headers: token === undefined ? {} : { Authorization: `Bearer ${token}` },
        protocolEra: mode,
        modernLogLevel: "off",
        connectionTimeout: inspectorLimits.requestMs,
        requestTimeout: inspectorLimits.requestMs,
        maxFetchRequests: inspectorLimits.requests,
      },
    },
  });
  check(Buffer.byteLength(config) <= inspectorLimits.pipeBytes, "NETWORK_BOUND");
  return {
    config,
    argv: [
      "--max-old-space-size=256", "--permission",
      `--allow-fs-read=${packageRoot}`, `--allow-fs-read=${home}`,
      "--allow-fs-read=/dev/fd/3", "--allow-fs-read=/dev/fd/4",
      "--import", preload, entrypoint,
      "--cli", "--config", "/dev/fd/3", "--server", "formy", "--stored-auth-only",
      "--method", method, "--format", "json", "--protocol-era", mode,
      "--connect-timeout", String(inspectorLimits.requestMs),
      ...(method === "tools/list" ? ["--strict"]
        : ["--tool-name", tool, "--tool-args-json", JSON.stringify(invalidInput ? { unexpected: true } : {})]),
    ],
    env: processEnvironment({
      HOME: home,
      XDG_CONFIG_HOME: join(home, "config"),
      XDG_CACHE_HOME: join(home, "cache"),
      TMPDIR: home,
      MCP_STORAGE_DIR: home,
      MCP_CLIENT_CONFIG_PATH: join(home, "client.json"),
      MCP_INSPECTOR_OAUTH_STATE_PATH: join(home, "oauth.json"),
      MCP_INSPECTOR_SECRET_STORE: "memory",
      MCP_AUTO_OPEN_ENABLED: "false",
    }),
  };
}

export function boundedCapture(limit) {
  let size = 0;
  const chunks = [];
  return {
    add(chunk) {
      size += chunk.length;
      if (size > limit) throw new ConsumerFailure("NETWORK_BOUND");
      chunks.push(chunk);
    },
    bytes: () => size,
    text: () => Buffer.concat(chunks).toString("utf8"),
  };
}

function runPackagedCli(invocation, policy, home) {
  return new Promise((resolve, reject) => {
    const output = [1, 2, 5].map(fd => boundedCapture(fd === 5 ? inspectorLimits.telemetryBytes : inspectorLimits.outputBytes));
    const child = spawn(process.execPath, invocation.argv, {
      cwd: home,
      env: invocation.env,
      stdio: ["ignore", "pipe", "pipe", "pipe", "pipe", "pipe"],
    });
    let failure;
    let escalation;
    const fail = error => {
      failure ??= error;
      child.kill("SIGTERM");
      escalation ??= setTimeout(() => child.kill("SIGKILL"), 2000);
    };
    const interrupted = () => fail(new ConsumerFailure("NETWORK_BOUND"));
    for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, interrupted);
    const deadline = setTimeout(() => fail(new ConsumerFailure("NETWORK_BOUND")), inspectorLimits.processMs);
    child.once("error", error => { fail(error); });
    [1, 2, 5].forEach((fd, index) => {
      child.stdio[fd].on("data", chunk => {
        try {
          output[index].add(chunk);
        } catch (error) {
          fail(error);
        }
      });
      child.stdio[fd].on("error", fail);
    });
    child.stdio[3].on("error", fail);
    child.stdio[4].on("error", fail);
    child.stdio[3].end(invocation.config);
    child.stdio[4].end(policy);
    child.once("close", (code, signal) => {
      clearTimeout(deadline);
      clearTimeout(escalation);
      for (const signal of ["SIGINT", "SIGTERM"]) process.off(signal, interrupted);
      if (failure) {
        reject(failure);
        return;
      }
      resolve({
        code, signal,
        stdout: output[0].text(), stderr: output[1].text(), telemetry: output[2].text(),
        output_bytes: output[0].bytes(), diagnostic_bytes: output[1].bytes(),
      });
    });
  });
}

export function schemaFindings(envelope) {
  const results = envelope.schemaFindings ?? [];
  check(Array.isArray(results) && results.length <= 100, "SCHEMA");
  const counts = Object.fromEntries([...rules].map(rule => [rule, { error: 0, warning: 0 }]));
  let errors = 0;
  let warnings = 0;
  for (const result of results) {
    check(typeof result?.toolName === "string" && Array.isArray(result.findings)
      && result.findings.length <= 4096, "SCHEMA");
    for (const finding of result.findings) {
      check(rules.has(finding?.rule) && ["error", "warning"].includes(finding.severity)
        && ["inputSchema", "outputSchema"].includes(finding.schema), "SCHEMA");
      counts[finding.rule][finding.severity]++;
      if (finding.severity === "error") errors++;
      else warnings++;
    }
  }
  return { errors, warnings, rules: counts };
}

export function safeInspectorTelemetry(input) {
  check(input?.permission_model === true && ["filesystem_writes", "native_addons", "subprocesses", "workers"]
    .every(key => input[key] === false), "PRIVACY");
  check(Number.isSafeInteger(input.listeners) && input.listeners >= 0
    && Array.isArray(input.requests) && input.requests.length <= inspectorLimits.requests, "PRIVACY");
  check(["scope", "budget"].every(key => Number.isSafeInteger(input.rejected?.[key])
    && input.rejected[key] >= 0 && input.rejected[key] <= 1000), "NETWORK_BOUND");
  const requests = input.requests.map(row => {
    check(["resource", "resource_metadata", "server_metadata"].includes(row.surface)
      && ["GET", "POST", "DELETE"].includes(row.method)
      && ["initialize", "notifications/initialized", "server/discover", "tools/list", "tools/call", "ping", "absent_or_other"].includes(row.rpc)
      && ["2026-07-28", "2025-11-25", "2025-06-18", "absent_or_other"].includes(row.revision)
      && (row.status === null || (Number.isInteger(row.status) && row.status >= 100 && row.status <= 599))
      && [null, "json", "sse", "empty", "other"].includes(row.mode)
      && ["bearer_present", "no_store", "resource_challenge", "session"].every(key => typeof row[key] === "boolean")
      && ["request_bytes", "response_bytes"].every(key => Number.isSafeInteger(row[key])
        && row[key] >= 0 && row[key] <= 1073741824)
      && (row.failure === null || networkFailures.has(row.failure)), "PROTOCOL");
    return {
      surface: row.surface, method: row.method, rpc: row.rpc, revision: row.revision, status: row.status,
      mode: row.mode, bearer_present: row.bearer_present, no_store: row.no_store,
      resource_challenge: row.resource_challenge, session: row.session,
      request_bytes: row.request_bytes, response_bytes: row.response_bytes, failure: row.failure,
    };
  });
  return {
    requests,
    rejected: { scope: input.rejected.scope, budget: input.rejected.budget },
    listeners: input.listeners,
    permission_model: true,
    filesystem_writes: false,
    native_addons: false,
    subprocesses: false,
    workers: false,
  };
}

export async function invokeInspector({ backend, caseId, privateValues, ...options }) {
  check(cases.has(caseId), "BACKEND_CONTRACT");
  assertInspectorPackage();
  const home = join(backend.runtimePath, `inspector-${caseId}`);
  await mkdir(home, { mode: 0o700 });
  const invocation = inspectorInvocation({ ...options, origin: backend.origin, home });
  const policy = JSON.stringify({ origin: backend.origin, ca: backend.ca });
  check(Buffer.byteLength(policy) <= inspectorLimits.pipeBytes, "NETWORK_BOUND");
  for (const value of privateValues) {
    check(!JSON.stringify(invocation.argv).includes(value) && !JSON.stringify(invocation.env).includes(value), "PRIVACY");
  }
  const output = await runPackagedCli(invocation, policy, home);
  check((await readdir(home)).length === 0, "PRIVACY");
  for (const value of privateValues) {
    check(!output.stdout.includes(value) && !output.stderr.includes(value) && !output.telemetry.includes(value), "PRIVACY");
  }
  check(output.signal === null && Number.isInteger(output.code) && output.code >= 0 && output.code <= 8, "PROTOCOL");
  const telemetry = safeInspectorTelemetry(JSON.parse(output.telemetry));
  const envelope = output.stdout.trim() === "" ? {} : JSON.parse(output.stdout);
  check(envelope && typeof envelope === "object" && !Array.isArray(envelope), "PROTOCOL");
  const errorLines = output.stderr.split("\n").filter(line => line.startsWith('{"error":'));
  check(errorLines.length <= 1, "PROTOCOL");
  const error = errorLines.length ? JSON.parse(errorLines[0]).error : undefined;
  check(!error || errorCodes.has(error.code), "PROTOCOL");
  const findings = schemaFindings(envelope);
  const diagnostics = output.stderr.split("\n").filter(line => line !== "" && !line.startsWith('{"error":'));
  const memoryNotices = diagnostics.filter(line =>
    line === "[mcp-inspector] Secrets are not written anywhere and are lost on exit.").length;
  return {
    envelope,
    receipt: {
      case: caseId,
      exit: output.code,
      error_code: error?.code ?? null,
      permission_denied: output.stderr.includes("Access to this API has been restricted")
        || output.stderr.includes("ERR_ACCESS_DENIED"),
      output_bytes: output.output_bytes,
      diagnostic_bytes: output.diagnostic_bytes,
      memory_store_notices: memoryNotices,
      other_diagnostic_lines: diagnostics.length - memoryNotices,
      findings,
      ...telemetry,
      empty_isolated_home: true,
    },
  };
}
