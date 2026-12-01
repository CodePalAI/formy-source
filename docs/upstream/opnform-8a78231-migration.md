# OpnForm `8a78231` migration manifest

This manifest controls Formy's migration from OpnForm
`c2982e638c777ee0bbfcbf00a6ec185d4b7260c3` to
`8a78231ffc7439d0ad6347e1d30ba2504c0658b3`.

The target is the immutable commit behind upstream `main` on 2026-07-14. It
contains the v2.2.2 release plus the VSelect focus and scrolling fix. Do not
replace it with a moving branch name during this migration.

## Baseline

- Formy head: `63a3530f26dd70b6bfdd2af85b8366d83d6d6914`
- Upstream base: `c2982e638c777ee0bbfcbf00a6ec185d4b7260c3`
- Upstream target: `8a78231ffc7439d0ad6347e1d30ba2504c0658b3`
- Upstream changed paths: 789
- Formy paths different from the old base: 1,562
- Paths changed by both upstream and Formy: 311
- `check-no-enterprise.sh`: pass, 1,417 files scanned
- `check-patches.sh`: pass against `c2982e63`
- Focused submission/security PHP baseline: 34 tests, 144 assertions, no
  failures; the local PHP runtime reports them as deprecated
- Frontend unit baseline: 76 files and 1,239 tests passed
- Full backend baseline at 1 GB: 1,196 tests completed with one pre-existing
   email-logo plan-coercion assertion failure
- PHPStan baseline at 1 GB: 14 pre-existing relation/environment findings
- Pint baseline: 21 pre-existing formatting findings
- Frontend lint and production build: pass

Implementation checkpoints `fb74ba0b` and `63a3530f` adapt the confirmed
security/correctness fixes before the broader tree import. They do not change
the selected upstream target or the ownership boundaries below.

## Generated inventory

Run the inventory generator from the repository root:

```bash
node scripts/generate-upstream-migration-inventory.mjs \
   --head=63a3530f26dd70b6bfdd2af85b8366d83d6d6914 --format=summary
node scripts/generate-upstream-migration-inventory.mjs \
   --head=63a3530f26dd70b6bfdd2af85b8366d83d6d6914 --format=tsv \
  > docs/upstream/opnform-8a78231-paths.tsv
```

At the baseline above, every upstream path is classified exactly once:

| Disposition | Count | Meaning |
| --- | ---: | --- |
| `accept` | 236 | Formy did not change the path and the upstream implementation is compatible. |
| `three-way-merge` | 268 | Both trees changed the path; merge with `c2982e63` as the explicit base. |
| `Formy-wins` | 240 | Keep the Formy-owned product or schema implementation. Security fixes may be adapted separately. |
| `gated` | 19 | Import only behind a separate default-off Formy feature flag. |
| `Enterprise-delete` | 26 | Do not add or execute this path in Formy. |

Regenerate the inventory if the pinned Formy baseline, base, or target changes. A
path moving between dispositions requires review; it must not be accepted as
generated churn.

## Ownership boundaries

### Formy wins

Keep these Formy systems and their persisted data contracts:

- Paddle billing, subscriptions, pricing, entitlements, and plan policy
- CurrentActor and the Formy-owned external identity boundary
- Route-compatible disabled OIDC responses
- `form_versions` and Formy's restore workflow
- Formy's computed fields and server-authoritative resolver
- Browsershot/HMAC submission PDFs and Formy's `pdf_templates` schema
- Signature evidence, signer verification, and signed-submission metering
- Hebrew/RTL defaults, content, dashboard, editor, imports, and SEO surfaces

Do not add upstream Stripe Cashier, self-hosted license/plan-override services,
generic `versions`, FPDI/FPDF/PDF.js, or computed-variable runtime/schema. Their
source, migrations, tests, client routes, and dependencies are classified as
`Formy-wins` even when upstream added them in a new path.

### Enterprise delete

