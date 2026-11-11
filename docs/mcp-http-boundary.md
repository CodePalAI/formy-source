---
title: "MCP guarded HTTP boundary"
description: "Version-aware preflight, finite limits, SDK adapters, executable qualification, and mandatory integration gates."
---

## Status

This is an independently qualified **route-local transport component**, not a
production MCP endpoint or a completed protected transport. It builds on the
[installed package foundation](mcp-foundation.md): Laravel MCP `1.0.0`, Laravel
`12.66.0`, Passport `13.7.6`, League OAuth2 Server `9.4.1`, and PHP `8.3.30`.
The lock has since moved Laravel alone to `12.70.2`, re-qualified as recorded in
the foundation document.
The original transport slice changed no dependency, provider, authentication
guard, configuration file, operation manifest, Kernel middleware, or route.
Subsequent integration now supplies a separate default-off resource installation;
these original fixture results must not be mistaken for its qualification.

This boundary supplies an abstract guarded application adapter. Its concrete
fixture server and synthetic tool handler are under `api/tests/Mcp/Fixtures/`, registered
only by tests at `/__tests/mcp-guarded`. Tests use the real JWT login/guard and
isolated in-memory SQLite. That authenticates the fixture; it does **not**
substitute JWT for production MCP OAuth. Raw SDK fixtures remain separately
registered at `/__tests/mcp`.

The subsequent [authorized read runtime](development/mcp-read-runtime.mdx)
provides a separate real server, canonical handler and seven read adapters.
It uses actual dedicated OAuth and safe contracts, adds snapshot-bound catalog
continuations and a complete response-byte limit. Its separate guarded
installation registers the resource only with `FORMY_MCP_ENABLED=true`, and
still requires real OAuth and a dedicated cursor key. Its qualification is
separate from these JWT fixtures and does not approve a production release.

**An early Kernel wrapper is not a pre-decoding memory boundary.** Installed
Laravel's `Request::capture()` calls `createFromBase()`, which calls `json()` for
JSON requests before any Kernel middleware. Limits enforced at ingress before
PHP are the authoritative initial-allocation gate. Early application validation
still bounds later normalization and dispatch.

## Integration contracts

All service types below are in `App\Service\Mcp\Transport`.

| Interface | Contract |
| --- | --- |
| `McpTransportPolicy` | Immutable exact-Origin allowlist and supported modern/legacy revision subsets. No request-host, wildcard, or configuration fallback. |
| `McpTransportLimits` | Immutable, named finite ceilings. All must be positive; depth is at most 128; default page size <= maximum page size <= catalogue ceiling. |
| `McpRequestValidator::validate(Request): McpRequestContext` | Validates the raw HTTP/JSON-RPC request or throws `McpProtocolException`. Constructor dependencies: policy, limits, `McpCatalogCursor`. |
| `McpRequestValidator::toolArguments(Request): stdClass` | Requires an unchanged validated `tools/call` context and extracts original bounded JSON without associative conversion or global input transformations. Use this input for the canonical schema layer. |
| `McpCatalogCursor::decode(mixed, int\|string\|null $id = null): int` / `encode(int, ?string $snapshot = null): string` | Strict canonical catalogue offset codec, using the same limits. Optional lowercase hex64 snapshot is retrieved with `snapshot(mixed, $id)`. Not a domain-data or authorization cursor. |
| `App\Http\Middleware\Mcp\ValidateMcpHttpRequest` | Injects validator and policy; attaches validated context and applies no-store to preflight errors and downstream responses. Does not authenticate. |
| `McpRequestContext::fromRequest(Request): self` | Requires request attribute `formy.mcp.transport`. Throws if missing. The context is not a credential or execution authority. |
| `GuardedMcpServer` | Abstract SDK subclass, injected with SDK `Transport`, current HTTP `Request`, policy and limits. Requires preflight context and matching SHA-256 raw bytes. The concrete real server belongs to the separately registered authorized runtime. |
| `McpToolCallHandler` | Unbound by default; the explicit runtime registration binds the real canonical adapter. Extends SDK `Method` with `handle(JsonRpcRequest, ServerContext): iterable\|JsonRpcResponse`. Missing binding returns a redacted SDK internal error, never stock `CallTool` fallback. |

