import { auth } from "@modelcontextprotocol/client";
import { performance } from "node:perf_hooks";
import { setTimeout, clearTimeout } from "node:timers";
import { MemoryOAuthProvider } from "./oauth-provider.mjs";
import { startNativeCallback } from "./native-callback.mjs";
import { assertIssuedTokenProfile } from "./issuer-profile.mjs";
import { requireOAuthProfile } from "./oauth-profiles.mjs";
import { ConsumerFailure, check } from "./support.mjs";

export { readerScope, submissionExportScope, submissionExportCancelScope } from "./oauth-profiles.mjs";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const authorizations = new WeakMap();
const browserAttempts = new WeakMap();
const browserLifetime = 180000;

export function scopedSelection(actor, fieldIds, profile = "reader") {
  const selected = requireOAuthProfile(profile);
  check(
    Number.isSafeInteger(actor?.workspace_id) && actor.workspace_id > 0
      && Number.isSafeInteger(actor.form_id) && actor.form_id > 0
      && Array.isArray(fieldIds) && fieldIds.length > 0 && fieldIds.length <= 200
      && fieldIds.every(value => typeof value === "string" && value.length > 0 && value.length <= 128)
      && new Set(fieldIds).size === fieldIds.length,
    "BACKEND_CONTRACT",
  );
  return {
    account_grants: [...selected.accountGrants],
    workspaces: [{
      workspace_id: actor.workspace_id,
      grants: [...selected.workspaceGrants],
      forms: [{ form_id: actor.form_id, field_ids: [...fieldIds] }],
    }],
  };
}

export function browserHeaders(origin, browserToken) {
  return {
    Accept: "application/json",
    "Content-Type": "application/json",
    Origin: origin,
    ...(browserToken ? { Authorization: `Bearer ${browserToken}` } : {}),
  };
}

export async function browserJson(http, origin, path, body, browserToken, status = 200) {
  const response = await http.fetch(new URL(path, origin), {
    method: "POST",
    headers: browserHeaders(origin, browserToken),
    body: JSON.stringify(body),
  });
  check(response.status === status && response.headers.get("content-type")?.includes("application/json"), "AUTHORIZATION");
  const json = await response.json();
  check(json && typeof json === "object" && !Array.isArray(json), "AUTHORIZATION");
  return json;
}

function recordTokens(tokens, privateValues) {
  check(
    privateValues instanceof Set && tokens !== null && typeof tokens === "object"
      && ["access_token", "refresh_token"].every(name => typeof tokens[name] === "string"
        && tokens[name].length > 0 && Buffer.byteLength(tokens[name]) <= 16384),
    "OAUTH_PROVIDER",
  );
  privateValues.add(tokens.access_token);
  privateValues.add(tokens.refresh_token);
}

function assertIdentity(provider, backend, identity) {
  const client = provider.clientInformation();
  const discovery = provider.discoveryState();
  check(
    backend?.origin === identity.origin && provider.origin === identity.origin
      && client?.client_id === identity.protocolClientId && client?.issuer === identity.issuer
      && discovery?.authorizationServerUrl === identity.issuer
      && discovery?.authorizationServerMetadata?.issuer === identity.issuer
      && discovery?.resourceMetadata?.resource === identity.resource,
    "OAUTH_PROVIDER",
  );
}

function assertTokens(tokens, identity) {
  return assertIssuedTokenProfile({
    accessToken: tokens?.access_token,
    responseScope: tokens?.scope,
    issuer: identity.issuer,
    resource: identity.resource,
    protocolClientId: identity.protocolClientId,
    profile: identity.profile,
  });
}

