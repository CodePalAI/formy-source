import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { MemoryOAuthProvider } from "../oauth-provider.mjs";
import { readerScope, submissionExportScope, submissionExportCancelScope } from "../oauth-profiles.mjs";
import { ConsumerFailure } from "../support.mjs";

const origin = "https://localhost:45000";
const clientId = "00000000-0000-4000-8000-000000000001";
const connectionId = "00000000-0000-4000-8000-000000000002";
const requestId = "00000000-0000-4000-8000-000000000003";
const redirectUrl = "http://127.0.0.1:45001/callback";
const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
let current;

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((success, failure) => { resolve = success; reject = failure; });
  return { promise, resolve, reject };
}

function tokens(scope, sequence = 1, changedClaims = {}) {
  return {
    issuer: origin,
    access_token: `${encode({ typ: "at+jwt", alg: "RS256" })}.${encode({
      iss: origin, aud: `${origin}/mcp`, client_id: clientId,
      iat: 1800000000, nbf: 1800000000, exp: 1800000300,
      scope, jti: sequence.toString(16).padStart(80, "0"),
      sub: "00000000-0000-4000-8000-000000000004", ...changedClaims,
    })}.${Buffer.from("not-a-signature").toString("base64url")}`,
    refresh_token: `unit-refresh-${sequence}`,
    scope, token_type: "Bearer", expires_in: 300,
  };
}

function fixture(profile = "reader") {
  const scope = {
    reader: readerScope, "submission-export": submissionExportScope, "submission-export-cancel": submissionExportCancelScope,
  }[profile];
  assert.equal(typeof scope, "string");
  const state = {
    profile, scope, calls: [], callbackStarts: 0, callbackCloses: 0, refreshes: 0,
    sequence: 1, privateValues: new Set(), decisions: [],
    clock: 0, timers: [], httpCalls: [], waits: [],
    callbackResponse: deferred(), callbackLanding: deferred(),
    responseWaitStarted: deferred(), landingWaitStarted: deferred(),
    exchangeStarted: deferred(), exchangeFinished: deferred(), closeStarted: deferred(), discoveryStarted: deferred(),
    backend: { origin }, actor: { workspace_id: 2, form_id: 3, email: "unit@example.test", password: "unit-password" },
    fieldIds: ["name"], redirectUrl,
    http: {
      async fetch(input, init = {}) {
        const url = new URL(input);
        state.httpCalls.push(url.pathname);
        assert.equal(url.origin, origin);
        const json = (value, status = 200) => new Response(JSON.stringify(value), {
          status, headers: { "Content-Type": "application/json" },
        });
        if (url.pathname === "/api/login") {
          return json({ requires_2fa: true, pending_auth_token: "unit-pending" }, 422);
        }
        if (url.pathname === "/api/auth/two-factor/verify") return json({ token: "unit-browser-token" });
        if (url.pathname === "/mcp/oauth/authorize") {
          return new Response(null, {
            status: 302, headers: { Location: `${origin}/settings/mcp/consent?request_id=${requestId}#handoff=unit-handoff` },
          });
        }
        if (url.pathname === `/mcp/consent-requests/${requestId}/bind`) return json({ decision_token: "unit-decision" });
        if (url.pathname === `/mcp/consent-requests/${requestId}/decision`) {
          state.decisions.push(JSON.parse(init.body));
          return json({ redirect_url: `${redirectUrl}?code=unit-code`, connection_id: connectionId });
        }
        throw new Error("Unexpected unit HTTP request.");
      },
    },
  };
  state.advance = milliseconds => {
    state.clock += milliseconds;
    for (const timer of state.timers) {
      if (!timer.cleared && timer.at <= state.clock) {
        timer.cleared = true;
        timer.callback();
      }
    }
  };
  current = state;
  return state;
}

