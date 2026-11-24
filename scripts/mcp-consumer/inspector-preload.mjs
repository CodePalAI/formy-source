import { createHook } from "node:async_hooks";
import { readFileSync, writeSync } from "node:fs";
import { setGlobalDispatcher } from "undici";
import { createInspectorNetwork, inspectorLimits } from "./inspector-network.mjs";
import { check, checkRuntime } from "./support.mjs";

checkRuntime();
check(process.permission && ["fs.write", "addons", "child", "worker"]
  .every(scope => process.permission.has(scope) === false), "PRIVACY");
check(process.env.MCP_INSPECTOR_SECRET_STORE === "memory"
  && process.env.MCP_AUTO_OPEN_ENABLED === "false", "PRIVACY");
const policy = readFileSync("/dev/fd/4", "utf8");
check(Buffer.byteLength(policy) <= inspectorLimits.pipeBytes, "NETWORK_BOUND");
const network = createInspectorNetwork(JSON.parse(policy));
setGlobalDispatcher(network.dispatcher);
let listeners = 0;
const hook = createHook({
  init(_id, type) {
    if (type === "TCPSERVERWRAP") listeners++;
  },
});
hook.enable();
process.on("exit", () => {
  hook.disable();
  writeSync(5, JSON.stringify({
    ...network.receipt(),
    listeners,
    permission_model: true,
    filesystem_writes: false,
    native_addons: false,
    subprocesses: false,
    workers: false,
  }));
});
