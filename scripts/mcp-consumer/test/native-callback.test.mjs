import assert from "node:assert/strict";
import test from "node:test";
import { startNativeCallback } from "../native-callback.mjs";
import { ConsumerFailure } from "../support.mjs";

test("receives a single state-and-issuer-bound callback on an actual owned IPv4 listener", async () => {
  const callback = await startNativeCallback();
  const binding = { state: "a".repeat(64), issuer: "https://localhost:45000", issParameterSupported: true };
  const url = new URL(callback.redirectUrl);
  url.searchParams.set("code", "synthetic-unit-code");
  url.searchParams.set("state", "b".repeat(64));
  url.searchParams.set("iss", binding.issuer);
  try {
    await assert.rejects(callback.follow(url, binding), ConsumerFailure);
    url.searchParams.set("state", binding.state);
    url.searchParams.set("iss", "https://another.example.com");
    await assert.rejects(callback.follow(url, binding), ConsumerFailure);
    url.searchParams.set("iss", binding.issuer);
    url.searchParams.append("code", "duplicate");
    await assert.rejects(callback.follow(url, binding), ConsumerFailure);
    url.searchParams.delete("code");
    url.searchParams.set("code", "synthetic-unit-code");
    const parameters = await callback.follow(url, binding);
    assert.equal(parameters.get("code"), "synthetic-unit-code");
    assert.equal(parameters.get("state"), binding.state);
    await assert.rejects(callback.follow(url, binding), ConsumerFailure);
    await assert.rejects(callback.follow("https://another.example.com/callback", binding), ConsumerFailure);
  } finally {
    await callback.close();
  }
});