The request context contains only `protocolVersion: string`, `modern: bool`,
`method: string`, `id: int|string|null`, `bodyHash: string`, `pageSize: ?int`,
`catalogOffset: ?int`, and optional trailing `catalogSnapshot: ?string` and
`toolName: ?string`. The real runtime uses the validated original tool name
rather than the SDK parameter bag.
It stores neither credentials nor a canonical user.
The independent OAuth layer supplies its own immutable credential/grant context;
do not infer authority from client metadata, names, IDs, cursors or this context.

`McpProtocolException` exposes `rpcCode`, `httpStatus`, `requestId`, and optional
`data`; `response(bool $legacy = false)` produces the JSON-RPC error. The HTTP
middleware catches this expected rejection only. Unexpected SDK failures retain
the SDK's reporting/redaction behavior; production debug output must remain off.

The canonical handler must enforce live grants, canonical input and output
schemas, finite result limits, safe projections, and explicit execution context
before dispatch/streaming. The SDK's associative request decoder collapses nested
empty objects/lists: use `McpRequestValidator::toolArguments($httpRequest)` when
passing input to the canonical schema validator, not SDK params or Laravel
`input()`. The accessor returns a fresh original object tree, preserving arrays,
explicit null, empty/whitespace strings and missing fields. An omitted root
`arguments` becomes an empty object; explicit null/list roots are rejected.
It repeats bounded decoding and verifies the preflight body hash. This component
preserves and checks envelope, `params`,
`_meta`, capabilities, identity, and root `arguments` shapes; it is not another
domain-schema implementation.

### Policy and limit configuration

The OAuth/coordinator-owned provider must inject explicit instances. These
constructors are executable without configuration or production registration:

```php
use App\Service\Mcp\Transport\McpTransportLimits;
use App\Service\Mcp\Transport\McpTransportPolicy;

$policy = new McpTransportPolicy(
    allowedOrigins: [],
    modernVersions: ['2026-07-28'],
    legacyVersions: ['2025-11-25', '2025-06-18'],
);
$limits = new McpTransportLimits();
```

Suggested configuration mapping is `mcp.formy.transport.allowed_origins`,
`modern_versions`, `legacy_versions`, and `limits.<snake_case_name>` below.
**Those entries and provider bindings are not added by this slice.** The earlier
`mcp.formy.protocol.*` arrays remain package-qualification inputs, not an implicit
route switch or a second runtime version policy.

| Constructor name | Suggested limit key | Default / meaning |
| --- | --- | --- |
| `maxBodyBytes` | `max_body_bytes` | 262,144 raw bytes, regardless of a smaller declared Content-Length |
| `maxJsonDepth` | `max_json_depth` | 32 nested containers; root object counts as one |
| `maxIdBytes` | `max_id_bytes` | 128 bytes for string IDs, progress tokens and each client name/version |
| `maxMethodBytes` | `max_method_bytes` | 128 bytes |
| `maxNameBytes` | `max_name_bytes` | 2,048 decoded UTF-8 bytes |
| `maxHeaderBytes` | `max_header_bytes` | 4,096 bytes per inspected header/original Accept, not an aggregate ingress header limit |
| `maxCursorBytes` | `max_cursor_bytes` | 256 encoded bytes |
| `defaultPageSize` | `default_page_size` | 15 eligible catalogue entries |
| `maxPageSize` | `max_page_size` | 50 entries; larger/noninteger/nonpositive requests are errors, not silently clamped |
| `maxCatalogItems` | `max_catalog_items` | 1,000 eligible entries; exceeding the ceiling is an explicit server error |

These are tested candidate ceilings, not load-tested production capacity claims.
Tests exercise both default body/depth/ID/method/name/header/page/catalogue
boundaries and smaller injected limits, including an exact valid cursor-length
boundary. Zero is never an unlimited sentinel. Response bytes, operation cost,
duration, concurrency and domain-data pagination require their owning layers.

