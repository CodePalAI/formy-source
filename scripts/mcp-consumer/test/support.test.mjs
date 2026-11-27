import assert from "node:assert/strict";
import test from "node:test";
import {
  Client, OAuthError, OAuthErrorCode, ProtocolError, RegistrationRejectedError,
  StreamableHTTPClientTransport, specTypeSchemas,
} from "@modelcontextprotocol/client";
import { MemoryOAuthProvider } from "../oauth-provider.mjs";
import { browserHeaders, readerScope, scopedSelection, submissionExportScope, submissionExportCancelScope } from "../oauth-flow.mjs";
import { requireOAuthProfile } from "../oauth-profiles.mjs";
import {
  ConsumerFailure, checkRuntime, consumerOptions, createPinnedHttp, createSdk, privateFailure, validateStructured,
} from "../support.mjs";

const origin = "https://localhost:45000";
const ca = "-----BEGIN CERTIFICATE-----\ninvalid-test-certificate\n-----END CERTIFICATE-----";

test("loads the maintained client and bundled validator on the qualified Node line", () => {
  checkRuntime();
  const { client, transport } = createSdk({
    origin, http: { fetch: () => { throw new Error("must-not-connect"); } },
    token: () => undefined, revision: "2026-07-28", partition: "test",
  });
  assert.ok(client instanceof Client);
  assert.ok(transport instanceof StreamableHTTPClientTransport);
  const validate = validateStructured(
    { outputSchema: { type: "object", properties: { ok: { const: true } }, required: ["ok"], additionalProperties: false } },
    { ok: true },
  );
  assert.equal(validate({ ok: true, private: "fixture" }).valid, false);
});

test("redacts exception values and refuses attacker-supplied report codes", () => {
  const value = JSON.stringify(privateFailure(new Error("credential-canary"), "credential-canary"));
  assert.equal(value.includes("credential-canary"), false);
  assert.deepEqual(privateFailure(new ConsumerFailure("credential-canary"), "oauth"), {
    ok: false, phase: "oauth", failure: "UNEXPECTED",
  });
  const changed = new ConsumerFailure("PROTOCOL");
  changed.code = "credential-canary";
  assert.equal(privateFailure(changed, "oauth").failure, "UNEXPECTED");
  assert.deepEqual(privateFailure(new ProtocolError(123456789, "credential-canary"), "modern"), {
    ok: false, phase: "modern", failure: "PROTOCOL",
  });
  assert.deepEqual(privateFailure(new OAuthError(OAuthErrorCode.InvalidScope, "credential-canary"), "oauth-exchange"), {
    ok: false, phase: "oauth-exchange", failure: "OAUTH", oauth_code: "invalid_scope",
  });
  const registration = new RegistrationRejectedError({
    status: 400, body: JSON.stringify({ error: "invalid_client_metadata", error_description: "credential-canary" }),
    submittedMetadata: { redirect_uris: ["http://127.0.0.1/callback"], client_name: "credential-canary" },
  });
  assert.deepEqual(privateFailure(registration, "oauth-discovery"), {
    ok: false, phase: "oauth-discovery", failure: "REGISTRATION", status: 400, oauth_code: "invalid_client_metadata",
  });
});

test("refuses non-owned origins before creating an HTTP request", async () => {
  for (const value of ["http://localhost:45000", "https://example.com:45000", `${origin}/path`]) {
    assert.throws(() => createPinnedHttp({ origin: value, ca }), ConsumerFailure);
  }
  const http = createPinnedHttp({ origin, ca });
  try {
    await assert.rejects(http.fetch("https://example.com"), ConsumerFailure);
    await assert.rejects(http.fetch(`${origin}/mcp#fragment`), ConsumerFailure);
    assert.equal(http.requestCount(), 0);
    assert.deepEqual(http.observations, []);
  } finally {
    await http.close();
  }
});

