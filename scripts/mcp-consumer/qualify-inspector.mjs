import { existsSync, statfsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { LiveFailure } from "../mcp-live/support.mjs";
import { assertInspectorPackage } from "./inspector-cli.mjs";
import { runInspector } from "./inspector.mjs";
import { check, checkRuntime, consumerOptions, privateFailure } from "./support.mjs";

let phase = "bootstrap";
let backend;
let receipt;
let diagnostics = 0;
const cases = [];
const backendFailures = new Set([
  "invalid-synthetic-actor-names", "qualified-wiring-not-integrated",
  "owned-initdb-failed", "owned-postgres-unresponsive", "owned-database-initialization-failed",
  "real-migrations-failed", "synthetic-seeding-failed", "real-api-unresponsive",
  "owned-backend-start-failed", "owned-backend-cleanup-failed", "owned-service-exited",
  "qualification-interrupted", "loopback-listener-failed",
]);
const originalConsole = new Map();
for (const method of ["debug", "info", "log", "warn", "error"]) {
  originalConsole.set(method, console[method]);
  console[method] = () => { diagnostics++; };
}
try {
  checkRuntime();
  check(process.execArgv.length === 0, "NETWORK_SCOPE");
  const options = consumerOptions(process.argv.slice(2), process.env);
  assertInspectorPackage();
  process.chdir(fileURLToPath(new URL("../../", import.meta.url)));
  const disk = statfsSync(".");
  check(disk.bavail * disk.bsize >= 1024 ** 3, "BACKEND_CONTRACT");
  const { startOwnedBackend } = await import("../mcp-live/backend.mjs");
  const { currentTotp, scanPrivateFiles } = await import("../mcp-live/support.mjs");
  backend = await startOwnedBackend({ ...options, actorNames: ["primary", "secondary"], cataloguePageSize: 2 });
  backend.healthy();
  const qualification = await runInspector({
    backend,
    actor: backend.actors.primary,
    totpCode: actor => currentTotp(actor.totp),
    phase: value => { phase = value; backend.healthy(); },
    scanPrivateValues: values => scanPrivateFiles(join(backend.runtimePath, "storage"), values),
    recordCase: value => { cases.push(value); },
  });
  backend.healthy();
  check(diagnostics === 0, "PROTOCOL");
  receipt = {
    ok: qualification.portability.errors === 0,
    completed: true,
    recorded_at: new Date().toISOString(),
    qualified_wiring: options.qualifiedWiringSha,
    source_commit: backend.metadata.source_commit,
    postgres: backend.metadata.postgres,
    qualification,
  };
} catch (error) {
  receipt = { ...privateFailure(error, phase), completed: false, suppressed_diagnostics: diagnostics, cases };
  if (error instanceof LiveFailure && backendFailures.has(error.message)) receipt.backend_failure = error.message;
} finally {
  if (backend) {
    phase = "cleanup";
    try {
      const runtime = backend.runtimePath;
      await backend.close();
      await backend.close();
      check(!existsSync(runtime), "PRIVACY");
      receipt.owned_runtime_removed = true;
    } catch (error) {
      receipt = { ...privateFailure(error, phase), completed: false, cleanup_failed: true };
    }
  }
  for (const [method, original] of originalConsole) console[method] = original;
}
process.stdout.write(`${JSON.stringify(receipt)}\n`);
process.exitCode = receipt.completed ? receipt.ok ? 0 : 6 : 1;
