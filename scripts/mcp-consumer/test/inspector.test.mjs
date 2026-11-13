import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import https from "node:https";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { getGlobalDispatcher, setGlobalDispatcher } from "undici";
import { closeServer, listenLoopback, localCertificate, processEnvironment } from "../../mcp-live/support.mjs";
import { assertInspectorPackage, boundedCapture, inspectorInvocation, safeInspectorTelemetry, schemaFindings } from "../inspector-cli.mjs";
import { createInspectorNetwork, inspectorLimits, inspectorRequest } from "../inspector-network.mjs";
import { checkInspectorBoundary, checkInspectorCatalog, createInspectorControlHttp } from "../inspector.mjs";

test("the official Inspector pin and archive integrity are exact, with conformance absent", () => {
  assertInspectorPackage();
  const root = new URL("../", import.meta.url);
  const manifest = JSON.parse(readFileSync(new URL("package.json", root), "utf8"));
  const lock = JSON.parse(readFileSync(new URL("package-lock.json", root), "utf8"));
  assert.equal(manifest.devDependencies["@modelcontextprotocol/inspector"], "2.7.0");
  assert.equal(lock.packages["node_modules/@modelcontextprotocol/inspector"].integrity,
    "sha512-V1SqfR+m3NWMkEe2i3v2GMm00pZtAl/JISAHQzYnOZElEuwuLLkU8vTWBYg5HMCYTgpvuMmzb+MZz98HjdcGuw==");
  assert.equal(Object.keys(lock.packages).some(path => path.includes("@modelcontextprotocol/conformance")), false);
  assert.equal(readFileSync(new URL(".npmrc", root), "utf8").includes("ignore-scripts=true"), true);
});

test("credentials enter only the anonymous config pipe, never argv or the closed child environment", () => {
  const token = randomBytes(32).toString("hex");
  const invocation = inspectorInvocation({
    origin: "https://localhost:4443", home: "/isolated-inspector", token, mode: "modern", method: "tools/list",
  });
  assert.equal(JSON.stringify(invocation.argv).includes(token), false);
  assert.equal(JSON.stringify(invocation.env).includes(token), false);
  assert.equal(JSON.parse(invocation.config).mcpServers.formy.headers.Authorization === `Bearer ${token}`, true);
  const entry = invocation.argv.findIndex(value => value.endsWith("/launcher/build/index.js"));
  assert.deepEqual(invocation.argv.slice(entry + 1, entry + 6), ["--cli", "--config", "/dev/fd/3", "--server", "formy"]);
  assert.equal(invocation.argv.includes("--permission"), true);
  assert.equal(invocation.argv.some(value => /^--allow-(fs-write|addons|worker|child-process)/.test(value)), false);
  assert.equal(invocation.env.HOME, "/isolated-inspector");
  assert.equal(invocation.env.MCP_INSPECTOR_SECRET_STORE, "memory");
  assert.equal(invocation.env.MCP_AUTO_OPEN_ENABLED, "false");
  for (const key of ["NODE_OPTIONS", "HTTP_PROXY", "HTTPS_PROXY", "GH_TOKEN", "MCP_CATALOG_PATH", "DEBUG", "SSLKEYLOGFILE"]) {
    assert.equal(Object.hasOwn(invocation.env, key), false);
  }
});

test("private capture rejects excess output without retaining the excess chunk", () => {
  const capture = boundedCapture(4);
  capture.add(Buffer.from("1234"));
  assert.throws(() => capture.add(Buffer.from("5")), error => error.code === "NETWORK_BOUND");
  assert.equal(capture.text(), "1234");
});

test("only safe official rule and severity counts survive portability output", () => {
  const privateValue = randomBytes(32).toString("hex");
  const result = schemaFindings({ schemaFindings: [{
    toolName: privateValue,
    findings: [
      { rule: "type-union", severity: "warning", schema: "outputSchema", path: privateValue, issue: privateValue },
      { rule: "boolean-schema", severity: "error", schema: "inputSchema", suggestion: privateValue },
    ],
  }] });
  assert.equal(result.errors, 1);
  assert.equal(result.warnings, 1);
  assert.equal(result.rules["type-union"].warning, 1);
  assert.equal(JSON.stringify(result).includes(privateValue), false);
  assert.throws(() => schemaFindings({ schemaFindings: [{ toolName: "safe", findings: [{ rule: privateValue }] }] }),
    error => error.code === "SCHEMA" && !error.message.includes(privateValue));
});