## Version selection and metadata precedence

The enabled policy is the single source for modern discovery, version errors,
and legacy selection. Only the installed, tested revisions can be configured.
You may disable either era or select a legacy subset, but not all revisions.

| Era | Request contract |
| --- | --- |
| Modern `2026-07-28` | No initialization required. Every request includes object-shaped `params._meta`, its protocol version, object client capabilities and bounded client identity. Mirrored headers must match. |
| Legacy `2025-11-25`, `2025-06-18` | `initialize` uses `params.protocolVersion`, object `params.capabilities`, and object `params.clientInfo`. A headerless unsupported requested revision negotiates the first enabled legacy revision. Subsequent calls/initialized notifications require an enabled legacy `MCP-Protocol-Version` header. |

Modern metadata keys are exactly:

- `io.modelcontextprotocol/protocolVersion`
- `io.modelcontextprotocol/clientCapabilities`
- `io.modelcontextprotocol/clientInfo`, containing string `name` and `version`

The response identity key is
`result._meta["io.modelcontextprotocol/serverInfo"]`. `params._meta.progressToken`
is bounded progress metadata only.

Preflight first checks raw JSON/envelope/object shapes. Any present `_meta` must
be an object, even for legacy calls. It then rejects an unknown version header.
Either modern discriminator key **or a modern version header** requires the
complete modern metadata set. A header-only modern request cannot select legacy
handling. Identity-only, missing, scalar or list metadata cannot bypass this.
Modern metadata carrying a legacy revision is rejected. Metadata and header
versions must agree before SDK dispatch.

`MCP-Protocol-Version` mirrors modern body metadata; `Mcp-Method` mirrors
`method`; `Mcp-Name` mirrors `params.name` for `tools/call`. Method/name headers
are optional for legacy clients, but any supplied mirror must match. A name
header on a nameless method is rejected. Header names are case-insensitive;
values and decoded names are case-sensitive.

Plain mirrored headers contain visible ASCII with no leading/trailing whitespace.
For UTF-8 or literal sentinel names, use exactly
`=?base64?<canonical Base64 of UTF-8 bytes>?=`. Padding and alphabet must be
canonical; malformed delimiters, invalid UTF-8 and ambiguous encodings are
rejected. A literal name beginning with the sentinel must itself be encoded.
Duplicate inspected headers are rejected when represented as multiple values by
Laravel; real ingress header normalization still requires qualification.

Legacy requests are intentionally **stateless**. Initialization does not create
a session, and a correctly versioned call can run without an earlier initialize.
No session ID is issued. Arbitrary session headers do not grant authority,
resumption or replay semantics. Legacy results do not acquire modern
`resultType`, cache hints, or per-request server identity. Headerless calls do not
silently assume the unqualified `2025-03-26` revision.

The tested profile permits `ping`, `tools/list`, `tools/call`, modern
`server/discover`, legacy `initialize`, and legacy `notifications/initialized`.
Discovery truthfully lists enabled revisions from both eras and only the tools
capability with `listChanged=false`. Resources/prompts can be added through later
explicit qualification; they are not permanently excluded. Tasks, subscriptions,
sampling, elicitation/MRTR, Apps/UI and search remain unadvertised and rejected
in this profile. Cancellation notifications are rejected, not falsely acknowledged.

## HTTP and catalogue behavior

Origin is optional for non-browser clients. Every **present** Origin must match
an explicitly configured canonical HTTP(S) origin. `[]` denies all present
Origins. Null/empty origins, wildcards, suffix tricks, userinfo, paths, query
strings, fragments and multiple origins are rejected. Host casing/default ports
normalize; alternate ports remain distinct. This is not a CORS configuration.

Requests require unencoded `application/json`, optionally with UTF-8 charset.
Accept must permit both JSON and request-scoped SSE, including wildcard and
quality-specificity handling. The validator uses
`AcceptsJsonMiddleware::ORIGINAL_ACCEPT_ATTRIBUTE` (`formy.original_accept`),
not the global middleware's replacement value. Before that global middleware
runs, it reads the original request header directly.