// Test-only module hooks isolate auth/callback dependencies: no listener or OAuth server runs here.
const slot = Symbol.for("formy.mcp.oauth-flow.unit-dependencies");
globalThis[slot] = {
  async auth(provider, options) {
    const state = current;
    state.provider = provider;
    state.calls.push({ scope: options.scope, resource: options.serverUrl.href });
    if (!state.browserDelivery) assert.equal(options.fetchFn, state.http.fetch);
    state.latestOptions = options;
    if (state.authFailure) throw new ConsumerFailure("AUTHORIZATION");
    if (!provider.clientInformation()) {
      state.discoveryStarted.resolve();
      if (state.discoveryGate) await state.discoveryGate.promise;
      provider.saveClientInformation({ issuer: origin, client_id: clientId });
      provider.saveDiscoveryState({
        authorizationServerUrl: origin,
        authorizationServerMetadata: { issuer: origin, authorization_response_iss_parameter_supported: true },
        resourceMetadata: { resource: `${origin}/mcp` },
      });
      provider.saveCodeVerifier("v".repeat(64));
      const url = new URL("/mcp/oauth/authorize", origin);
      for (const [key, value] of Object.entries({
        state: provider.state(), code_challenge_method: "S256",
        resource: `${origin}/mcp`, client_id: clientId, redirect_uri: state.redirectUrl,
      })) url.searchParams.set(key, value);
      provider.redirectToAuthorization(url);
      state.afterDiscovery?.();
      return "REDIRECT";
    }
    if (options.authorizationCode === "unit-code") {
      state.exchangeStarted.resolve();
      if (state.exchangeGate) await state.exchangeGate.promise;
      if (state.exchangeFailure) throw new ConsumerFailure("AUTHORIZATION");
      provider.saveTokens(tokens(state.scope.split(" ").sort().join(" "), state.sequence, state.issuedClaims));
      state.exchangeFinished.resolve();
      return "AUTHORIZED";
    }
    state.refreshes++;
    if (state.waitForRefresh) await state.waitForRefresh;
    if (state.refreshFailure) throw new ConsumerFailure("AUTHORIZATION");
    state.duringRefresh?.();
    if (!state.keepTokens) {
      provider.saveTokens(tokens(
        (state.refreshScope ?? state.scope).split(" ").sort().join(" "), ++state.sequence, state.refreshedClaims,
      ));
    }
    return state.refreshResult ?? "AUTHORIZED";
  },
  async startNativeCallback({ delivery = "http" } = {}) {
    const state = current;
    state.callbackStarts++;
    state.browserDelivery = delivery === "browser";
    const callback = {
      redirectUrl: state.redirectUrl,
      async follow(redirect, binding) {
        assert.equal(new URL(redirect).origin, new URL(redirectUrl).origin);
        assert.equal(binding.state, state.provider.state());
        assert.equal(binding.issuer, origin);
        assert.equal(binding.issParameterSupported, true);
        return new URLSearchParams({ code: "unit-code", iss: origin, state: binding.state });
      },
      close() {
        state.callbackCloses++;
        state.closeStarted.resolve();
        state.callbackCloseResult = (async () => {
          if (state.closeGate) await state.closeGate.promise;
          if (state.closeFailure) throw new ConsumerFailure("CALLBACK");
        })();
        return state.callbackCloseResult;
      },
    };
    if (state.browserDelivery) {
      callback.completionUrl = `${new URL(state.redirectUrl).origin}/complete`;
      callback.arm = binding => {
        assert.equal(state.armed, undefined);
        assert.equal(binding.state, state.provider.state());
        assert.equal(binding.issuer, origin);
        state.armed = { ...binding };
      };
      callback.waitForResponse = options => {
        state.waits.push({ kind: "response", ...options });
        state.responseWaitStarted.resolve();
        return state.callbackResponse.promise;
      };
      callback.waitForLanding = options => {
        state.waits.push({ kind: "landing", ...options });
        state.landingWaitStarted.resolve();
        return state.callbackLanding.promise;
      };
      delete callback.follow;
    }
    return callback;
  },
  performance: { now: () => current.clock },
  setTimeout(callback, milliseconds) {
    const timer = { callback, at: current.clock + milliseconds, cleared: false, unref() {} };
    current.timers.push(timer);
    return timer;
  },
  clearTimeout(timer) {
    if (timer) timer.cleared = true;
  },
};
const flowUrl = new URL("../oauth-flow.mjs", import.meta.url).href;
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === flowUrl) {
      if (specifier === "@modelcontextprotocol/client") return { url: "formy-unit:auth", shortCircuit: true };
      if (specifier === "./native-callback.mjs") return { url: "formy-unit:callback", shortCircuit: true };
      if (specifier === "node:perf_hooks") return { url: "formy-unit:clock", shortCircuit: true };
      if (specifier === "node:timers") return { url: "formy-unit:timers", shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    const exports = {
      "formy-unit:auth": ["auth"], "formy-unit:callback": ["startNativeCallback"],
      "formy-unit:clock": ["performance"], "formy-unit:timers": ["setTimeout", "clearTimeout"],
    }[url];
    if (exports) {
      return {
        format: "module", shortCircuit: true,
        source: exports.map(name =>
          `export const ${name} = globalThis[Symbol.for("formy.mcp.oauth-flow.unit-dependencies")].${name};`).join("\n"),
      };
    }
    return nextLoad(url, context);
  },
});
let authorizeActor;
let refreshCredentials;
let beginBrowserAuthorization;
let completeBrowserAuthorization;
let closeBrowserAuthorization;
try {
  ({
    authorizeActor, refreshCredentials, beginBrowserAuthorization, completeBrowserAuthorization, closeBrowserAuthorization,
  } = await import(flowUrl));
} finally {
  hooks.deregister();
  delete globalThis[slot];
}