function telemetry() {
  return {
    permission_model: true, filesystem_writes: false, native_addons: false, subprocesses: false, workers: false,
    listeners: 0, rejected: { scope: 0, budget: 0 },
    requests: [{
      surface: "resource", method: "POST", rpc: "tools/list", revision: "2026-07-28", status: 200, mode: "json",
      bearer_present: true, no_store: true, resource_challenge: false, session: false,
      request_bytes: 40, response_bytes: 40, failure: null,
    }],
  };
}

test("network telemetry is rebuilt from closed fields and rejects a widened permission boundary", () => {
  const privateValue = randomBytes(32).toString("hex");
  const input = telemetry();
  input.credential = privateValue;
  input.requests[0].url = privateValue;
  assert.equal(JSON.stringify(safeInspectorTelemetry(input)).includes(privateValue), false);
  input.filesystem_writes = true;
  assert.throws(() => safeInspectorTelemetry(input), error => error.code === "PRIVACY");
});

test("warnings and exit6 remain findings rather than descriptor repair or false success", () => {
  const output = {
    envelope: { result: { tools: [{ name: "context" }] } },
    receipt: {
      ...telemetry(), permission_denied: false, empty_isolated_home: true,
      memory_store_notices: 1, other_diagnostic_lines: 0,
      findings: { errors: 0, warnings: 2 }, exit: 0, error_code: null,
    },
  };
  checkInspectorCatalog(output, ["context"], "2026-07-28");
  assert.equal(output.receipt.findings.warnings, 2);
  output.receipt.findings.errors = 1;
  assert.throws(() => checkInspectorCatalog(output, ["context"], "2026-07-28"), error => error.code === "SCHEMA");
  output.receipt.exit = 6;
  output.receipt.error_code = "schema_unportable";
  checkInspectorCatalog(output, ["context"], "2026-07-28");
  output.receipt.listeners = 1;
  assert.throws(() => checkInspectorBoundary(output.receipt), error => error.code === "PRIVACY");
});

test("the dispatcher admits only exact owned HTTPS resource/metadata traffic and finite bodies", () => {
  const origin = "https://localhost:4443";
  const options = {
    origin: new URL(origin), path: "/mcp", method: "POST",
    headers: ["MCP-Protocol-Version", "2026-07-28"], body: "{}",
  };
  assert.equal(inspectorRequest(options, origin).revision, "2026-07-28");
  for (const changed of [
    { origin: "https://external.example.test" }, { origin: "http://localhost:4443" },
    { origin: `${origin}/wrong` }, { path: "/mcp?extra=true" }, { path: "/mcp/oauth/token" },
    { path: "/mcp/oauth/register" }, { method: "CONNECT" }, { upgrade: "websocket" },
  ]) assert.throws(() => inspectorRequest({ ...options, ...changed }, origin), error => error.code === "NETWORK_SCOPE");
  assert.throws(() => inspectorRequest({ ...options, body: "x".repeat(inspectorLimits.requestBytes + 1) }, origin),
    error => error.code === "NETWORK_BOUND");
});

