import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runConsumer } from "./consumer.mjs";
import { check, checkRuntime, consumerOptions, privateFailure } from "./support.mjs";

let phase = "bootstrap";
let backend;
let receipt;
let diagnostics = 0;
const originalConsole = new Map();
for (const method of ["debug", "info", "log", "warn", "error"]) {
  originalConsole.set(method, console[method]);
  console[method] = () => { diagnostics++; };
}
try {
  checkRuntime();
  check(process.execArgv.length === 0, "NETWORK_SCOPE");
  const options = consumerOptions(process.argv.slice(2), process.env);
  process.chdir(fileURLToPath(new URL("../../", import.meta.url)));
  const { startOwnedBackend } = await import("../mcp-live/backend.mjs");
  const { currentTotp, scanPrivateFiles } = await import("../mcp-live/support.mjs");
  backend = await startOwnedBackend({
    ...options, actorNames: ["primary", "secondary"], cataloguePageSize: 2,
  });
  backend.healthy();
  check(backend.metadata.catalogue_page_size === 2, "BACKEND_CONTRACT");
  const qualification = await runConsumer({
    backend,
    primaryActor: backend.actors.primary,
    secondaryActor: backend.actors.secondary,
    totpCode: actor => currentTotp(actor.totp),
    phase: value => { phase = value; backend.healthy(); },
    scanPrivateValues: values => scanPrivateFiles(join(backend.runtimePath, "storage"), values),
  });
  backend.healthy();
  check(diagnostics === 0, "PROTOCOL");
  receipt = {
    ok: true,
    recorded_at: new Date().toISOString(),
    qualified_wiring: options.qualifiedWiringSha,
    source_commit: backend.metadata.source_commit,
    postgres: backend.metadata.postgres,
    qualification,
  };
} catch (error) {
  receipt = { ...privateFailure(error, phase), suppressed_diagnostics: diagnostics };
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
      receipt = { ...privateFailure(error, phase), cleanup_failed: true };
    }
  }
  for (const [method, original] of originalConsole) console[method] = original;
}
process.stdout.write(`${JSON.stringify(receipt)}\n`);
process.exitCode = receipt.ok ? 0 : 1;