function authorize(state, extra = {}) {
  return authorizeActor({
    backend: state.backend, actor: state.actor, http: state.http,
    fieldIds: state.fieldIds, totpCode: () => "123456", privateValues: state.privateValues,
    phase: () => {}, ...extra,
  });
}

function refresh(state, provider = state.provider, extra = {}) {
  return refreshCredentials({ backend: state.backend, http: state.http, privateValues: state.privateValues, provider, ...extra });
}

test("unit-mocked reader acquisition preserves return shape and the unchanged default scopes", async () => {
  const state = fixture();
  const result = await authorize(state);
  assert.deepEqual(Object.keys(result), ["provider", "browserToken", "connectionId", "receipt"]);
  assert.equal(result.provider, state.provider);
  assert.equal(result.connectionId, connectionId);
  assert.equal(result.receipt.oauth_profile, "reader");
  assert.equal(result.receipt.jwt_assertion, "decoded-wire-profile-only");
  assert.ok(state.calls.every(call => call.scope === readerScope));
  assert.deepEqual(state.decisions[0].authority, {
    account_grants: ["context.read"],
    workspaces: [{ workspace_id: 2, grants: ["forms.metadata.read"], forms: [{ form_id: 3, field_ids: ["name"] }] }],
  });
  assert.equal(state.callbackCloses, 1);
  const serialized = JSON.stringify(result.receipt);
  for (const value of [...state.privateValues, connectionId, clientId]) assert.equal(serialized.includes(value), false);
});

test("unit-mocked export acquisition selects exactly the frozen grants without inferred fields", async () => {
  const state = fixture("submission-export");
  state.fieldIds = ["name", "lines::amount"];
  state.afterDiscovery = () => state.fieldIds.push("not-selected");
  const result = await authorize(state, { profile: "submission-export" });
  assert.equal(result.receipt.oauth_profile, "submission-export");
  assert.ok(state.calls.every(call => call.scope === submissionExportScope));
  assert.deepEqual(state.decisions[0].authority, {
    account_grants: [],
    workspaces: [{
      workspace_id: 2,
      grants: ["data.export", "submissions.read", "operations.read", "artifacts.read", "data.sensitive.read"],
      forms: [{ form_id: 3, field_ids: ["name", "lines::amount"] }],
    }],
  });
});