test("real verified TLS dispatcher preserves request bytes and refuses redirects and oversized responses", { timeout: 15000 }, async () => {
  const tls = await localCertificate(processEnvironment());
  const seen = [];
  const server = https.createServer(tls, (request, response) => {
    const chunks = [];
    request.on("data", chunk => chunks.push(chunk));
    request.on("end", () => {
      seen.push({ method: request.method, headers: request.headers, body: Buffer.concat(chunks).toString() });
      response.setHeader("Cache-Control", "no-store");
      response.setHeader("Content-Type", "application/json");
      if (request.headers["x-qualification"] === "redirect") {
        response.writeHead(302, { Location: "https://external.example.test/mcp" });
        response.end();
      } else if (request.headers["x-qualification"] === "oversized") {
        response.end("x".repeat(inspectorLimits.responseBytes + 1));
      } else response.end('{"network_fixture":true}');
    });
  });
  let network;
  let control;
  const previous = getGlobalDispatcher();
  try {
    await listenLoopback(server);
    const origin = `https://localhost:${server.address().port}`;
    network = createInspectorNetwork({ origin, ca: tls.cert.toString("utf8") });
    setGlobalDispatcher(network.dispatcher);
    const body = '{ "unchanged": true }';
    const response = await fetch(`${origin}/mcp`, {
      method: "POST", headers: { "Content-Type": "application/json", "MCP-Protocol-Version": "2026-07-28" }, body,
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { network_fixture: true });
    assert.equal(seen[0].body, body);
    assert.equal(seen[0].headers["mcp-protocol-version"], "2026-07-28");
    assert.equal(network.receipt().requests[0].no_store, true);
    await assert.rejects(fetch(`${origin}/mcp`, { headers: { "X-Qualification": "redirect" } }));
    assert.equal(seen.length, 2);
    assert.equal(network.receipt().rejected.scope, 1);
    await assert.rejects(async () => (await fetch(`${origin}/mcp`, { headers: { "X-Qualification": "oversized" } })).text());
    assert.equal(["UND_ERR_RES_EXCEEDED_MAX_SIZE", "NETWORK_BOUND"].includes(network.receipt().requests.at(-1).failure), true);
    await assert.rejects(fetch("https://external.example.test/mcp"));
    assert.equal(seen.length, 3);
    const rejectedBefore = network.receipt().rejected.budget;
    for (let count = network.receipt().requests.length; count < inspectorLimits.requests; count++) {
      await (await fetch(`${origin}/mcp`)).text();
    }
    assert.equal(seen.length, inspectorLimits.requests);
    await assert.rejects(fetch(`${origin}/mcp`));
    assert.equal(seen.length, inspectorLimits.requests);
    assert.equal(network.receipt().rejected.budget, rejectedBefore + 1);
    control = createInspectorControlHttp({ origin, ca: tls.cert.toString("utf8") });
    for (let count = 0; count < inspectorLimits.controlRequests; count++) {
      await (await control.fetch(`${origin}/mcp`)).text();
    }
    assert.throws(() => control.fetch(`${origin}/mcp`), error => error.code === "NETWORK_BOUND");
    assert.equal(seen.length, inspectorLimits.requests + inspectorLimits.controlRequests);
    assert.equal(inspectorLimits.requests * 6 + inspectorLimits.controlRequests, inspectorLimits.totalRequests);
  } finally {
    setGlobalDispatcher(previous);
    await closeServer(server);
    await network?.close();
    await control?.close();
  }
});

test("streaming request bytes stop before an over-budget chunk reaches the owned TLS listener", { timeout: 15000 }, async () => {
  const tls = await localCertificate(processEnvironment());
  let received = 0;
  const server = https.createServer(tls, (request, response) => {
    request.on("data", chunk => { received += chunk.length; });
    request.on("end", () => response.end("{}"));
  });
  let network;
  const previous = getGlobalDispatcher();
  try {
    await listenLoopback(server);
    const origin = `https://localhost:${server.address().port}`;
    network = createInspectorNetwork({ origin, ca: tls.cert.toString("utf8") });
    setGlobalDispatcher(network.dispatcher);
    const body = (async function* () {
      yield Buffer.alloc(1);
      yield Buffer.alloc(inspectorLimits.requestBytes);
    })();
    await assert.rejects(fetch(`${origin}/mcp`, { method: "POST", body, duplex: "half" }));
    assert.equal(received <= 1, true);
    assert.equal(network.receipt().rejected.budget, 1);
    assert.equal(network.receipt().requests[0].failure, "NETWORK_BOUND");
  } finally {
    setGlobalDispatcher(previous);
    await closeServer(server);
    await network?.close();
  }
});

test("a different CA is rejected against the real owned TLS fixture", { timeout: 15000 }, async () => {
  const tls = await localCertificate(processEnvironment());
  const wrong = await localCertificate(processEnvironment());
  let requests = 0;
  const server = https.createServer(tls, (_request, response) => { requests++; response.end("{}"); });
  let network;
  const previous = getGlobalDispatcher();
  try {
    await listenLoopback(server);
    const origin = `https://localhost:${server.address().port}`;
    network = createInspectorNetwork({ origin, ca: wrong.cert.toString("utf8") });
    setGlobalDispatcher(network.dispatcher);
    await assert.rejects(fetch(`${origin}/mcp`));
    assert.equal(requests, 0);
    assert.equal(["DEPTH_ZERO_SELF_SIGNED_CERT", "SELF_SIGNED_CERT_IN_CHAIN", "UNABLE_TO_VERIFY_LEAF_SIGNATURE"]
      .includes(network.receipt().requests[0].failure), true);
  } finally {
    setGlobalDispatcher(previous);
    await closeServer(server);
    await network?.close();
  }
});

test("Inspector qualification remains opt-in and fails without exposing argument values", () => {
  const value = randomBytes(32).toString("hex");
  const result = spawnSync(process.execPath, [
    fileURLToPath(new URL("../qualify-inspector.mjs", import.meta.url)), `--qualified-wiring=${value}`,
  ], { env: { ...process.env, FORMY_MCP_LIVE_E2E: "" }, encoding: "utf8", timeout: 10000, maxBuffer: 16384 });
  assert.equal(result.status, 1);
  assert.equal(result.stderr, "");
  assert.equal(result.stdout.includes(value), false);
  assert.deepEqual(JSON.parse(result.stdout), {
    ok: false, phase: "bootstrap", failure: "BACKEND_CONTRACT", completed: false, suppressed_diagnostics: 0, cases: [],
  });
});