JSON-RPC requires one object, version `2.0`, a bounded method, valid ID and
object-shaped parameters. Batches, scalar envelopes, response envelopes,
unexpected envelope/method fields, unsafe integer IDs and object/list confusion
are rejected before tool dispatch. IDs are bounded strings or integers in
`[-9007199254740991, 9007199254740991]`; null IDs are invalid. Only the explicitly
supported initialized notification may omit an ID.

| Outcome | HTTP / JSON-RPC behavior |
| --- | --- |
| JSON or request-scoped SSE success | 200; SSE includes `X-Accel-Buffering: no` |
| Legacy initialized notification | 202, empty body |
| Invalid JSON | 400 / `-32700` |
| Invalid envelope, ID or depth | 400 / `-32600` |
| Invalid params, metadata, paging or cursor | 400 / `-32602` |
| Header mismatch / unsupported revision | 400 / `-32020` or `-32022` |
| Disallowed Origin | 403 |
| Unsupported request method | 404 / `-32601`; unsupported notifications return 400 |
| GET, HEAD or DELETE at the fixture route | 405, `Allow: POST` |
| Unacceptable Accept / media type | 406 / 415 |
| Excessive raw bytes or numeric Content-Length | 413 |
| Missing canonical handler / oversized eligible catalogue | 500 / `-32603`, redacted SDK error |
| Failed synthetic tool execution | 200 with `isError: true`, not a success-shaped tool result |

Known valid request IDs are retained on protocol errors. Unknown IDs are omitted
for modern errors; errors under an explicit supported legacy header include null.
OAuth's own 401/403 challenge semantics remain its integration responsibility.

Middleware-covered responses carry `Cache-Control: private, no-store, max-age=0`,
`Pragma: no-cache`, and `Expires: 0`, including downstream 401, authorization 403,
SDK failures and SSE. Modern catalogue/discovery cache hints stay private with
zero TTL even if a subclass supplies permissive SDK cache hints.

Catalogue cursors are canonical Base64 of `{"offset":N}` or
`{"offset":N,"snapshot":"<lowercase hex64>"}`, with positive
integer offset below the ceiling. Extra/duplicate fields, noncanonical JSON,
negative/zero/string/exponent offsets and stale end offsets are errors. Every
page recomputes eligible tools for the caller; a cursor never bypasses
registration checks. Bare offset pagination is not a snapshot guarantee.
The real runtime requires its live permission/catalog snapshot on continuations;
the earlier fixtures retain bare offsets. Catalog changes can require discovery
to restart. The SDK materializes eligible entries
before the ceiling check; this is not a lazy large-registry implementation or a
schema-byte bound.

## Evidence and mandatory remaining gates

`McpHttpPreflightTest`, `McpGuardedTransportTest` and
`tests/Unit/Service/Mcp/` are positive guarded qualification. The original
`McpProtocolGapsTest` remains a raw-SDK observation suite. Separately,
`McpGuardedIngressGapsTest` records remaining request-construction and
application-stack gaps:

The raw and route-local fixtures intentionally omit subsequent protected
integration. Their original observations below are not a statement that the
current early boundary, dedicated OAuth, or configured runtime is absent. See
the [current installation contract](development/mcp-read-runtime.mdx) and
[ingress controls](configuration/mcp-http-boundaries.mdx) for those layers;
real-client, socket/proxy and deployment gates remain.

