import { authorizeActor } from "./oauth-flow.mjs";
import { qualifyReadProtocol } from "./read-protocol.mjs";
import { qualifyIsolation } from "./isolation.mjs";
import { check, createPinnedHttp } from "./support.mjs";

function validateActor(actor) {
  check(
    Number.isSafeInteger(actor?.id) && actor.id > 0
      && Number.isSafeInteger(actor.workspace_id) && actor.workspace_id > 0
      && Number.isSafeInteger(actor.form_id) && actor.form_id > 0
      && Number.isSafeInteger(actor.denied_form_id) && actor.denied_form_id > 0
      && actor.form_id !== actor.denied_form_id
      && Number.isSafeInteger(actor.revision) && actor.revision > 0
      && typeof actor.email === "string" && typeof actor.password === "string"
      && typeof actor.form_title === "string" && typeof actor.totp?.secret === "string",
    "BACKEND_CONTRACT",
  );
}

export async function runConsumer({ backend, primaryActor, secondaryActor, totpCode, phase, scanPrivateValues }) {
  validateActor(primaryActor);
  validateActor(secondaryActor);
  check(
    primaryActor.id !== secondaryActor.id && primaryActor.workspace_id !== secondaryActor.workspace_id
      && /^[a-f0-9]{64}$/.test(backend.sentinel) && backend.tools && typeof totpCode === "function",
    "BACKEND_CONTRACT",
  );
  const fieldGroups = backend.field_ids;
  check(
    fieldGroups && ["selected", "safe_roots", "safe_children", "denied", "sensitive"].every(
      key => Array.isArray(fieldGroups[key]) && fieldGroups[key].length > 0
        && fieldGroups[key].every(value => typeof value === "string" && value.length > 0 && value.length <= 128),
    ),
    "BACKEND_CONTRACT",
  );
  const fieldIds = fieldGroups.selected;
  const safeFieldIds = [...fieldGroups.safe_roots, ...fieldGroups.safe_children];
  check(
    [...safeFieldIds, ...fieldGroups.sensitive].every(value => fieldIds.includes(value))
      && fieldGroups.denied.every(value => !fieldIds.includes(value))
      && fieldGroups.sensitive.every(value => !safeFieldIds.includes(value)),
    "BACKEND_CONTRACT",
  );
  const http = createPinnedHttp(backend);
  const privateValues = new Set();
  try {
    phase("oauth");
    const primary = {
      actor: primaryActor,
      ...await authorizeActor({ backend, actor: primaryActor, http, fieldIds, totpCode, privateValues, phase }),
    };
    const secondary = {
      actor: secondaryActor,
      ...await authorizeActor({ backend, actor: secondaryActor, http, fieldIds, totpCode, privateValues, phase }),
    };
    const revisions = [];
    for (const revision of ["2026-07-28", "2025-11-25", "2025-06-18"]) {
      phase(revision === "2026-07-28" ? "modern" : "legacy");
      const { connectionId, ...receipt } = await qualifyReadProtocol({
        backend, actor: primaryActor, foreignActor: secondaryActor,
        safeFieldIds, http, provider: primary.provider, revision,
      });
      check(connectionId === primary.connectionId, "AUTHORIZATION");
      revisions.push(receipt);
    }
    phase("isolation");
    const isolation = await qualifyIsolation({ backend, http, primary, secondary, privateValues, phase });
    const registrations = http.controlObservations.filter(row => row.surface === "registration");
    const tokens = http.controlObservations.filter(row => row.surface === "token");
    check(
      registrations.length === 2 && registrations.every(row => [200, 201].includes(row.status) && row.no_store)
        && tokens.length === 3 && tokens.every(row => row.status === 200 && row.no_store && row.resource_parameter_matches),
      "AUTHORIZATION",
    );
    check(http.observations.every(row => row.no_store), "PRIVACY");
    return {
      consumer: "@modelcontextprotocol/client",
      consumer_version: "2.0.0",
      fetch_version: "8.10.2",
      node_version: process.versions.node,
      oauth: { ...primary.receipt, token_resource_parameter_checked: true },
      independent_principals: 2,
      revisions,
      isolation,
      requests: http.requestCount(),
      observed_resource_responses: http.observations.length,
      unqualified: [
        "required-host-account-sign-ins", "cimd-url-audiences", "public-staging-ingress",
        "sse-delivery", "session-resumption", "disconnect-cancellation", "domain-mutations",
      ],
    };
  } finally {
    await http.close();
    try {
      await backend.scanPrivateFiles();
      await scanPrivateValues([...privateValues]);
    } catch (error) {
      phase("privacy");
      throw error;
    }
  }
}