test("unit-mocked cancellation profile adds only JobsCancel at the original consent selection", async () => {
  const state = fixture("submission-export-cancel");
  const result = await authorize(state, { profile: state.profile });
  assert.equal(result.receipt.oauth_profile, "submission-export-cancel");
  assert.ok(state.calls.every(call => call.scope === submissionExportCancelScope));
  assert.deepEqual(state.decisions[0].authority, {
    account_grants: [],
    workspaces: [{
      workspace_id: 2,
      grants: ["data.export", "submissions.read", "operations.read", "artifacts.read", "data.sensitive.read", "operations.cancel"],
      forms: [{ form_id: 3, field_ids: ["name"] }],
    }],
  });
});

test("rejects unknown profiles and invalid selections before acquiring callback or auth resources", async () => {
  for (const extra of [{ profile: "arbitrary" }, { profile: null }, { profile: {} }, { fieldIds: [] }]) {
    const state = fixture();
    await assert.rejects(authorize(state, extra), ConsumerFailure);
    assert.equal(state.callbackStarts, 0);
    assert.equal(state.calls.length, 0);
  }
});

test("closes acquired callbacks even when provider construction or authentication fails", async () => {
  for (const failure of ["constructor", "auth"]) {
    const state = fixture();
    if (failure === "constructor") state.redirectUrl = "https://not-a-native-callback.example.test";
    else state.authFailure = true;
    await assert.rejects(authorize(state), ConsumerFailure);
    assert.equal(state.callbackStarts, 1);
    assert.equal(state.callbackCloses, 1);
  }
});

test("never binds a provider whose exchanged token still has the old audience profile", async () => {
  const state = fixture();
  state.issuedClaims = { aud: clientId };
  await assert.rejects(authorize(state), ConsumerFailure);
  assert.equal(state.callbackCloses, 1);
  assert.ok(state.privateValues.has(state.provider.tokens().access_token));
  await assert.rejects(refresh(state), ConsumerFailure);
  assert.equal(state.refreshes, 0);
});

test("does not publish a refresh binding when acquired callback cleanup fails", async () => {
  const state = fixture();
  state.closeFailure = true;
  await assert.rejects(authorize(state), ConsumerFailure);
  assert.equal(state.callbackCloses, 1);
  await assert.rejects(refresh(state), ConsumerFailure);
  assert.equal(state.refreshes, 0);
});

test("refreshes each exact profile and returns oldTokens without profile overrides", async () => {
  for (const profile of ["reader", "submission-export", "submission-export-cancel"]) {
    const state = fixture(profile);
    await authorize(state, { profile });
    const old = state.provider.tokens();
    await assert.rejects(refresh(state, state.provider, { profile: "reader" }), ConsumerFailure);
    await assert.rejects(refresh(state, state.provider, { scope: readerScope }), ConsumerFailure);
    await assert.rejects(refresh(state, state.provider, { [Symbol("scope")]: readerScope }), ConsumerFailure);
    assert.equal(state.refreshes, 0);
    const returned = await refresh(state);
    assert.deepEqual(returned, old);
    assert.equal(state.calls.at(-1).scope, state.scope);
    assert.equal(state.calls.at(-1).resource, `${origin}/mcp`);
    assert.notEqual(state.provider.tokens().access_token, old.access_token);
    assert.notEqual(state.provider.tokens().refresh_token, old.refresh_token);
    assert.ok(state.privateValues.has(state.provider.tokens().access_token));
    returned.access_token = "changed-unit-copy";
    assert.notEqual(state.provider.tokens().access_token, returned.access_token);
  }
});

test("does not accept a fabricated or copied provider as a default reader refresh", async () => {
  const state = fixture();
  await authorize(state);
  const copied = new MemoryOAuthProvider(origin, redirectUrl);
  copied.saveClientInformation(state.provider.clientInformation());
  copied.saveDiscoveryState(state.provider.discoveryState());
  copied.saveTokens(state.provider.tokens());
  await assert.rejects(refresh(state, copied), ConsumerFailure);
  await assert.rejects(refresh(state, {}), ConsumerFailure);
  assert.equal(state.refreshes, 0);
});

