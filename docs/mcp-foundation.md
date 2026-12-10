---
title: "MCP dependency and protocol foundation"
description: "Installed backend packages, executable qualification, secure defaults, and the remaining production gates."
---

## Status and scope

> **Current state (2026-10-10):** this page records the original foundation.
> Formy's MCP server has been live at `https://formy.co.il/mcp` since
> 2026-09-23; see [MCP production operations](development/mcp-production-operations.mdx)
> for what production exposes today and
> [ChatGPT directory readiness](development/mcp-chatgpt-directory-readiness.mdx)
> for the gates that remain before a public ChatGPT listing.

This is a dependency and protocol qualification foundation, **not a production
Formy MCP release**. The subsequent
[OAuth/consent/grant foundation](development/mcp-oauth-foundation.mdx) implements
a dedicated issuer and principal/guard behind a separate disabled-by-default
installation flag. There is still no production MCP resource, domain tool,
consequential-operation approval engine, or completed client onboarding flow in
this layer. The broader `mcp-sdk-transport` work package remains incomplete.

The subsequent [guarded HTTP boundary](mcp-http-boundary.md) implements bounded
request validation and maintained SDK adapters behind separate positive
fixtures. The [early ingress and safe error boundary](configuration/mcp-http-boundaries.mdx)
and OAuth foundation qualify separate components. The subsequent
[authorized read runtime](development/mcp-read-runtime.mdx) supplies real schemas,
policies and dispatch for nine narrow base reads, including folder navigation and
explicitly granted current self-account metadata. Its guarded resource installation
is now explicitly opt-in through `FORMY_MCP_ENABLED`, separately from OAuth,
with a mandatory dedicated cursor key and finite limits. Full production and
real-client gates remain. The package observations and counts on this page describe the
original raw-SDK foundation, not those later guarded fixtures.

