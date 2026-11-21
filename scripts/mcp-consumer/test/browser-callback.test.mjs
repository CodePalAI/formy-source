import assert from "node:assert/strict";
import { request, ServerResponse } from "node:http";
import { performance } from "node:perf_hooks";
import test from "node:test";
import { startNativeCallback } from "../native-callback.mjs";
import { ConsumerFailure } from "../support.mjs";

const binding = { state: "a".repeat(64), issuer: "https://localhost:45000", issParameterSupported: true };
const waitOptions = { timeoutMs: 2000 };

function hit(callback, path, headers = {}) {
  const url = new URL(callback.redirectUrl);
  return new Promise((resolve, reject) => {
    const req = request({
      hostname: "127.0.0.1", port: url.port, method: "GET", path, agent: false,
      headers: { Host: url.host, ...headers },
    }, response => {
      const chunks = [];
      response.on("data", chunk => chunks.push(chunk));
      response.on("error", reject);
      response.on("end", () => resolve({
        status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks).toString(),
      }));
    });
    req.once("error", reject);
    req.setTimeout(2000, () => req.destroy(new Error("Unit callback request timed out.")));
    req.end();
  });
}

function callbackPath(outcome = "code", changed = {}) {
  const parameters = new URLSearchParams({
    [outcome]: outcome === "code" ? "unit-authorization-code" : "access_denied",
    ...(outcome === "error" ? { error_description: "The authorization request was denied." } : {}),
    state: binding.state, iss: binding.issuer, ...changed,
  });
  return `/callback?${parameters}`;
}

test("browser callback and real queryless landing are distinct events for authorization and denial", { timeout: 10000 }, async () => {
  for (const outcome of ["code", "error"]) {
    const callback = await startNativeCallback({ delivery: "browser" });
    try {
      assert.equal(callback.follow, undefined);
      callback.arm(binding);
      let landed = false;
      const landing = callback.waitForLanding(waitOptions).then(() => { landed = true; });
      const response = callback.waitForResponse(waitOptions);
      const redirect = await hit(callback, callbackPath(outcome));
      assert.equal(redirect.status, 303);
      assert.equal(redirect.headers.location, "/complete");
      assert.equal(redirect.headers["referrer-policy"], "no-referrer");
      assert.equal(redirect.headers["cache-control"], "private, no-store, max-age=0");
      assert.equal((await response).get(outcome), outcome === "code" ? "unit-authorization-code" : "access_denied");
      assert.equal(landed, false);
      const completed = await hit(callback, "/complete");
      await landing;
      assert.equal(completed.status, 200);
      assert.equal(completed.body, "Authorization response received.");
      assert.equal(completed.headers["content-security-policy"], "default-src 'none'; frame-ancestors 'none'; sandbox");
      assert.equal(completed.headers["set-cookie"], undefined);
      assert.equal(completed.body.includes("unit-authorization-code"), false);
      assert.equal(landed, true);
      assert.equal((await hit(callback, "/complete")).status, 400);
    } finally {
      await callback.close();
      await callback.close();
    }
  }
});

test("landing waits for the owned response finish, not merely receipt of its GET", { timeout: 10000 }, async context => {
  const callback = await startNativeCallback({ delivery: "browser" });
  const port = Number(new URL(callback.redirectUrl).port);
  const original = ServerResponse.prototype.emit;
  let release;
  let reached;
  const finishReached = new Promise(resolve => { reached = resolve; });
  const emit = context.mock.method(ServerResponse.prototype, "emit", function (event, ...argumentsValue) {
    if (event === "finish" && this.req?.url === "/complete" && this.req.socket.localPort === port) {
      release = () => original.call(this, event, ...argumentsValue);
      reached();
      return true;
    }
    return original.call(this, event, ...argumentsValue);
  });
  try {
    callback.arm(binding);
    await hit(callback, callbackPath());
    await callback.waitForResponse(waitOptions);
    let settled = false;
    const landing = callback.waitForLanding(waitOptions).then(() => { settled = true; });
    const response = hit(callback, "/complete");
    await finishReached;
    assert.equal(settled, false);
    release();
    release = undefined;
    await landing;
    assert.equal((await response).status, 200);
  } finally {
    release?.();
    emit.mock.restore();
    await callback.close();
  }
});

test("early, foreign, aliased or query-bearing landings cannot satisfy the landing condition", { timeout: 10000 }, async () => {
  const cases = [
    ["/complete", {}], ["/complete?", {}], ["/complete?landed=true", {}],
    ["/callback/../complete", {}], ["/complete", { Host: "another.example.test" }],
    ["/complete", { Cookie: "unit=not-authority" }],
  ];
  for (const [path, headers] of cases) {
    const callback = await startNativeCallback({ delivery: "browser" });
    try {
      callback.arm(binding);
      let settled = false;
      const landing = callback.waitForLanding(waitOptions).then(() => { settled = true; });
      assert.equal((await hit(callback, path, headers)).status, 400);
      assert.equal(settled, false);
      await hit(callback, callbackPath());
      await callback.waitForResponse(waitOptions);
      assert.equal(settled, false);
      await hit(callback, "/complete");
      await landing;
    } finally {
      await callback.close();
    }
  }
});