export async function authorizeActor({
  backend, actor, http, fieldIds, totpCode, privateValues, phase, profile = "reader",
}) {
  const selected = requireOAuthProfile(profile);
  const selection = scopedSelection(actor, fieldIds, profile);
  const origin = backend?.origin;
  check(
    typeof origin === "string" && URL.canParse(origin) && new URL(origin).origin === origin
      && new URL(origin).protocol === "https:" && privateValues instanceof Set
      && typeof phase === "function" && typeof totpCode === "function",
    "BACKEND_CONTRACT",
  );
  const callback = await startNativeCallback();
  let identity;
  let result;
  try {
    const provider = new MemoryOAuthProvider(origin, callback.redirectUrl);
    const options = {
      serverUrl: new URL("/mcp", origin),
      scope: selected.scope,
      fetchFn: http.fetch,
    };
    phase("oauth-discovery");
    check(await auth(provider, options) === "REDIRECT", "AUTHORIZATION");
    privateValues.add(provider.state());
    privateValues.add(provider.codeVerifier());
    const client = provider.clientInformation();
    check(uuid.test(client?.client_id), "OAUTH_PROVIDER");
    const authorization = provider.authorizationUrl();
    check(authorization.searchParams.get("resource") === `${backend.origin}/mcp`, "OAUTH_PROVIDER");
    check(authorization.searchParams.get("client_id") === client.client_id, "OAUTH_PROVIDER");
    check(authorization.searchParams.get("redirect_uri") === callback.redirectUrl, "CALLBACK");

    phase("oauth-login");
    const pendingLogin = await browserJson(http, backend.origin, "/api/login", {
      email: actor.email, password: actor.password, remember: false,
    }, undefined, 422);
    check(pendingLogin.requires_2fa === true && typeof pendingLogin.pending_auth_token === "string", "AUTHORIZATION");
    privateValues.add(pendingLogin.pending_auth_token);
    const otp = await totpCode(actor);
    check(typeof otp === "string" && /^[0-9]{6}$/.test(otp), "BACKEND_CONTRACT");
    privateValues.add(JSON.stringify(otp));
    phase("oauth-mfa");
    const login = await browserJson(http, backend.origin, "/api/auth/two-factor/verify", {
      pending_auth_token: pendingLogin.pending_auth_token, code: otp,
    });
    check(typeof login.token === "string" && login.token.length <= 16384, "AUTHORIZATION");
    privateValues.add(login.token);

    phase("oauth-authorize");
    const started = await http.fetch(authorization, { headers: { Accept: "application/json" } });
    await started.body?.cancel();
    check(started.status === 302, "AUTHORIZATION");
    const consent = new URL(started.headers.get("location"));
    check(
      consent.origin === backend.origin && consent.pathname === "/settings/mcp/consent"
        && !consent.username && !consent.password,
      "AUTHORIZATION",
    );
    const requestId = consent.searchParams.get("request_id");
    const handoff = new URLSearchParams(consent.hash.slice(1)).get("handoff");
    check(uuid.test(requestId) && typeof handoff === "string" && handoff.length > 0 && handoff.length <= 512, "AUTHORIZATION");
    privateValues.add(handoff);
    phase("oauth-bind");
    const bound = await browserJson(http, backend.origin, `/mcp/consent-requests/${requestId}/bind`, {
      handoff,
    }, login.token);
    check(typeof bound.decision_token === "string" && bound.decision_token.length <= 512, "AUTHORIZATION");
    privateValues.add(bound.decision_token);
    phase("oauth-decision");
    const decided = await browserJson(http, backend.origin, `/mcp/consent-requests/${requestId}/decision`, {
      decision: "approve",
      decision_token: bound.decision_token,
      authority: selection,
    }, login.token);
    check(typeof decided.redirect_url === "string" && uuid.test(decided.connection_id), "AUTHORIZATION");
    phase("oauth-callback");
    const parameters = await callback.follow(decided.redirect_url, {
      state: provider.state(),
      issuer: backend.origin,
      issParameterSupported: provider.discoveryState().authorizationServerMetadata.authorization_response_iss_parameter_supported === true,
    });
    privateValues.add(parameters.get("code"));
    phase("oauth-exchange");
    check(await auth(provider, {
      ...options,
      authorizationCode: parameters.get("code"),
      iss: parameters.get("iss") ?? undefined,
    }) === "AUTHORIZED", "AUTHORIZATION");
    const tokens = provider.tokens();
    recordTokens(tokens, privateValues);
    identity = Object.freeze({
      profile: selected.name, origin, issuer: origin, resource: `${origin}/mcp`, protocolClientId: client.client_id,
    });
    assertIdentity(provider, backend, identity);
    const issuerReceipt = assertTokens(tokens, identity);
    result = {
      provider,
      browserToken: login.token,
      connectionId: decided.connection_id,
      receipt: {
        oauth_profile: selected.name,
        registration: "controlled-native-dcr-uuid",
        pkce: "S256",
        metadata_and_callback_issuer_checked: true,
        state_checked: true,
        authorization_resource_parameter_checked: true,
        native_callback_received: true,
        ...issuerReceipt,
        real_mfa: true,
      },
    };
  } finally {
    await callback.close();
  }
  authorizations.set(result.provider, { identity, refreshing: false });
  return result;
}

