import { invokeInspector } from "./inspector-cli.mjs";
import { inspectorLimits } from "./inspector-network.mjs";
import { authorizeActor, browserHeaders } from "./oauth-flow.mjs";
import { check, createPinnedHttp } from "./support.mjs";

export function createInspectorControlHttp(backend) {
  const http = createPinnedHttp(backend);
  return {
    ...http,
    fetch(input, init) {
      check(http.requestCount() < inspectorLimits.controlRequests, "NETWORK_BOUND");
      return http.fetch(input, init);
    },
  };
}

export function checkInspectorBoundary(receipt) {
  check(!receipt.permission_denied && receipt.empty_isolated_home && receipt.listeners === 0
    && receipt.rejected.scope === 0 && receipt.rejected.budget === 0, "PRIVACY");
  check(receipt.memory_store_notices === 1 && (receipt.other_diagnostic_lines === 0
    || receipt.findings.errors + receipt.findings.warnings > 0), "PROTOCOL");
  check(receipt.requests.length > 0 && receipt.requests.every(row => row.failure === null), "PROTOCOL");
  const resources = receipt.requests.filter(row => row.surface === "resource");
  check(resources.length > 0 && resources.every(row => row.no_store && !row.session), "PRIVACY");
  return resources;
}

export function checkInspectorCatalog(output, expectedTools, revision) {
  const resources = checkInspectorBoundary(output.receipt);
  const tools = output.envelope.result?.tools;
  check(Array.isArray(tools) && tools.length === expectedTools.length, "DISCOVERY");
  check(JSON.stringify(tools.map(tool => tool.name).sort()) === JSON.stringify([...expectedTools].sort()), "DISCOVERY");
  check(output.receipt.exit === (output.receipt.findings.errors > 0 ? 6 : 0)
    && output.receipt.error_code === (output.receipt.findings.errors > 0 ? "schema_unportable" : null), "SCHEMA");
  check(resources.some(row => row.status === 200 && row.revision === revision)
    && resources.every(row => row.bearer_present), "PROTOCOL");
}