test("browser callbacks require exact state/issuer and exclusive bounded code or denial", { timeout: 10000 }, async () => {
  const bad = [
    callbackPath("code", { state: "b".repeat(64) }),
    callbackPath("code", { iss: "https://another.example.test" }),
    `${callbackPath()}&code=duplicate`,
    `${callbackPath()}&error=access_denied`,
    callbackPath("error", { error: "server_error" }),
    callbackPath("code", { code: "" }),
  ];
  for (const path of bad) {
    const callback = await startNativeCallback({ delivery: "browser" });
    try {
      callback.arm(binding);
      assert.throws(() => callback.arm(binding), ConsumerFailure);
      assert.equal((await hit(callback, path)).status, 400);
      assert.equal((await hit(callback, "/complete")).status, 400);
      await hit(callback, callbackPath());
      const received = await callback.waitForResponse(waitOptions);
      assert.equal(received.get("state"), binding.state);
      assert.equal((await hit(callback, callbackPath())).status, 400);
      await hit(callback, "/complete");
      await callback.waitForLanding(waitOptions);
    } finally {
      await callback.close();
    }
  }
});

test("accepts the actual first-party denial description only as bounded non-rendered metadata", { timeout: 10000 }, async () => {
  const callback = await startNativeCallback({ delivery: "browser" });
  try {
    callback.arm(binding);
    for (const path of [
      callbackPath("code", { error_description: "not-a-denial" }),
      callbackPath("error", { error_description: "x".repeat(1025) }),
      callbackPath("error", { error_description: "unit-description\n" }),
    ]) assert.equal((await hit(callback, path)).status, 400);
    const redirect = await hit(callback, callbackPath("error", { error_description: "unit-private-description" }));
    assert.equal(redirect.status, 303);
    assert.equal(redirect.headers.location, "/complete");
    assert.equal((await callback.waitForResponse(waitOptions)).get("error"), "access_denied");
    const response = await hit(callback, "/complete");
    await callback.waitForLanding(waitOptions);
    assert.equal(response.body.includes("unit-private-description"), false);
    assert.equal(Object.values(response.headers).join(" ").includes("unit-private-description"), false);
  } finally {
    await callback.close();
  }
});

test("close aborts both pending waits and releases the real listener", { timeout: 10000 }, async () => {
  const callback = await startNativeCallback({ delivery: "browser" });
  callback.arm(binding);
  const response = assert.rejects(callback.waitForResponse(waitOptions), ConsumerFailure);
  const landing = assert.rejects(callback.waitForLanding(waitOptions), ConsumerFailure);
  await callback.close();
  await Promise.all([response, landing]);
  await callback.close();
  await assert.rejects(hit(callback, "/complete"));
  await assert.rejects(callback.waitForLanding(waitOptions), ConsumerFailure);
});

test("aborted or separately timed waits cannot manufacture a callback or landing", { timeout: 10000 }, async () => {
  const callback = await startNativeCallback({ delivery: "browser" });
  try {
    callback.arm(binding);
    const abort = new AbortController();
    const response = assert.rejects(callback.waitForResponse({ timeoutMs: 2000, signal: abort.signal }), ConsumerFailure);
    const landing = assert.rejects(callback.waitForLanding({ timeoutMs: 2000, signal: abort.signal }), ConsumerFailure);
    abort.abort();
    await Promise.all([response, landing]);
    await assert.rejects(callback.waitForResponse({ timeoutMs: 1 }), ConsumerFailure);
    await assert.rejects(callback.waitForLanding({ timeoutMs: 0 }), ConsumerFailure);
    await assert.rejects(callback.waitForLanding({ timeoutMs: 180001 }), ConsumerFailure);
  } finally {
    await callback.close();
  }
});

test("a later wait cannot reset the original180s lifetime, even after the landing was served", { timeout: 10000 }, async context => {
  let clock = 0;
  context.mock.method(performance, "now", () => clock);
  const callback = await startNativeCallback({ delivery: "browser" });
  try {
    callback.arm(binding);
    await hit(callback, callbackPath());
    await callback.waitForResponse(waitOptions);
    await hit(callback, "/complete");
    await callback.waitForLanding(waitOptions);
    clock = 180001;
    await assert.rejects(callback.waitForResponse({ timeoutMs: 180000 }), ConsumerFailure);
    await assert.rejects(callback.waitForLanding({ timeoutMs: 180000 }), ConsumerFailure);
    assert.equal((await hit(callback, "/complete")).status, 400);
  } finally {
    await callback.close();
  }
});