test("keeps provider credentials issuer-bound and private to one memory instance", () => {
  const first = new MemoryOAuthProvider(origin, "http://127.0.0.1:45001/callback");
  const second = new MemoryOAuthProvider(origin, "http://127.0.0.1:45002/callback");
  const client = { issuer: origin, client_id: "registered-client" };
  const tokens = { issuer: origin, access_token: "access-canary", refresh_token: "refresh-canary" };
  first.saveClientInformation(client, { issuer: origin });
  first.saveTokens(tokens, { issuer: origin });
  assert.equal(first.tokens().access_token, tokens.access_token);
  assert.equal(second.tokens(), undefined);
  assert.equal(second.clientInformation(), undefined);
  assert.equal(JSON.stringify(first).includes("canary"), false);
  assert.throws(() => first.tokens({ issuer: "https://another.example.com" }), ConsumerFailure);
  assert.throws(() => first.saveTokens({ ...tokens, issuer: "https://another.example.com" }), ConsumerFailure);
  first.tokens().access_token = "changed";
  first.clientInformation().client_id = "changed";
  assert.equal(first.tokens().access_token, tokens.access_token);
  assert.equal(first.clientInformation().client_id, client.client_id);
  const discovery = {
    authorizationServerUrl: origin,
    authorizationServerMetadata: { issuer: origin },
    resourceMetadata: { resource: `${origin}/mcp` },
  };
  first.saveDiscoveryState(discovery);
  first.discoveryState().resourceMetadata.resource = "https://another.example.com";
  assert.equal(first.discoveryState().resourceMetadata.resource, `${origin}/mcp`);
  assert.throws(() => first.saveDiscoveryState({ ...discovery, authorizationServerUrl: "https://another.example.com" }), ConsumerFailure);
  first.invalidateCredentials("all");
  assert.equal(first.tokens(), undefined);
  assert.equal(first.clientInformation(), undefined);
  assert.equal(first.discoveryState(), undefined);
});

test("lets the SDK supply PKCE while rejecting changed state and unsupported callbacks", () => {
  const provider = new MemoryOAuthProvider(origin, "http://127.0.0.1:45001/callback");
  provider.saveCodeVerifier("v".repeat(64));
  assert.equal(provider.codeVerifier().length, 64);
  const url = new URL("/mcp/oauth/authorize", origin);
  url.searchParams.set("state", provider.state());
  url.searchParams.set("code_challenge_method", "S256");
  provider.redirectToAuthorization(url);
  assert.equal(provider.authorizationUrl().origin, origin);
  url.searchParams.set("state", "other");
  assert.throws(() => provider.redirectToAuthorization(url), ConsumerFailure);
  assert.throws(() => new MemoryOAuthProvider(origin, "http://localhost:45001/callback"), ConsumerFailure);
});

test("requires explicit fixture field bounds without whole-form or workspace-wide defaults", () => {
  const actor = { workspace_id: 2, form_id: 3 };
  const fields = ["allowed", "group", "group::child"];
  const selection = scopedSelection(actor, fields);
  assert.deepEqual(selection, {
    account_grants: ["context.read"],
    workspaces: [{
      workspace_id: 2, grants: ["forms.metadata.read"],
      forms: [{ form_id: 3, field_ids: fields }],
    }],
  });

  fields.push("not-selected");
  assert.equal(selection.workspaces[0].forms[0].field_ids.length, 3);
  for (const invalid of [null, undefined, [], ["repeated", "repeated"], [""]]) {
    assert.throws(() => scopedSelection(actor, invalid), ConsumerFailure);
  }
  assert.throws(() => scopedSelection({ ...actor, form_id: Number.MAX_SAFE_INTEGER + 1 }, ["allowed"]), ConsumerFailure);
});

test("keeps the reader default and exposes only the closed explicit export selection", () => {
  const actor = { workspace_id: 2, form_id: 3 };
  assert.equal(readerScope, "mcp:use context.read forms.metadata.read");
  assert.equal(submissionExportScope, "mcp:use data.export submissions.read operations.read artifacts.read data.sensitive.read");
  assert.deepEqual(scopedSelection(actor, ["name"]), scopedSelection(actor, ["name"], "reader"));
  assert.deepEqual(scopedSelection(actor, ["name", "lines::amount"], "submission-export"), {
    account_grants: [],
    workspaces: [{
      workspace_id: 2,
      grants: ["data.export", "submissions.read", "operations.read", "artifacts.read", "data.sensitive.read"],
      forms: [{ form_id: 3, field_ids: ["name", "lines::amount"] }],
    }],
  });
  for (const profile of ["", "Reader", "export", "constructor", "__proto__", null, {}, []]) {
    assert.throws(() => scopedSelection(actor, ["name"], profile), ConsumerFailure);
  }
});