export async function runInspector({ backend, actor, totpCode, phase, scanPrivateValues, recordCase }) {
  check(Number.isSafeInteger(actor?.id) && actor.id > 0
    && typeof actor.email === "string" && typeof actor.password === "string"
    && typeof actor.totp?.secret === "string" && /^[a-f0-9]{64}$/.test(backend.sentinel), "BACKEND_CONTRACT");
  const privateValues = new Set([actor.email, actor.password, actor.totp.secret, backend.sentinel]);
  const http = createInspectorControlHttp(backend);
  const receipts = [];
  const invoke = async (caseId, options) => {
    phase(`inspector-${caseId}`);
    const output = await invokeInspector({ backend, caseId, privateValues, ...options });
    receipts.push(output.receipt);
    recordCase(output.receipt);
    checkInspectorBoundary(output.receipt);
    return output;
  };
  try {
    const anonymous = await invoke("anonymous", { mode: "modern", method: "tools/list" });
    check(anonymous.receipt.exit === 3 && anonymous.receipt.error_code === "auth_required"
      && Object.keys(anonymous.envelope).length === 0
      && anonymous.receipt.requests.some(row => row.status === 401 && row.resource_challenge && !row.bearer_present),
    "AUTHORIZATION");

    const authorized = await authorizeActor({
      backend, actor, http, fieldIds: backend.field_ids.selected, totpCode, privateValues, phase,
    });
    const token = authorized.provider.tokens().access_token;
    const expectedTools = ["context.current", "forms.list", "forms.read", "forms.fields.inspect"]
      .map(operation => backend.tools[operation]);
    for (const [mode, revision] of [["legacy", "2025-11-25"], ["modern", "2026-07-28"]]) {
      const output = await invoke(`${mode}-list`, { token, mode, method: "tools/list" });
      checkInspectorCatalog(output, expectedTools, revision);
    }

    const tool = backend.tools["context.current"];
    const read = await invoke("read", { token, tool, mode: "modern", method: "tools/call" });
    const result = read.envelope.result;
    check(read.receipt.exit === 0 && read.receipt.error_code === null
      && result?.isError === false && result.structuredContent?.operation === "context.current"
      && result.structuredContent.state === "read" && result.structuredContent.data?.user_id === actor.id
      && result.structuredContent.data.client_id === authorized.provider.clientInformation().client_id
      && result.structuredContent.data.connection_id === authorized.connectionId, "READ");
    check(read.receipt.requests.some(row => row.rpc === "tools/call"
      && row.status === 200 && row.revision === "2026-07-28"), "PROTOCOL");

    const invalid = await invoke("tool-error", { token, tool, mode: "modern", method: "tools/call", invalidInput: true });
    const invalidResult = invalid.envelope.result;
    check(invalid.receipt.exit === 5 && invalid.receipt.error_code === "tool_is_error"
      && invalidResult?.isError === true && invalidResult.structuredContent?.kind === "error"
      && invalidResult.structuredContent.code === "invalid_input"
      && !Object.hasOwn(invalidResult.structuredContent, "state")
      && !Object.hasOwn(invalidResult.structuredContent, "data")
      && invalid.receipt.requests.some(row => row.rpc === "tools/call"
        && row.status === 200 && row.revision === "2026-07-28"), "PROTOCOL");

    phase("revocation");
    const revoked = await http.fetch(new URL(`/mcp/connections/${authorized.connectionId}`, backend.origin), {
      method: "DELETE", headers: browserHeaders(backend.origin, authorized.browserToken),
    });
    await revoked.body?.cancel();
    check(revoked.status === 204 && revoked.headers.get("cache-control")?.includes("no-store"), "AUTHORIZATION");
    const stale = await invoke("revoked", { token, mode: "modern", method: "tools/list" });
    check(stale.receipt.exit === 3 && stale.receipt.error_code === "auth_required"
      && Object.keys(stale.envelope).length === 0
      && stale.receipt.requests.some(row => row.status === 401 && row.resource_challenge && row.bearer_present),
    "AUTHORIZATION");
    check(receipts.length === 6, "PROTOCOL");
    const requests = receipts.reduce((total, receipt) => total + receipt.requests.length, http.requestCount());
    check(requests <= inspectorLimits.totalRequests, "NETWORK_BOUND");
    const errors = receipts.reduce((total, receipt) => total + receipt.findings.errors, 0);
    const warnings = receipts.reduce((total, receipt) => total + receipt.findings.warnings, 0);
    return {
      consumer: "@modelcontextprotocol/inspector",
      consumer_version: "2.7.0",
      node_version: process.versions.node,
      profile: "preauthorized-headless-portability-and-exit-semantics",
      credential_acquisition: authorized.receipt,
      inspector_oauth_login_qualified: false,
      entrypoint_gate: true,
      cases: receipts,
      requests,
      portability: { errors, warnings, clean: errors === 0 && warnings === 0 },
      optional_transport_observations: {
        legacy_standalone_get_405: receipts.find(receipt => receipt.case === "legacy-list")
          .requests.some(row => row.method === "GET" && row.status === 405),
        request_scoped_sse_observed: receipts.some(receipt => receipt.requests.some(row => row.mode === "sse")),
      },
      unqualified: [
        "inspector-interactive-oauth", "required-host-account-sign-ins", "cimd-url-audiences",
        "public-staging-ingress", "linux-ci-fd-transport", "official-conformance-suite",
        "unsupported-optional-capabilities", "frontend-and-browser-inspector",
      ],
    };
  } finally {
    await http.close();
    try {
      await backend.scanPrivateFiles();
      await scanPrivateValues([...privateValues]);
    } catch (error) {
      phase("privacy");
      throw error;
    }
  }
}