Do not add `api/app/Enterprise`, Enterprise tests, Enterprise identity models,
identity factories/migrations, `App\\Enterprise` imports, or `@enterprise`
imports. `scripts/check-no-enterprise.sh` must pass immediately after every
tree-import checkpoint.

### Gated V2 code

The following product additions may be imported only behind independent
default-off flags:

- input masks
- select option images
- SDK and editor bridge
- focused-form auto-next
- OverlayScrollbars

An off flag means the editor control is absent, the public runtime does not
mount the feature, and no public bundle or marketing claim exposes it. Shared
files that contain one of these features remain `three-way-merge` paths; the
flag must be applied while resolving that merge.

## Schema gate

Before running migrations, review every new migration in the generated TSV.
The production upgrade must be additive.

Explicitly retain and adapt:

- `forms.auto_increment_sequence`, including a completed-submission backfill
- the chunked `form_submissions.public_id` backfill

Explicitly omit:

- generic `versions` and its indexes
- upstream `pdf_templates` and PDF columns
- upstream `computed_variables`
- upstream plan overrides, licenses, and legacy-plan grandfathering
- Enterprise identity tables
- Stripe billing schema changes

Both retained migrations must be idempotent. Existing non-null UUIDs and
non-zero form sequences must not be rewritten.

## Import gates

1. All 789 paths are present in the generated TSV and none are unclassified.
2. Every `Formy-wins`, `gated`, and `Enterprise-delete` path has an explicit
   owner before source files are copied.
3. Dependency manifests are reconciled manually. PHP moves to 8.3, while
   Paddle and Browsershot remain. Stripe Cashier, mpociot/versionable,
   FPDI/FPDF, and PDF.js remain absent.
4. Fresh and pre-bump PostgreSQL migration rehearsals pass before backend
   behavior is enabled.
5. Composer discovery, Nuxt prepare, the Enterprise guard, and focused tests
   pass at each import checkpoint.

## Implemented behavior slices

The following target behaviors are already adapted to Formy's ownership model:

1. Webhook HTTPS/public-IP validation, DNS pinning, and redirect suppression
2. Workspace-configurable expiration for externally shared uploaded-file links
3. Atomic per-form generated ID allocation
4. Matrix/select normalization and rich-text purification at request, storage,
   and resource boundaries
5. Submission UUID backfill and UUID-only certificate verification
6. Dedicated public-upload and export/status rate-limit buckets
7. RTL DateInput, VSelect, decimal slider, password-cookie, local-date, and PostgreSQL health fixes
8. Independent default-off runtime, editor, persistence, and dependency gates
   for input masks, select option images, the SDK/editor bridge, focused-form
   auto-next, and OverlayScrollbars

Signed S3 uploads remain on Formy's host-only signature contract. Upstream's
client replay patch is not imported because Formy intentionally signs no extra
request headers.

The tree-import checkpoint applies all 236 `accept` paths and 85 marker-free
explicit-base merges. The remaining shared conflicts stay on their Formy
implementations unless a target behavior is explicitly adapted and validated.

## Target validation

Validation against the completed target tree:

- Frontend ESLint: pass
- Frontend Vitest: 126 files, 1,659 tests passed
- Nuxt production build: pass, 176 MB output (20.2 MB gzip)
- Backend Pest at 1 GB: 1,412 tests, 4,984 assertions passed; PHP 8.5 reports
   vendor reflection deprecations
- PHPStan at 1 GB: pass with zero errors
- Pint: every migration-touched PHP file passes; the full repository retains
   23 pre-existing formatting findings outside the touched set
- Composer validation, optimized autoload generation, and package discovery:
   pass with existing wildcard-constraint and test PSR-4 warnings
- PostgreSQL 16: current-tree `migrate:fresh` and
   `63a3530f`-to-current upgrade rehearsals pass
- Migration inventory, patch guard, and Enterprise guard: pass