test("preserves exact selection bounds and isolates every returned profile selection", () => {
  for (const profile of ["reader", "submission-export", "submission-export-cancel"]) {
    const actor = { workspace_id: Number.MAX_SAFE_INTEGER, form_id: Number.MAX_SAFE_INTEGER };
    const fields = Array.from({ length: 200 }, (_, index) => `${index}`.padEnd(128, "x"));
    const selected = scopedSelection(actor, fields, profile);
    assert.equal(selected.workspaces[0].forms[0].field_ids.length, 200);
    assert.throws(() => scopedSelection(actor, [...fields, "extra"], profile), ConsumerFailure);
    assert.throws(() => scopedSelection(actor, ["x".repeat(129)], profile), ConsumerFailure);
    for (const value of [0, -1, 1.5, "2", null, Number.MAX_SAFE_INTEGER + 1]) {
      assert.throws(() => scopedSelection({ ...actor, workspace_id: value }, ["name"], profile), ConsumerFailure);
      assert.throws(() => scopedSelection({ ...actor, form_id: value }, ["name"], profile), ConsumerFailure);
    }
    selected.account_grants.push("admin");
    selected.workspaces[0].grants.push("admin");
    selected.workspaces[0].forms[0].field_ids.push("private");
    const next = scopedSelection(actor, fields, profile);
    assert.equal(next.account_grants.includes("admin"), false);
    assert.equal(next.workspaces[0].grants.includes("admin"), false);
    assert.equal(next.workspaces[0].forms[0].field_ids.includes("private"), false);
    const definition = requireOAuthProfile(profile);
    assert.throws(() => { definition.scope = "mcp:use admin"; }, TypeError);
    assert.throws(() => definition.scopes.push("admin"), TypeError);
    assert.throws(() => definition.workspaceGrants.push("admin"), TypeError);
  }
});

test("adds only the closed opt-in cancellation grant without changing either existing profile", () => {
  const actor = { workspace_id: 2, form_id: 3 };
  assert.equal(submissionExportCancelScope,
    "mcp:use data.export submissions.read operations.read artifacts.read data.sensitive.read operations.cancel");
  const cancelled = scopedSelection(actor, ["name", "lines::amount"], "submission-export-cancel");
  const exported = scopedSelection(actor, ["name", "lines::amount"], "submission-export");
  assert.deepEqual(cancelled, {
    account_grants: [],
    workspaces: [{
      workspace_id: 2,
      grants: [...exported.workspaces[0].grants, "operations.cancel"],
      forms: [{ form_id: 3, field_ids: ["name", "lines::amount"] }],
    }],
  });
  for (const profile of [undefined, "reader", "submission-export"]) {
    assert.equal(requireOAuthProfile(profile).scopes.includes("operations.cancel"), false);
    assert.equal(scopedSelection(actor, ["name"], profile).workspaces[0].grants.includes("operations.cancel"), false);
  }
});

test("requires explicit isolated-service opt-in and rejects debug or global TLS instrumentation", () => {
  const argument = `--qualified-wiring=${"a".repeat(40)}`;
  assert.deepEqual(consumerOptions([argument], { FORMY_MCP_LIVE_E2E: "1" }), {
    qualifiedWiringSha: "a".repeat(40),
  });
  assert.throws(() => consumerOptions([argument], {}), ConsumerFailure);
  assert.throws(() => consumerOptions([], { FORMY_MCP_LIVE_E2E: "1" }), ConsumerFailure);
  assert.throws(() => consumerOptions([argument, "--unknown"], { FORMY_MCP_LIVE_E2E: "1" }), ConsumerFailure);
  for (const key of ["DEBUG", "NODE_DEBUG", "NODE_OPTIONS", "NODE_EXTRA_CA_CERTS", "SSLKEYLOGFILE"]) {
    assert.throws(() => consumerOptions([argument], { FORMY_MCP_LIVE_E2E: "1", [key]: "fixture" }), ConsumerFailure);
  }
});

test("does not confuse SDK2 neutral descriptor validation with historical wire requirements", () => {
  const object = {
    type: "object", properties: { kind: { const: "result" } }, required: ["kind"], additionalProperties: false,
  };
  const tool = {
    name: "formy_descriptor_qualification",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    outputSchema: { $schema: "https://json-schema.org/draft/2020-12/schema", oneOf: [object] },
  };
  const original = specTypeSchemas.Tool["~standard"].validate(tool);
  assert.equal(original.issues, undefined);
  assert.deepEqual(original.value.outputSchema, tool.outputSchema);
  assert.equal(specTypeSchemas.Tool["~standard"].validate({
    ...tool, outputSchema: { ...tool.outputSchema, type: "object" },
  }).issues, undefined);
  assert.equal(Object.hasOwn(tool.outputSchema, "type"), false);
});

test("uses the same explicit browser mutation headers for JSON consent and bodyless revocation", () => {
  const headers = browserHeaders(origin, "synthetic-browser-jwt");
  assert.equal(headers["Content-Type"], "application/json");
  assert.equal(headers.Origin, origin);
  assert.equal(headers.Authorization, "Bearer synthetic-browser-jwt");
  assert.equal(Object.hasOwn(browserHeaders(origin), "Authorization"), false);
});
