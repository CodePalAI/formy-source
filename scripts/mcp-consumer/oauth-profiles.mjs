import { check } from "./support.mjs";

export const readerScope = "mcp:use context.read forms.metadata.read";
export const submissionExportScope = "mcp:use data.export submissions.read operations.read artifacts.read data.sensitive.read";
export const submissionExportCancelScope = "mcp:use data.export submissions.read operations.read artifacts.read data.sensitive.read operations.cancel";

function definition(name, scope, accountGrants, workspaceGrants) {
  return Object.freeze({
    name,
    scope,
    scopes: Object.freeze(scope.split(" ")),
    accountGrants: Object.freeze(accountGrants),
    workspaceGrants: Object.freeze(workspaceGrants),
  });
}

const profiles = Object.freeze({
  reader: definition("reader", readerScope, ["context.read"], ["forms.metadata.read"]),
  "submission-export": definition("submission-export", submissionExportScope, [], [
    "data.export", "submissions.read", "operations.read", "artifacts.read", "data.sensitive.read",
  ]),
  "submission-export-cancel": definition("submission-export-cancel", submissionExportCancelScope, [], [
    "data.export", "submissions.read", "operations.read", "artifacts.read", "data.sensitive.read", "operations.cancel",
  ]),
});

export function requireOAuthProfile(profile = "reader") {
  check(typeof profile === "string" && Object.hasOwn(profiles, profile), "BACKEND_CONTRACT");
  return profiles[profile];
}