| Observation or gate | Required owner/control |
| --- | --- |
| `Request::createFromBase()` decodes JSON before any Kernel middleware. The oversized route-local fixture is rejected before SDK dispatch but was already decoded. | Finite path-specific ingress body/header ceilings before PHP are the initial-allocation gate. Coordinator-owned early exact-path validation reuses these definitions to bound later normalization/dispatch; it cannot undo or prevent the framework's first decode. No vendor/framework override is introduced. |
| Global `ValidatePostSize` handles a nonnumeric Content-Length first, returning generic 413 without MCP error/no-store shaping. | Coordinator-owned early path-scoped rejection and outer response shaping. Do not change unrelated REST behavior or weaken the observation into conformance. |
| Global JWT fingerprint/custom-domain/maintenance/CORS responses can precede the route stack. | Qualify actual dedicated OAuth routing, early wrapper ordering, errors, challenges and no-store; do not reuse the fixture's browser/JWT group as production OAuth. |
| No real credential/grant context or canonical operation adapter is wired here. | Integrate the dedicated bearer OAuth guard, active resource/grant checks, canonical schemas/projections and per-call authorization. Preserve fail-closed unbound handler behavior. |
| Input/output schema enforcement and result-byte/operation-cost bounds are not supplied by SDK metadata. | Canonical operation/schema layer; keep invalid-schema raw-SDK observations until its positive guarded tests pass. |
| In-process SSE captures progress plus final output, not socket cancellation or proxy flush timing. | Real PHP HTTP/proxy disconnect, buffering, timeout and multi-replica tests; any needed maintained adapter/upstream remediation. |
| No production discovery route, issuer/resource/URL rewrite, CORS, rate-limit or infrastructure configuration is added. | Coordinated protected registration and real ingress qualification before enabling transport. |
| No required external client or Inspector/conformance harness was run. | Qualify Claude web/Desktop/Code, ChatGPT developer mode/Responses API, VS Code/Copilot Chat and Cursor in their actual supported authentication mode. |

Passing an observation test reproduces the remaining defect; it is **not** a
conformance success. Do not claim socket disconnect cancellation, persistent
subscriptions, stream resumption, or business-job cancellation from captured
SSE frames. The installed SDK checks `connection_aborted()` in its
iterable-returning transport path, not the callback loop used by this server.
Neither path has a qualified socket/proxy cancellation guarantee here.

Adapters use supported server/method/serialization extension points, not vendor
patches. Revisit them when the installed package provides equivalent strict
behavior: preserve the positive tests and convert the corresponding raw
observations before removing an adapter. Optional capabilities require a new
qualified profile, not just another advertised SDK flag.

### Reproduce safely

Use this worktree's restored dependencies, PHP 8.3, no cached application
configuration, and explicitly isolated test storage. Follow the foundation's
environment precautions; do not run against a shared Docker stack or application
database.

```bash
cd api
test ! -e bootstrap/cache/config.php
env APP_ENV=testing DB_CONNECTION=sqlite DB_DATABASE=:memory: DATABASE_URL= \
    MAIL_MAILER=array LOG_CHANNEL=null \
    /opt/homebrew/opt/php@8.3/bin/php -d memory_limit=-1 vendor/bin/pest \
    tests/Unit/Service/Mcp tests/Feature/Mcp \
    --fail-on-deprecation --fail-on-phpunit-deprecation \
    --fail-on-warning --fail-on-notice
```

The main implementation commit (`2d3f400c8`) contributes **228 tests / 901
assertions**: **226 positive tests / 890 assertions**, and **2 ingress observations
/ 11 assertions**. Its final
combined PHP 8.3 run also includes the original **103 foundation tests / 1,775
assertions** and **215 existing auth/provider/containment tests / 1,243
assertions**, for **546 passing tests / 3,919 assertions**, with no failures,
errors or skipped tests. It enables failure on deprecations, PHPUnit
deprecations, warnings and notices. Scoped Pint passes.

The request-construction correction adds one further observation, with no
production-code change. Its focused PHP 8.3 rerun passes **3 ingress observations
/ 15 assertions**, including direct `Request::createFromBase()` construction
before any Kernel middleware. The 546-test combined count above predates that
additional observation; it is not presented as a new combined run.

Use the existing auth/provider/containment selectors listed in the foundation
record alongside the command above to reproduce the combined selection. Raw-SDK
observations remain part of the foundation count, not conformance successes.
The run uses host PHP 8.3 and isolated SQLite, not a shared Docker stack. No new
package restoration or network access is needed. Real ingress/socket and
required-client qualification remain unrun gates, not inferred successes.