test("refuses changed origin, registration, discovery or token profile before refresh I/O", async () => {
  for (const mutation of ["backend", "provider", "client", "discovery", "token"]) {
    const state = fixture("submission-export");
    await authorize(state, { profile: state.profile });
    if (mutation === "backend") state.backend.origin = "https://localhost:45002";
    if (mutation === "provider") state.provider.origin = "https://localhost:45002";
    if (mutation === "client") state.provider.saveClientInformation({ issuer: origin, client_id: connectionId });
    if (mutation === "discovery") state.provider.invalidateCredentials("discovery");
    if (mutation === "token") state.provider.saveTokens(tokens(readerScope));
    await assert.rejects(refresh(state), ConsumerFailure);
    assert.equal(state.refreshes, 0);
  }
});

test("rejects concurrent refresh without disrupting the first bound refresh", async () => {
  const state = fixture("submission-export");
  await authorize(state, { profile: state.profile });
  let release;
  state.waitForRefresh = new Promise(resolve => { release = resolve; });
  const first = refresh(state);
  await assert.rejects(refresh(state), ConsumerFailure);
  assert.equal(state.refreshes, 1);
  release();
  await first;
  state.waitForRefresh = undefined;
  await refresh(state);
  assert.equal(state.refreshes, 2);
  assert.ok(state.calls.every(call => call.scope === submissionExportScope));
});

test("fails closed and retires the binding after unsuccessful, changed or nonrotating refresh", async () => {
  for (const failure of ["scope", "audience", "identity", "network", "rotation", "redirect"]) {
    const state = fixture("submission-export");
    await authorize(state, { profile: state.profile });
    if (failure === "scope") state.refreshScope = readerScope;
    if (failure === "audience") state.refreshedClaims = { aud: clientId };
    if (failure === "identity") state.duringRefresh = () => {
      state.provider.saveClientInformation({ issuer: origin, client_id: connectionId });
    };
    if (failure === "network") state.refreshFailure = true;
    if (failure === "rotation") state.keepTokens = true;
    if (failure === "redirect") state.refreshResult = "REDIRECT";
    await assert.rejects(refresh(state), ConsumerFailure);
    assert.equal(state.refreshes, 1);
    assert.ok(state.privateValues.has(state.provider.tokens().access_token));
    await assert.rejects(refresh(state), ConsumerFailure);
    assert.equal(state.refreshes, 1);
  }
});

test("cannot upgrade an export-only provider to cancellation or silently narrow a cancellation provider", async () => {
  for (const [profile, scope] of [
    ["submission-export", submissionExportCancelScope], ["submission-export-cancel", submissionExportScope],
  ]) {
    const state = fixture(profile);
    await authorize(state, { profile });
    await assert.rejects(refresh(state, state.provider, { profile: "submission-export-cancel" }), ConsumerFailure);
    assert.equal(state.refreshes, 0);
    state.refreshScope = scope;
    await assert.rejects(refresh(state), ConsumerFailure);
    assert.equal(state.refreshes, 1);
    await assert.rejects(refresh(state), ConsumerFailure);
    assert.equal(state.refreshes, 1);
  }
});

function beginBrowser(state, extra = {}) {
  return beginBrowserAuthorization({
    backend: state.backend, http: state.http, privateValues: state.privateValues,
    phase: () => {}, profile: state.profile, ...extra,
  });
}

function receiveBrowserCallback(state, denied = false) {
  state.callbackResponse.resolve(new URLSearchParams({
    [denied ? "error" : "code"]: denied ? "access_denied" : "unit-code",
    state: state.provider.state(), iss: origin,
  }));
}