The [native authentication-provenance prerequisite](development/mcp-oauth-foundation.mdx#native-authentication-provenance-prerequisite)
has separate isolated SQLite and owned PostgreSQL qualification.
Its native provider/actor history and single-use login candidates are unavailable
by default and do not supply fresh provider proof, passwordless MCP approval,
SSO, UI readiness or release activation. Earlier SDK/account/Auth receipts do
not qualify these new writers.

The fixture server lives exclusively in `api/tests/Mcp/Fixtures/`. Tests attach it
to an ephemeral `/__tests/mcp` route protected by the existing real JWT guard.
They use synthetic strings, the existing test login flow, and isolated SQLite.
This tests the installed framework rather than an imitation JSON-RPC handler.
It does **not** qualify MCP OAuth by substituting JWT authentication.
An explicit bearer test clears cached guards, uses the real login-issued JWT,
then clears credentials and verifies that the next request is denied.

No fixture is registered from application routes or providers. Do not publish a
demo `routes/ai.php`, call `Mcp::oauthRoutes()`, run an installation command that
rewrites authentication, or remove route suppression to enable this foundation.

## Resolved dependencies

Qualified on 2026-09-20, from checkout `ec29b8a15`, with PHP **8.3.30** and
Composer **2.9.7**. The default host PHP 8.5 was not used. Existing newer Make
integration changes are preserved.

| Added package | Locked version |
| --- | --- |
| `laravel/mcp` | `1.0.0` |
| `laravel/passport` | `13.7.6` |
| `league/oauth2-server` | `9.4.1` |
| `defuse/php-encryption` | `2.4.0` |
| `league/event` | `3.0.3` |
| `psr/http-server-handler` | `1.0.2` |
| `psr/http-server-middleware` | `1.0.2` |

Composer added exactly these seven packages, with **no existing-package upgrades,
downgrades, or removals**. Laravel remained `12.66.0`, Sanctum `4.3.1`, Socialite
`5.27.0`, Google API client `2.19.2`, phpseclib `3.0.56`, and Symfony Process
`7.4.13`.

In November 2026 the lock moved `laravel/framework` alone from `12.66.0` to
`12.70.2` (no `--with-dependencies`), and the graph was re-qualified on that
lock. Later that month a security update moved `phpseclib/phpseclib` from
`3.0.56` to `3.0.58`, `league/flysystem` from `3.35.2` to `3.36.0` and the
`symfony/*` packages, polyfills and contracts within `^7.4` (the components to
`7.4.17`–`7.4.23`; no `--with-dependencies`, nothing else moved; Laravel stayed
`12.70.2`), and the graph was re-qualified again. In December 2026 the
dependency security release moved `laravel/framework` to `12.75.0`, and the
graph was re-qualified on that lock. All three re-qualifications are recorded
under [Recorded results](#recorded-results).

The root constraints are `laravel/mcp:^1.0.0` and
`laravel/passport:^13.7.6`. Composer's lock pins the tested graph. Laravel MCP is
its own framework implementation; the distinct experimental `mcp/sdk` package is
not installed and is not the implementation beneath Laravel MCP.

### Why not Passport 13.8.0?

Packagist offered stable Passport `13.8.0`, but its `phpseclib/phpseclib:^4.0`
requirement conflicts with the existing Google client's `^3.0.50` and
Socialite's `^3.0`. Both minimal partial resolution and a transitive
`--with-dependencies` attempt failed. Passport `13.7.6` is the latest compatible
stable candidate in the tested graph. Do not force platform requirements,
patch vendor code, or remove existing integrations to make `13.8.0` resolve.

The installed release retains supported `Passport::ignoreRoutes()`, model/entity
selection, response-type selection, key-loading and token-lifetime APIs;
`PassportServiceProvider::buildAuthCodeGrant()` remains a protected extension
point. League authorization/resource server bindings and the authorization-code
client factory are present. Presence is **not** qualification of resource
audiences, refresh replay defense, consent, or any complete OAuth flow.

### Dependency audit

The foundation-resolution audit reported **no advisories for the seven added
packages**, but failed for the existing `maatwebsite/excel:3.1.68`:
[CVE-2026-84374 / GHSA-c7r6-vx3h-w5g2](https://github.com/advisories/GHSA-c7r6-vx3h-w5g2),
`PKSA-xgss-dh88-nswy`, concerning caller-controlled export paths.

The subsequent integration raises the required Excel floor to `^3.1.70` and
locks `3.1.70`, without changing the other dependencies. Four owned-filesystem
regressions reproduce the old disk bypass, traversal, trailing-byte and
temporary-file cleanup failures and pass with the maintained fix. Export paths
now always resolve through the configured disk; an existing absolute path is
not permission to write outside that disk. Native and MCP export regressions
also pass. The refreshed locked Composer audit reports no advisories or
abandoned packages; rerun it before release. This dependency result does not
qualify new MCP XLSX/import variants or replace application authorization.

`composer validate --no-check-publish --no-check-all` passes with an up-to-date
lock. Strict validation also reports the repository's pre-existing unbounded
`*` constraints; they are not newly introduced constraints. PHP 8.3 platform
requirements pass without ignored extensions.

## Integration boundaries and secure defaults

| Interface | Current contract |
| --- | --- |
| `App\Providers\McpServiceProvider::register()` | Calls `Passport::ignoreRoutes()` **before** registering `PassportServiceProvider`. Passport is excluded from Composer auto-discovery. |
| `mcp.redirect_domains`, `mcp.custom_schemes` | Empty arrays. Executable tests prove these deny stock registration redirects, including HTTPS, HTTP, loopback/IPv6, and native schemes, before any client is created. They are not wildcard sentinels. |
| `mcp.authorization_server` | Defaults to `null`; `FORMY_MCP_ISSUER` supplies a canonical HTTPS origin. Metadata/issuer routes require the separate OAuth installation gate. |
| `mcp.formy.resource_url` | Defaults to `null`; `FORMY_MCP_RESOURCE_URL` supplies the canonical external protected resource, never inferred from `/api` rewriting. |
| `mcp.formy.enabled` | `FORMY_MCP_ENABLED`, default `false`. The integration provider conditionally registers the exact named `mcp.resource` route. Early ingress additionally requires that named route; real OAuth and canonical runtime bootstrap remain mandatory. |
| `mcp.formy.oauth.enabled` | `FORMY_MCP_OAUTH_ENABLED`, default `false`. Controls only the application-owned issuer/consent/connection APIs, not production resource registration. |
| `mcp.formy.protocol.request_versions` | `['2026-07-28']`, the fixture's modern qualification input. Not an advertisement of production conformance. |
| `mcp.formy.protocol.initialize_versions` | `['2025-11-25', '2025-06-18']`, the installed initializer's legacy candidates. Not a list of certified clients. |

Fresh process boot, an already-booted application's late provider registration,
and isolated `config:cache` plus `route:cache` runs all preserve route suppression.
Package discovery creates no Passport database tables or keys. The existing
`oauth.redirect`, `oauth.callback`, and `oauth.widget.callback` still resolve to
Formy's provider-login controller with their original throttling.

`auth:api` remains JWT. `User` retains `JWTSubject` and Sanctum's `HasApiTokens`,
not Passport's competing trait. PAT route admission and eligibility are unchanged.
The dedicated `McpOAuthPrincipal` maps to the canonical user through a separate
provider and bearer-only `mcp` guard. It does not fabricate a Sanctum token or use
a local-actor bypass. MCP eligibility remains separate from domain entitlements
and the existing API-key paywall.

Laravel MCP adds the `mcp:use` Passport scope during package boot. It is transport
admission metadata only, **not** consent, a workspace grant, or product authority.
The stock OAuth route helper is intentionally unused.

## Executably observed protocol behavior

`McpProtocolTest.php` exercises the installed registrar, header middleware,
transport, server, methods, schema builder, and response serialization.

| Behavior | Observed result |
| --- | --- |
| Modern discovery | `server/discover` works before initialization with per-request `_meta`; returns `2026-07-28`, fixture tools capability, server identity, `resultType: complete`, private cache scope, and zero TTL. |
| Version rejection/retry | Unsupported modern version returns HTTP 400 / `-32022`, requested/supported version data; a subsequent supported request succeeds. |
| Mirrored metadata | Missing/mismatched modern version, method, or tool-name headers return HTTP 400 / `-32020` when the body selects modern handling. |
| Request capabilities | Missing/invalid modern capabilities or missing protocol metadata produce `-32602` when modern handling is selected. |
| JSON results | HTTP 200, `application/json`, original request ID, structured content plus matching text fallback. UTF-8 and exact 80-character fixture bounds are exercised. |
| Request-scoped SSE | `text/event-stream; charset=utf-8`, `X-Accel-Buffering: no`, a progress notification followed by one final result; the next request is JSON and shares no request binding. |
| Schemas/annotations | Input/output JSON schemas and read-only, destructive, idempotent, and open-world hints serialize correctly. Explicit handler validation returns `isError: true` for invalid inputs. Hints are not authorization. |
| Catalogue pagination | Stable pages, continuation, and a maximum fixture page length are exercised. These small test limits are not production capacity settings. |
| Conditional registration | The current real authenticated user's eligibility filters listing and is re-evaluated for direct invocation, including after a user switch. No permission cache is established by this fixture. |
| Errors | Unknown method: HTTP 404 / `-32601`; missing tool: HTTP 400 / `-32602`; valid failed tool execution: HTTP 200 with `isError: true`. Unexpected handler details are redacted with `app.debug=false`. |
| Malformed requests | Invalid JSON, invalid IDs/JSON-RPC version, missing method, non-object params, and batches return the tested JSON-RPC errors. Scalar envelopes have a separate gap below. |
| Legacy initialization | `2025-11-25` and `2025-06-18` initialize and serve stateless list/call requests. Unsupported initialize versions are offered `2025-11-25`; this is negotiation, not support for the originally requested version. |
| Legacy session mechanics | No session ID is issued; authenticated GET and DELETE return 405 with `Allow: POST`; initialized notifications receive empty 202. No standalone old HTTP+SSE transport is provided. |

Only a tools capability with `listChanged=false` is advertised by the fixture.
Tasks, sampling, elicitation/MRTR workflows, roots, Apps/UI, tool-search profiles,
resource/prompt workflows, and custom parameter-mirroring extensions are not
qualified here and must not become prerequisites for complete customer workflows.
The fixture does not certify any required host's behavior.

## Recorded gaps and required adapters

`McpProtocolGapsTest.php` deliberately asserts observed limitations so an upstream
update cannot silently change the integration assumptions. **Passing those tests
means the gap was reproduced, not that the behavior is production-approved.**

| Observed gap | Required follow-through before exposure |
| --- | --- |
| Published input and output schemas are not automatically enforced. An unvalidated handler runs; a result that violates `outputSchema` is returned as success. | Validate both sides at the shared operation/tool boundary; use bounded canonical contracts and safe result projections. |
| A body with no modern metadata is treated as legacy even with an unknown modern version header or mismatched method header. | Add a revision-aware HTTP preflight that cannot bypass modern validation by dropping `_meta`; qualify legitimate legacy fallback separately. |
| Discovery/error supported-version lists omit revisions accepted by `initialize`; initialization ignores the server's modern version list. | Establish one explicit dual-era policy, consistent discovery and request/version enforcement through supported extension points or upstream fixes. |
| Legacy-shaped calls run without initialization; arbitrary session headers are ignored. | Deliberately choose and qualify stateless legacy compatibility. Do not promise session persistence, replay, or stateful negotiation. |
| Malformed catalogue cursors restart at the beginning; `per_page=0` returns a non-progressing cursor. | Validate positive bounded page sizes and invalid cursors. Domain-data pagination additionally needs its own authorization/query-bound cursor contract. |
| Top-level JSON scalars return generic HTTP 500 / `-32603`; empty list params are accepted as an object. | Validate the JSON envelope and preserve object/list distinctions before framework dispatch; keep protocol errors correctly classified. |
| Untrusted Origin and inappropriate Accept/Content-Type values are accepted by the current fixture stack. Formy's global JSON middleware rewrites Accept. | Add explicit Origin and media-type/Accept checks using `AcceptsJsonMiddleware::ORIGINAL_ACCEPT_ATTRIBUTE` (`formy.original_accept`); preserve existing browser/REST behavior. |
| Protocol `cacheScope: private` / zero TTL does not add HTTP `no-store`. | Add and verify authenticated HTTP cache controls across Laravel and real ingress. |
| `notifications/cancelled` is accepted without a cancellation contract; `subscriptions/listen` acknowledges an empty subscription then closes. | Do not advertise list-change subscriptions or durable cancellation. Qualify the chosen revision's disconnect behavior and keep business-job cancellation separate. |

Socket disconnect cancellation is **not qualified** by in-process response
capture. The installed HTTP transport checks `connection_aborted()` on its
iterable-returning stream path, while the server's tool-stream path supplies a
callback that directly loops and sends. Prove the actual path stops work and
emits nothing after disconnect with a real socket/proxy test before claiming
modern cancellation compliance. Add a narrow adapter/upstream fix if required;
PHP runtime disconnect behavior is not established by an in-process fixture.

Adapters should use maintained extension points, have a specific upstream/removal
condition and focused regression tests, and never patch vendor files. The
subsequent guarded boundary supplies route-local adapters for several rows
above; the raw-SDK observations stay unchanged. Its own qualification record
distinguishes resolved component behavior from the still-open production gates.

## Reproduce the qualification safely

Use this checkout's dependencies and PHP 8.3. Do not borrow a `vendor` directory
or cached configuration from another worktree. Restore dependencies only after
a manifest change or a missing-dependency failure, following repository policy.
Never run `RefreshDatabase` against application data.

The normal Docker wrapper is:

```bash
./scripts/test-api.sh tests/Feature/Mcp
```

Verify that its Compose API service belongs to **this** worktree before using it.
During this qualification the explicitly isolated Compose project had no running
API service, so the wrapper stopped at preflight; no shared stack was tested or
started. The host PHP 8.3 alternative uses SQLite in memory:

```bash
cd api
test -f .env || touch .env
env APP_ENV=testing DB_CONNECTION=sqlite DB_DATABASE=:memory: DATABASE_URL= \
    MAIL_MAILER=array LOG_CHANNEL=null \
    /opt/homebrew/opt/php@8.3/bin/php -d memory_limit=-1 vendor/bin/pest \
    tests/Feature/Mcp \
    --fail-on-deprecation --fail-on-phpunit-deprecation \
    --fail-on-warning --fail-on-notice
```

Use your platform's PHP 8.3 path if different. The test environment pins SQLite;
the fresh-process boot tests also receive explicit in-memory configuration and
unique cache/view paths under `storage/framework/testing`, cleaned after each
test. A local environment file avoids Dotenv's missing-file warning under Pest.

Focused auth regressions also cover `DualAuthMiddlewareTest`,
`SanctumRouteAbilityContractTest`, `SanctumMappedRouteAuthorizationTest`,
`TokenPermissionsTest`, `Formy/TokenAbilityPickerIsTrueTest`,
`Security/AuthenticateJWTTest`, `LoginTest`, `Auth/RefreshTokenTest`,
`Auth/OAuthTemplateIntentTest`, all `Feature/OAuth` tests,
`Integrations/OAuthScopeGuardTest`, `Forms/AiRouteContainmentTest`, and
`RouteThrottleIsolationTest`. These verify package boot has not replaced the
existing auth/provider-login or PAT containment behavior.

### Recorded results

The final combined PHP 8.3 run passed **318 tests / 3,018 assertions**, with no
failures or errors: **103 foundation tests / 1,775 assertions**, plus **215
existing auth/provider/containment tests / 1,243 assertions**. The run enabled
failure on deprecations, PHPUnit deprecations, warnings and notices. SDK gap
observations are included in the foundation count, not counted as conformance
successes. Scoped Pint checks, Composer manifest/lock validation and PHP 8.3
platform checks also pass.

The re-qualification on `laravel/framework` `12.70.2` (November 2026, PHP
**8.3.30**, Composer **2.9.7**) ran the same two host PHP 8.3 commands with the
same four strict flags and passed **2,225 tests / 27,476 assertions**, with no
failures or errors: **1,890 foundation tests / 25,131 assertions** (every test
now under `tests/Feature/Mcp`, which has grown well beyond the original
foundation slice), plus **335 existing auth/provider/containment tests / 2,345
assertions**. Composer manifest/lock validation and the PHP 8.3 platform check
against the lock also pass.

The re-qualification after the November 2026 security update (`phpseclib/phpseclib`
`3.0.58`, `league/flysystem` `3.36.0`, `symfony/*` within `^7.4`; Laravel still
`12.70.2`; PHP **8.3.30**, Composer **2.9.7**) ran the same two commands with the
same four strict flags and passed **2,231 tests / 27,526 assertions**, with no
failures or errors: **1,890 foundation tests / 25,134 assertions** plus **341
existing auth/provider/containment tests / 2,392 assertions**. Composer
manifest/lock validation, the PHP 8.3 platform check against the lock and the
locked Composer audit (no advisories) also pass.

The re-qualification on `laravel/framework` `12.75.0` (December 2026, the
dependency security release; PHP **8.3.30**, Composer **2.9.7**) ran the same
two commands with the same four strict flags, through the Mac's heavy-job gate.
The **347 existing auth/provider/containment tests / 2,431 assertions** passed.
Under `tests/Feature/Mcp`, **1,942 of 1,944 tests** passed (**53,735
assertions**) in the combined run. The two failures were in
`Clients/McpCimdOAuthFlowTest`: under load, its local metadata-origin fixture
process missed its 5-second start timeout, and the next test got a 503 from
the same dead origin. Run again alone with the same flags, that file passed
**12 tests / 190 assertions**, and cloud CI passed it on the same lock. Neither
run reported a deprecation, PHPUnit deprecation, warning or notice. Composer
manifest/lock validation and the PHP 8.3 platform check against the lock also
pass. The locked Composer audit lists 19 advisories in three packages of the
WebAuthn chain (`web-auth/webauthn-lib`, `spomky-labs/pki-framework`,
`spomky-labs/cbor-php`). All three were already in `main`'s lock before this
release, and they are in the dependency backlog. The `laravel/framework`,
`nesbot/carbon` and `symfony/*` advisories that `main`'s lock had are gone.

## Remaining authentication, ingress, and release gates

- Integrate the [qualified OAuth foundation](development/mcp-oauth-foundation.mdx)
  with the guarded resource and actual canonical domain policies. Its real
  issuance/refresh/revocation tests are separate from this page's original SDK
  fixtures and counts. Issuer installation is disabled by default and does not
  register a resource. The later
  [client bridge](development/mcp-client-registration.mdx) supplies strict
  resource-audience/public-client claims, real CIMD/UUID OAuth paths and explicit
  persistent policy-3 cutover. Its independent consumer/required-host onboarding
  and final protected application composition remain release gates; this page's
  original SDK observations are not their qualification.
- Resolve and qualify the required protocol/preflight/schema/error/cancellation
  gaps above, select finite production limits, and independently authorize every
  tool call. Implement application operations and first-party consequential-action
  approval through their owning work packages.
- Register the production server only behind the real protected boundary.
  Qualify `/api` rewriting, discovery JSON, external URLs, challenges, TLS/hosts,
  Origin/CORS, timeouts, body/result limits, buffering, no-store, disconnects,
  throttling and multi-replica behavior through actual ingress.
- Run suitable official/community conformance tooling and MCP Inspector after
  the protected integration exists. Neither was run in this foundation slice.
- Record real-host qualification for Claude web/Desktop/Code, ChatGPT developer
  mode, OpenAI Responses API, VS Code/Copilot Chat, and Cursor. **None is certified
  by these package fixtures.** Optional extensions cannot replace their tools-only
  workflow or actual supported authentication mode.

  ### Exact modern/legacy selection precedence

  The installed `JsonRpcRequest::isLegacy()` examines **body metadata**, not the
  HTTP protocol header. Preserve this distinction when replacing its permissive
  fallback with an explicit policy:

  1. The modern selectors are
     `params._meta["io.modelcontextprotocol/protocolVersion"]` and
     `params._meta["io.modelcontextprotocol/clientCapabilities"]`.
     If neither key exists, handling is legacy. Missing, scalar, or non-empty
     list-valued `_meta` also resolves to no metadata. A `_meta` containing only
     `io.modelcontextprotocol/clientInfo` still selects legacy handling.
  2. If either selector key exists, header validation runs first:
     `MCP-Protocol-Version` must mirror the protocol-version field, `Mcp-Method`
     must mirror `method`, and `Mcp-Name` must mirror `params.name` for tools/prompts
     or `params.uri` for resource reads. Names support the specified
     `=?base64?<base64>?=` sentinel. The server then requires a string version and
     an object-shaped capabilities value, checks supported versions, and dispatches
     the method. `clientInfo` does not select the era.
  3. Without either selector, those header checks and modern version validation
     are skipped, even for `MCP-Protocol-Version: 2099-01-01` and a mismatched
     `Mcp-Method`. The observation suite reproduces missing, identity-only and
     malformed metadata variants. The new preflight must reject contradictory
     modern/header requests without rejecting legitimate 2025 initialization.
  4. Legacy `initialize` reads `params.protocolVersion` (not `_meta`), accepts
     `2025-11-25` or `2025-06-18`, and otherwise offers `2025-11-25`. The SDK does
     not save that negotiation in an HTTP session. Stateless legacy follow-ups
     omit the modern selectors and conventionally carry the selected
     `MCP-Protocol-Version`; current SDK behavior does not enforce that header.

  Modern responses place server identity in
  `result._meta["io.modelcontextprotocol/serverInfo"]`. Request `params._meta.progressToken`
  is a request-scoped progress identifier, not an era selector or authorization
  input. None of these client-supplied fields grants Formy authority.

  ## References

- [Laravel MCP 1.0.0 source](https://github.com/laravel/mcp/tree/cfa4f38f82873eeb6848527883545f98f871e229)
- [Passport 13.7.6 source](https://github.com/laravel/passport/tree/980ed27da1da67408754b7e0c13989fe05327d9e)
- [Modern Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http)
- [Modern/legacy versioning](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning)
- [Tools and schemas](https://modelcontextprotocol.io/specification/2026-07-28/server/tools)
- [Protocol cache hints](https://modelcontextprotocol.io/specification/2026-07-28/server/utilities/caching)