export async function refreshCredentials({ backend, http, provider, privateValues, ...unsupported }) {
  check(Reflect.ownKeys(unsupported).length === 0, "BACKEND_CONTRACT");
  const binding = authorizations.get(provider);
  check(binding !== undefined && !binding.refreshing && privateValues instanceof Set, "OAUTH_PROVIDER");
  assertIdentity(provider, backend, binding.identity);
  const oldTokens = provider.tokens();
  assertTokens(oldTokens, binding.identity);
  binding.refreshing = true;
  try {
    const result = await auth(provider, {
      serverUrl: new URL(binding.identity.resource),
      scope: requireOAuthProfile(binding.identity.profile).scope,
      fetchFn: http.fetch,
    });
    const tokens = provider.tokens();
    recordTokens(tokens, privateValues);
    check(result === "AUTHORIZED", "AUTHORIZATION");
    assertIdentity(provider, backend, binding.identity);
    assertTokens(tokens, binding.identity);
    check(
      tokens.access_token !== oldTokens.access_token && tokens.refresh_token !== oldTokens.refresh_token,
      "AUTHORIZATION",
    );
    return oldTokens;
  } catch (error) {
    authorizations.delete(provider);
    throw error;
  } finally {
    binding.refreshing = false;
  }
}

function browserAttempt(handle) {
  const attempt = browserAttempts.get(handle);
  check(attempt !== undefined, "CALLBACK");
  return attempt;
}

function browserRemaining(attempt) {
  check(!attempt.cancelled && !attempt.abort.signal.aborted && performance.now() < attempt.deadline, "CALLBACK");
  return Math.min(browserLifetime, Math.ceil(attempt.deadline - performance.now()));
}

function boundedBrowserWait(attempt, promise, signal = attempt.abort.signal) {
  return new Promise((resolve, reject) => {
    const aborted = () => {
      signal.removeEventListener("abort", aborted);
      reject(new ConsumerFailure("CALLBACK"));
    };
    signal.addEventListener("abort", aborted, { once: true });
    Promise.resolve(promise).then(value => {
      signal.removeEventListener("abort", aborted);
      if (signal.aborted) aborted();
      else resolve(value);
    }, error => {
      signal.removeEventListener("abort", aborted);
      reject(error);
    });
    if (signal.aborted) aborted();
  });
}

function forgetBrowserCredentials(provider, privateValues) {
  const tokens = provider.tokens();
  for (const name of ["access_token", "refresh_token"]) {
    if (typeof tokens?.[name] === "string") privateValues.add(tokens[name]);
  }
  provider.invalidateCredentials("all");
}