test("browser begin exposes only private navigation and an opaque attempt, never HTTP login or consent", async () => {
  for (const profile of ["reader", "submission-export", "submission-export-cancel"]) {
    const state = fixture(profile);
    const opened = await beginBrowser(state);
    assert.deepEqual(Object.keys(opened), ["handle", "authorizationUrl", "callbackOrigin", "completionUrl"]);
    assert.equal(Object.getPrototypeOf(opened.handle), null);
    assert.equal(Object.isFrozen(opened.handle), true);
    assert.ok(opened.authorizationUrl instanceof URL);
    assert.ok(opened.completionUrl instanceof URL);
    assert.equal(opened.completionUrl.href, `${opened.callbackOrigin}/complete`);
    assert.equal(opened.authorizationUrl.searchParams.get("state"), state.provider.state());
    assert.equal(state.armed.state, state.provider.state());
    assert.equal(state.calls.length, 1);
    assert.equal(state.calls[0].scope, state.scope);
    assert.deepEqual(state.httpCalls, []);
    await closeBrowserAuthorization(opened.handle);
    assert.equal(state.callbackCloses, 1);
    assert.equal(state.provider.clientInformation(), undefined);
  }
});

test("browser cancellation-profile acquisition binds the same provider and scope from initial authorization", async () => {
  const state = fixture("submission-export-cancel");
  const opened = await beginBrowser(state);
  const completing = completeBrowserAuthorization(opened.handle);
  await state.responseWaitStarted.promise;
  receiveBrowserCallback(state);
  await state.exchangeFinished.promise;
  state.callbackLanding.resolve();
  const result = await completing;
  assert.equal(result.provider, state.provider);
  assert.equal(result.receipt.oauth_profile, "submission-export-cancel");
  await refresh(state);
  assert.ok(state.calls.every(call => call.scope === submissionExportCancelScope));
  assert.deepEqual(state.httpCalls, []);
  assert.deepEqual(state.decisions, []);
  await closeBrowserAuthorization(opened.handle);
});

test("browser success publishes the same provider only after landing AND successful listener cleanup", async () => {
  const state = fixture("submission-export");
  state.closeGate = deferred();
  const opened = await beginBrowser(state);
  let settled = false;
  const completing = completeBrowserAuthorization(opened.handle).then(value => {
    settled = true;
    return value;
  });
  await state.responseWaitStarted.promise;
  receiveBrowserCallback(state);
  await state.exchangeFinished.promise;
  assert.equal(state.callbackCloses, 0);
  assert.equal(settled, false);
  await assert.rejects(refresh(state), ConsumerFailure);
  state.callbackLanding.resolve();
  await state.closeStarted.promise;
  assert.equal(settled, false);
  await assert.rejects(refresh(state), ConsumerFailure);
  state.closeGate.resolve();
  const result = await completing;
  assert.equal(result.outcome, "authorized");
  assert.equal(result.provider, state.provider);
  assert.equal(result.receipt.callback_landing_served, true);
  assert.equal(result.receipt.jwt_audience, "configured-resource-string");
  assert.equal(result.receipt.real_mfa, undefined);
  assert.equal(result.browserToken, undefined);
  assert.deepEqual(state.httpCalls, []);
  const receipt = JSON.stringify(result.receipt);
  for (const value of [...state.privateValues, clientId]) assert.equal(receipt.includes(value), false);
  const old = state.provider.tokens();
  await closeBrowserAuthorization(opened.handle);
  assert.deepEqual(state.provider.tokens(), old);
  await refresh(state);
  assert.equal(state.calls.at(-1).scope, submissionExportScope);
  assert.equal(state.callbackCloses, 1);
  await assert.rejects(completeBrowserAuthorization(opened.handle), ConsumerFailure);
});

