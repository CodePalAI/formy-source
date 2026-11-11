# Real MCP connection browser qualification

This is the actual connection/OAuth browser suite, not intercepted API fixtures.
It uses the [owned backend helper](./README.md), production Nuxt, real
password/current MFA, PKCE, registered callbacks and the actual `/mcp` resource.
It does not qualify operation approvals, domain writes, external SDKs or
production rollout.

Use an isolated current worktree, Node 22, PHP 8.3, native PostgreSQL 16,
OpenSSL, the checkout's locked Composer/npm dependencies and installed
Playwright Firefox. Coordinate the full Node build/browser slot and disk space.
No shared stack, global TLS bypass, new dependency or production flag change
is required.

```sh
export PATH=/opt/homebrew/opt/php@8.3/bin:/opt/homebrew/opt/node@22/bin:$PATH
FORMY_MCP_LIVE_E2E=1 \
MCP_LIVE_WIRING_SHA=1bd3d87eeb3a84c95f28364603601c5aa1a7bd26 \
sh scripts/test-mcp-live.sh
```

Use the actual full qualified aggregate SHA for the checkout; it must be an
ancestor of HEAD. The shell wrapper disables core dumps for its own process
tree. Each invocation creates fresh owned services and synthetic accounts,
without reading a shared application `.env` or reusing another owner's data.

The nine cases cover scoped grant selection and exact parent/child fields;
denial without minting a connection; no default authority; wrong actor/JWT
rotation/reload; replacement; reduction without expansion; explicit revoke;
refresh rotation/replay cutoff; and explicit all-field access still bounded
to the selected form and the real free-plan history entitlement.
Unknown tools use the protocol `400/-32602` channel. Empty domain authority
instead receives the exact `403/insufficient_scope` authorization response.

All workspace/form/field selections use the actual UI. Opening a card or
disconnect dialog is read-only; only explicit confirmation mutates. The
native callback runs on HTTP `127.0.0.1`, separate from the HTTPS `localhost`
cookie host, and validates exact state and issuer.

No owned issuer, auth, consent, grant, form or resource response is intercepted
or replaced. External-origin requests are blocked. The ordinary dashboard's
own-user Gravatar image is narrowly recognized and blocked too, never fetched
or replaced; unexpected egress fails. First-party journey/audit telemetry must
remain absent throughout consent, same-document login/MFA and management.

Private values are checked in the original bound/review first-party document
before callback navigation, and again against browser state and owned
application storage. No traces, screenshots, video, storage-state export, raw
HTTP/process logs or raw error reports are written. Output is fixed safe case,
phase, status, duration and allowlisted count/boolean metadata only.

The full suite pauses **before** its fourth and seventh cases for 61 seconds
to respect the real 30/minute browser-control limit. It neither raises limits
nor resubmits decisions. Those cases explicitly budget the pause; individual
UI actions still have bounded timeouts.

`MCP_LIVE_CASE=scoped` selects one named case and omits batch pacing; its
receipt is targeted, never a full-suite result. `MCP_LIVE_REUSE_BUILD=1` reuses
only a build stamped for the current committed client tree, and refuses
tracked client changes. Origins are fresh at runtime; private frontend/API
secrets never enter the build environment.

Every result includes the source and qualified dependency commits. Teardown
stops only owned handles and removes the verified random runtime directory.
The generated client build remains for explicit reuse/cleanup. A failed test
is still failed after successful teardown. Firefox is named explicitly;
neither this suite nor an earlier Chromium startup failure implies Chromium
coverage.