function cleanupBrowserAttempt(attempt, cancel = false) {
  if (cancel && !attempt.transferred) {
    attempt.cancelled = true;
    attempt.preserve = false;
    attempt.abort.abort();
  }
  if (attempt.closing) return attempt.closing;
  attempt.closing = (async () => {
    try {
      await attempt.callback?.close();
    } catch (error) {
      attempt.cancelled = true;
      attempt.preserve = false;
      attempt.cleanupFailure = error;
      throw error;
    } finally {
      clearTimeout(attempt.expiration);
      if (!attempt.preserve && attempt.provider) {
        forgetBrowserCredentials(attempt.provider, attempt.privateValues);
      }
      attempt.closed = true;
      attempt.provider = undefined;
      attempt.callback = undefined;
      attempt.options = undefined;
      attempt.backend = undefined;
      attempt.privateValues = undefined;
      attempt.phase = undefined;
    }
  })();
  return attempt.closing;
}

function awaitBrowserCleanup(attempt, cancel = false) {
  const cleanup = cleanupBrowserAttempt(attempt, cancel);
  return attempt.closed ? cleanup : boundedBrowserWait(attempt, cleanup, attempt.deadlineAbort.signal);
}

function browserAuth(attempt, options) {
  const provider = attempt.provider;
  const privateValues = attempt.privateValues;
  const operation = Promise.resolve().then(() => {
    browserRemaining(attempt);
    return auth(provider, options);
  });
  return operation.finally(() => {
    // A cancelled fetch must not leave credentials saved by a late SDK continuation.
    if (attempt.cancelled && !attempt.transferred) forgetBrowserCredentials(provider, privateValues);
  });
}

export async function beginBrowserAuthorization({
  backend, http, privateValues, phase, profile = "reader", ...unsupported
}) {
  check(Reflect.ownKeys(unsupported).length === 0, "BACKEND_CONTRACT");
  const selected = requireOAuthProfile(profile);
  const origin = backend?.origin;
  check(
    typeof origin === "string" && URL.canParse(origin) && new URL(origin).origin === origin
      && new URL(origin).protocol === "https:" && typeof http?.fetch === "function"
      && privateValues instanceof Set && typeof phase === "function",
    "BACKEND_CONTRACT",
  );
  const attempt = {
    backend, privateValues, phase,
    abort: new AbortController(),
    deadlineAbort: new AbortController(),
    deadline: performance.now() + browserLifetime,
    cancelled: false, completed: false, closed: false, transferred: false, preserve: false,
  };
  attempt.expiration = setTimeout(() => {
    attempt.deadlineAbort.abort();
    cleanupBrowserAttempt(attempt, true).catch(error => { attempt.cleanupFailure = error; });
  }, browserLifetime);
  attempt.expiration.unref();
  try {
    const acquiring = startNativeCallback({ delivery: "browser" }).then(async callback => {
      if (attempt.cancelled) {
        await callback.close();
        throw new ConsumerFailure("CALLBACK");
      }
      attempt.callback = callback;
      return callback;
    });
    const callback = await boundedBrowserWait(attempt, acquiring);
    const provider = new MemoryOAuthProvider(origin, callback.redirectUrl);
    attempt.provider = provider;
    attempt.options = {
      serverUrl: new URL("/mcp", origin),
      scope: selected.scope,
      fetchFn(input, init = {}) {
        browserRemaining(attempt);
        return http.fetch(input, {
          ...init,
          signal: init.signal ? AbortSignal.any([attempt.abort.signal, init.signal]) : attempt.abort.signal,
        });
      },
    };
    phase("oauth-discovery");
    check(await boundedBrowserWait(attempt, browserAuth(attempt, attempt.options)) === "REDIRECT", "AUTHORIZATION");
    privateValues.add(provider.state());
    privateValues.add(provider.codeVerifier());
    const client = provider.clientInformation();
    check(uuid.test(client?.client_id), "OAUTH_PROVIDER");
    const authorizationUrl = provider.authorizationUrl();
    check(authorizationUrl.searchParams.get("resource") === `${origin}/mcp`
      && authorizationUrl.searchParams.get("client_id") === client.client_id
      && authorizationUrl.searchParams.get("redirect_uri") === callback.redirectUrl, "OAUTH_PROVIDER");
    attempt.identity = Object.freeze({
      profile: selected.name, origin, issuer: origin, resource: `${origin}/mcp`, protocolClientId: client.client_id,
    });
    assertIdentity(provider, backend, attempt.identity);
    const callbackOrigin = new URL(callback.redirectUrl).origin;
    const completionUrl = new URL(callback.completionUrl);
    check(completionUrl.href === `${callbackOrigin}/complete`, "CALLBACK");
    browserRemaining(attempt);
    callback.arm({
      state: provider.state(), issuer: origin,
      issParameterSupported: provider.discoveryState().authorizationServerMetadata.authorization_response_iss_parameter_supported === true,
    });
    const handle = Object.freeze(Object.create(null));
    browserAttempts.set(handle, attempt);
    return { handle, authorizationUrl, callbackOrigin, completionUrl };
  } catch (error) {
    await awaitBrowserCleanup(attempt, true);
    throw error;
  }
}

