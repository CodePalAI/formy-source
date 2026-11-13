import { createServer } from "node:http";
import { performance } from "node:perf_hooks";
import { Agent, fetch } from "undici";
import { IssuerMismatchError, validateAuthorizationResponseIssuer } from "@modelcontextprotocol/client";
import { check, ConsumerFailure } from "./support.mjs";

export async function startNativeCallback({ delivery = "http" } = {}) {
  check(delivery === "http" || delivery === "browser", "CALLBACK");
  const deadline = performance.now() + 180000;
  let expected;
  let received;
  let internalFailure;
  let redirectFinished = false;
  let landingStarted = false;
  let landed = false;
  let closing;
  let expiration;
  let requests = 0;
  let origin;
  const waiters = new Set();
  const dispatcher = delivery === "http"
    ? new Agent({ connections: 1, maxHeaderSize: 4096, maxResponseSize: 1024 }) : undefined;

  function fail(error) {
    internalFailure ??= error;
    for (const waiter of [...waiters]) waiter.finish(internalFailure);
  }

  function notify() {
    for (const waiter of [...waiters]) {
      if ((waiter.kind === "response" && redirectFinished) || (waiter.kind === "landing" && landed)) waiter.finish();
    }
  }

  function bind(binding) {
    check(
      binding !== null && typeof binding === "object"
        && typeof binding.state === "string" && binding.state.length === 64 && /^[a-f0-9]{64}$/.test(binding.state)
        && typeof binding.issuer === "string" && typeof binding.issParameterSupported === "boolean",
      "CALLBACK",
    );
    return Object.freeze({
      state: binding.state, issuer: binding.issuer, issParameterSupported: binding.issParameterSupported,
    });
  }

  function wait(kind, { signal, timeoutMs } = {}) {
    check(delivery === "browser" && expected !== undefined && !closing, "CALLBACK");
    check((signal === undefined || signal instanceof AbortSignal)
      && Number.isFinite(timeoutMs) && timeoutMs > 0 && timeoutMs <= 180000, "CALLBACK");
    if (internalFailure !== undefined) throw internalFailure;
    check(!signal?.aborted && performance.now() < deadline, "CALLBACK");
    if (kind === "response" && redirectFinished) return Promise.resolve(new URLSearchParams(received));
    if (kind === "landing" && landed) return Promise.resolve();
    return new Promise((resolve, reject) => {
      let timer;
      const onAbort = () => waiter.finish(new ConsumerFailure("CALLBACK"));
      const waiter = {
        kind,
        finish(error) {
          if (!waiters.delete(waiter)) return;
          clearTimeout(timer);
          signal?.removeEventListener("abort", onAbort);
          if (error !== undefined) reject(error);
          else if (signal?.aborted || performance.now() >= deadline) reject(new ConsumerFailure("CALLBACK"));
          else resolve(kind === "response" ? new URLSearchParams(received) : undefined);
        },
      };
      waiters.add(waiter);
      signal?.addEventListener("abort", onAbort, { once: true });
      timer = setTimeout(() => waiter.finish(new ConsumerFailure("CALLBACK")),
        Math.min(timeoutMs, deadline - performance.now()));
    });
  }

  const server = createServer({ maxHeaderSize: 16384, requestTimeout: 5000, headersTimeout: 5000 }, (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    if (delivery === "browser") {
      response.setHeader("Cache-Control", "private, no-store, max-age=0");
      response.setHeader("Referrer-Policy", "no-referrer");
      response.setHeader("X-Content-Type-Options", "nosniff");
      response.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; sandbox");
    }
    try {
      check(!closing && ++requests <= 8 && request.method === "GET"
        && typeof request.url === "string" && request.url.length <= 12288, "CALLBACK");
      check(request.socket.remoteAddress === "127.0.0.1" && request.headers.host === new URL(origin).host, "CALLBACK");
      const url = new URL(request.url, origin);
      if (delivery === "browser") {
        check(performance.now() < deadline && !Object.hasOwn(request.headers, "cookie")
          && !Object.hasOwn(request.headers, "transfer-encoding")
          && (request.headers["content-length"] === undefined || request.headers["content-length"] === "0"), "CALLBACK");
        if (url.pathname === "/complete") {
          check(request.url === "/complete" && redirectFinished && !landingStarted, "CALLBACK");
          landingStarted = true;
          response.once("finish", () => {
            landed = true;
            notify();
          });
          response.once("close", () => {
            if (!response.writableFinished) fail(new ConsumerFailure("CALLBACK"));
          });
          response.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" }).end("Authorization response received.");
          return;
        }
        check(request.url.startsWith("/callback?"), "CALLBACK");
      }
      check(url.origin === origin && url.pathname === "/callback" && !url.hash, "CALLBACK");
      check(expected !== undefined && received === undefined, "CALLBACK");
      const keys = [...url.searchParams.keys()];
      const allowed = delivery === "browser" ? ["code", "error", "error_description", "state", "iss"] : ["code", "state", "iss"];
      check(keys.every(key => allowed.includes(key)) && new Set(keys).size === keys.length, "CALLBACK");
      const code = url.searchParams.get("code");
      const denied = delivery === "browser" && url.searchParams.get("error") === "access_denied" && code === null;
      check(denied || (typeof code === "string" && code.length > 0 && code.length <= 8192
        && !url.searchParams.has("error")), "CALLBACK");
      const description = url.searchParams.get("error_description");
      check(description === null || (denied && Buffer.byteLength(description) <= 1024
        && !/[\x00-\x1f\x7f]/.test(description)), "CALLBACK");
      check(url.searchParams.get("state") === expected.state, "OAUTH_STATE");
      validateAuthorizationResponseIssuer({
        iss: url.searchParams.get("iss") ?? undefined,
        expectedIssuer: expected.issuer,
        issParameterSupported: expected.issParameterSupported,
      });
      received = new URLSearchParams(url.searchParams);
      if (delivery === "browser") {
        response.once("finish", () => {
          redirectFinished = true;
          notify();
        });
        response.once("close", () => {
          if (!response.writableFinished) fail(new ConsumerFailure("CALLBACK"));
        });
        response.writeHead(303, { Location: "/complete" }).end();
      } else {
        response.writeHead(204).end();
      }
    } catch (error) {
      if (error instanceof ConsumerFailure || error instanceof IssuerMismatchError) {
        response.writeHead(400).end();
      } else {
        fail(error);
        response.writeHead(500).end();
      }
    }
  });

  function close() {
    if (closing) return closing;
    clearTimeout(expiration);
    for (const waiter of [...waiters]) waiter.finish(new ConsumerFailure("CALLBACK"));
    closing = (async () => {
      const results = await Promise.allSettled([
        dispatcher?.close(),
        new Promise((resolve, reject) => {
          server.close(error => error ? reject(error) : resolve());
          server.closeAllConnections();
        }),
      ]);
      const failed = results.find(result => result.status === "rejected");
      if (failed) {
        fail(failed.reason);
        throw failed.reason;
      }
    })();
    return closing;
  }

  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
  } catch (error) {
    await dispatcher?.close();
    throw error;
  }
  origin = `http://127.0.0.1:${server.address().port}`;
  server.on("error", fail);
  if (delivery === "browser") {
    expiration = setTimeout(() => {
      fail(new ConsumerFailure("CALLBACK"));
      close().catch(fail);
    }, Math.max(0, deadline - performance.now()));
    expiration.unref();
    return {
      redirectUrl: `${origin}/callback`,
      completionUrl: `${origin}/complete`,
      arm(binding) {
        check(expected === undefined && !closing && performance.now() < deadline, "CALLBACK");
        expected = bind(binding);
      },
      async waitForResponse(options) { return wait("response", options); },
      async waitForLanding(options) { return wait("landing", options); },
      close,
    };
  }
  return {
    redirectUrl: `${origin}/callback`,
    async follow(redirect, binding) {
      const url = new URL(redirect);
      check(
        !closing && url.origin === origin && url.pathname === "/callback"
          && !url.hash && !url.username && !url.password,
        "CALLBACK",
      );
      expected = bind(binding);
      const response = await fetch(url, {
        dispatcher, redirect: "manual", credentials: "omit", signal: AbortSignal.timeout(5000),
      });
      await response.body?.cancel();
      if (internalFailure !== undefined) throw internalFailure;
      check(response.status === 204 && received !== undefined, "CALLBACK");
      return new URLSearchParams(received);
    },
    close,
  };
}