test("browser denial still waits for real landing and never exchanges or publishes a provider", async () => {
  const state = fixture();
  const opened = await beginBrowser(state);
  let settled = false;
  const completing = completeBrowserAuthorization(opened.handle).then(value => {
    settled = true;
    return value;
  });
  await state.responseWaitStarted.promise;
  receiveBrowserCallback(state, true);
  await state.landingWaitStarted.promise;
  assert.equal(state.calls.length, 1);
  assert.equal(state.callbackCloses, 0);
  assert.equal(settled, false);
  state.callbackLanding.resolve();
  const result = await completing;
  assert.deepEqual(Object.keys(result), ["outcome", "receipt"]);
  assert.equal(result.outcome, "denied");
  assert.equal(result.receipt.callback_landing_served, true);
  assert.equal(result.receipt.jwt_audience, undefined);
  assert.equal(result.receipt.real_mfa, undefined);
  assert.equal(state.provider.tokens(), undefined);
  assert.equal(state.provider.clientInformation(), undefined);
  await closeBrowserAuthorization(opened.handle);
  await assert.rejects(refresh(state), ConsumerFailure);
  assert.equal(state.callbackCloses, 1);
});

test("browser attempts reject foreign, copied, closed and concurrently completed handles", async () => {
  for (const handle of [{}, null, "not-an-attempt"]) {
    await assert.rejects(completeBrowserAuthorization(handle), ConsumerFailure);
    await assert.rejects(closeBrowserAuthorization(handle), ConsumerFailure);
  }
  const state = fixture();
  const opened = await beginBrowser(state);
  await assert.rejects(completeBrowserAuthorization(structuredClone(opened.handle)), ConsumerFailure);
  const completing = assert.rejects(completeBrowserAuthorization(opened.handle), ConsumerFailure);
  await state.responseWaitStarted.promise;
  await assert.rejects(completeBrowserAuthorization(opened.handle), ConsumerFailure);
  await closeBrowserAuthorization(opened.handle);
  await completing;
  await assert.rejects(completeBrowserAuthorization(opened.handle), ConsumerFailure);
  await closeBrowserAuthorization(opened.handle);
  assert.equal(state.callbackCloses, 1);
});

test("browser close cancels both landing and SDK exchange and scrubs a late SDK continuation", async context => {
  const state = fixture();
  state.exchangeGate = deferred();
  const opened = await beginBrowser(state);
  const original = state.provider.invalidateCredentials.bind(state.provider);
  const lateScrub = deferred();
  context.mock.method(state.provider, "invalidateCredentials", scope => {
    const hadTokens = state.provider.tokens() !== undefined;
    original(scope);
    if (hadTokens) lateScrub.resolve();
  });
  const completing = assert.rejects(completeBrowserAuthorization(opened.handle), ConsumerFailure);
  await state.responseWaitStarted.promise;
  receiveBrowserCallback(state);
  await state.exchangeStarted.promise;
  const signal = state.waits.find(wait => wait.kind === "landing").signal;
  await closeBrowserAuthorization(opened.handle);
  assert.equal(signal.aborted, true);
  await completing;
  assert.equal(state.provider.tokens(), undefined);
  state.exchangeGate.resolve();
  await lateScrub.promise;
  assert.equal(state.provider.tokens(), undefined);
  assert.equal(state.provider.clientInformation(), undefined);
  assert.equal(state.callbackCloses, 1);
  await assert.rejects(refresh(state), ConsumerFailure);
});

test("browser close while normal cleanup is in flight prevents provider transfer", async () => {
  const state = fixture();
  state.closeGate = deferred();
  const opened = await beginBrowser(state);
  const completing = assert.rejects(completeBrowserAuthorization(opened.handle), ConsumerFailure);
  await state.responseWaitStarted.promise;
  receiveBrowserCallback(state);
  await state.exchangeFinished.promise;
  state.callbackLanding.resolve();
  await state.closeStarted.promise;
  const closed = closeBrowserAuthorization(opened.handle);
  state.closeGate.resolve();
  await closed;
  await completing;
  assert.equal(state.provider.tokens(), undefined);
  await assert.rejects(refresh(state), ConsumerFailure);
  assert.equal(state.callbackCloses, 1);
});