export async function completeBrowserAuthorization(handle) {
  const attempt = browserAttempt(handle);
  check(!attempt.completed && !attempt.closed && !attempt.closing, "CALLBACK");
  browserRemaining(attempt);
  attempt.completed = true;
  const provider = attempt.provider;
  const { backend, identity, privateValues, phase } = attempt;
  try {
    phase("oauth-callback");
    const parameters = await boundedBrowserWait(attempt, attempt.callback.waitForResponse({
      signal: attempt.abort.signal, timeoutMs: browserRemaining(attempt),
    }));
    const code = parameters.get("code");
    const denied = parameters.get("error") === "access_denied" && code === null;
    check(denied || (typeof code === "string" && code.length > 0 && !parameters.has("error")), "CALLBACK");
    if (!denied) privateValues.add(code);
    const landing = boundedBrowserWait(attempt, attempt.callback.waitForLanding({
      signal: attempt.abort.signal, timeoutMs: browserRemaining(attempt),
    }));
    const exchange = denied ? Promise.resolve() : (async () => {
      phase("oauth-exchange");
      check(await boundedBrowserWait(attempt, browserAuth(attempt, {
        ...attempt.options, authorizationCode: code, iss: parameters.get("iss") ?? undefined,
      })) === "AUTHORIZED", "AUTHORIZATION");
      recordTokens(provider.tokens(), privateValues);
      assertIdentity(provider, backend, identity);
      return assertTokens(provider.tokens(), identity);
    })();
    // Exchange completion (especially denial) must not tear down the browser's 303 landing.
    const outcomes = await Promise.allSettled([exchange, landing]);
    const failure = outcomes.find(outcome => outcome.status === "rejected");
    if (failure) throw failure.reason;
    browserRemaining(attempt);
    const receipt = {
      oauth_profile: identity.profile,
      registration: "controlled-native-dcr-uuid",
      pkce: "S256",
      metadata_and_callback_issuer_checked: true,
      state_checked: true,
      authorization_resource_parameter_checked: true,
      native_callback_received: true,
      callback_landing_served: true,
      ...(denied ? {} : outcomes[0].value),
    };
    attempt.preserve = !denied;
    await awaitBrowserCleanup(attempt);
    browserRemaining(attempt);
    if (denied) return { outcome: "denied", receipt };
    assertIdentity(provider, backend, identity);
    authorizations.set(provider, { identity, refreshing: false });
    attempt.transferred = true;
    return { outcome: "authorized", provider, receipt };
  } catch (error) {
    attempt.preserve = false;
    if (!attempt.transferred) forgetBrowserCredentials(provider, privateValues);
    await awaitBrowserCleanup(attempt, true);
    throw error;
  }
}

export async function closeBrowserAuthorization(handle) {
  const attempt = browserAttempt(handle);
  await awaitBrowserCleanup(attempt, true);
}
