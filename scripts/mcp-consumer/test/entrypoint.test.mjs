import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("the actual entrypoint fails privately before launcher import without explicit opt-in", () => {
  const processResult = spawnSync(process.execPath, [
    fileURLToPath(new URL("../qualify.mjs", import.meta.url)), "--qualified-wiring=private-argument-canary",
  ], {
    env: { ...process.env, FORMY_MCP_LIVE_E2E: "" },
    encoding: "utf8",
    timeout: 10000,
    maxBuffer: 16384,
  });
  assert.equal(processResult.status, 1);
  assert.equal(processResult.stderr, "");
  assert.equal(processResult.stdout.includes("private-argument-canary"), false);
  assert.deepEqual(JSON.parse(processResult.stdout), {
    ok: false, phase: "bootstrap", failure: "BACKEND_CONTRACT", suppressed_diagnostics: 0,
  });
});