test("browser cleanup failure is not converted into authorized or denied success", async () => {
  for (const denied of [false, true]) {
    const state = fixture();
    state.closeFailure = true;
    const opened = await beginBrowser(state);
    const completing = assert.rejects(completeBrowserAuthorization(opened.handle), ConsumerFailure);
    await state.responseWaitStarted.promise;
    receiveBrowserCallback(state, denied);
    await state.landingWaitStarted.promise;
    state.callbackLanding.resolve();
    await completing;
    assert.equal(state.provider.tokens(), undefined);
    assert.equal(state.provider.clientInformation(), undefined);
    await assert.rejects(closeBrowserAuthorization(opened.handle), ConsumerFailure);
    await assert.rejects(refresh(state), ConsumerFailure);
    assert.equal(state.callbackCloses, 1);
  }
});

test("browser callback and landing waits consume the same original180s attempt deadline", async () => {
  const state = fixture();
  const opened = await beginBrowser(state);
  state.advance(100000);
  const completing = assert.rejects(completeBrowserAuthorization(opened.handle), ConsumerFailure);
  await state.responseWaitStarted.promise;
  assert.equal(state.waits[0].timeoutMs, 80000);
  state.advance(50000);
  receiveBrowserCallback(state);
  await state.exchangeFinished.promise;
  assert.equal(state.waits.find(wait => wait.kind === "landing").timeoutMs, 30000);
  state.advance(30000);
  await completing;
  await closeBrowserAuthorization(opened.handle);
  assert.equal(state.provider.tokens(), undefined);
  assert.equal(state.callbackCloses, 1);
  state.callbackLanding.resolve();
  await assert.rejects(completeBrowserAuthorization(opened.handle), ConsumerFailure);
});

test("browser discovery and cleanup cannot extend the original deadline", async () => {
  const state = fixture();
  state.discoveryGate = deferred();
  const beginning = assert.rejects(beginBrowser(state), ConsumerFailure);
  await state.discoveryStarted.promise;
  state.advance(180000);
  await beginning;
  assert.equal(state.callbackCloses, 1);
  state.discoveryGate.resolve();

  const next = fixture();
  next.closeGate = deferred();
  const opened = await beginBrowser(next);
  const completing = assert.rejects(completeBrowserAuthorization(opened.handle), ConsumerFailure);
  await next.responseWaitStarted.promise;
  receiveBrowserCallback(next);
  await next.exchangeFinished.promise;
  next.callbackLanding.resolve();
  await next.closeStarted.promise;
  next.advance(180000);
  await completing;
  next.closeGate.resolve();
  await next.callbackCloseResult;
  await closeBrowserAuthorization(opened.handle);
  assert.equal(next.provider.tokens(), undefined);
});

test("browser exchange failures do not close an in-flight landing or publish refresh authority", async () => {
  for (const failure of ["exchange", "issuer", "identity"]) {
    const state = fixture();
    if (failure === "exchange") state.exchangeFailure = true;
    if (failure === "issuer") state.issuedClaims = { aud: clientId };
    const opened = await beginBrowser(state);
    const completing = assert.rejects(completeBrowserAuthorization(opened.handle), ConsumerFailure);
    await state.responseWaitStarted.promise;
    receiveBrowserCallback(state);
    await state.exchangeStarted.promise;
    if (failure === "identity") state.backend.origin = "https://localhost:45002";
    assert.equal(state.callbackCloses, 0);
    state.callbackLanding.resolve();
    await completing;
    assert.equal(state.provider.tokens(), undefined);
    await assert.rejects(refresh(state), ConsumerFailure);
    assert.equal(state.callbackCloses, 1);
  }
});

test("browser begin refuses scope, identity, approval and unapproved-profile inputs before callback acquisition", async () => {
  for (const extra of [
    { profile: "submission-export-unapproved" }, { profile: null }, { scope: "operations.cancel" },
    { actor: {} }, { browserToken: "unit-browser-token" }, { connectionId }, { approved: true }, { landed: true },
  ]) {
    const state = fixture();
    await assert.rejects(beginBrowser(state, extra), ConsumerFailure);
    assert.equal(state.callbackStarts, 0);
    assert.equal(state.calls.length, 0);
  }
});
