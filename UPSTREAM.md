# Upstream integration

Formy is a derivative of [OpnForm](https://github.com/OpnForm/OpnForm) imported into this repo via a squashed merge at the repo root (flat layout — `api/`, `client/`, `docker/`, etc. live directly at the repo root, matching upstream's own layout so no relative path inside upstream files has to change).

## Pin

- Upstream remote: `https://github.com/OpnForm/OpnForm.git` (added as `upstream`).
- Pinned ref: `main` (rolling SHA pin — no tag)
- Pinned commit: `8a78231ffc7439d0ad6347e1d30ba2504c0658b3`
- Pinned commit (short): `8a78231f`
- Pin date: 2026-07-19
- Previous pin: `c2982e638c777ee0bbfcbf00a6ec185d4b7260c3` (2026-04-27) — superseded by the controlled v2.2.2 migration documented in `docs/upstream/opnform-8a78231-migration.md`. The migration classifies all 789 changed paths, preserves Formy-owned billing, versions, PDFs, computed fields, signatures, imports, and Hebrew/RTL behavior, excludes Enterprise and incompatible upstream subsystems, and gates five optional V2 features independently.
- Import method: `git merge <pinned-commit> --allow-unrelated-histories --squash`, followed by a single squash commit recording the pinned SHA. We chose squash over a full subtree merge so local history stays linear and easy to audit.

The pin is a rolling SHA against `upstream/main` rather than a released tag because useful security and parity fixes ship to `main` continuously. Each pin bump is recorded in this file with a short rationale. `scripts/check-upstream-pin.sh` verifies that the SHA in `UPSTREAM.md` remains reachable from `upstream/main` and reports commit lag without failing normal CI merely because upstream advanced.

## Review status

Reviewing the lag without bumping the pin is a supported state: `check-upstream-pin.sh` reports lag but does not fail. Record each review here so the next reviewer starts from the last verdict instead of re-auditing the same commits.

- Reviewed through: `b80a17b2b8a68b506b196023335cb93c6342ffdd`

That line is machine-readable and is the one number that matters day to day. Lag from the *pin* counts everything absorbed by the last migration and everything triaged since, so it only ever grows and quickly stops meaning anything — at the time of writing it reads 42 while just 0 commits are actually un-triaged. `scripts/report-upstream-drift.sh` reports both, and `scripts/check-upstream-pin.sh` fails if the marker ever falls behind the pin or drifts off `upstream/main`, which is what keeps this section honest.

### Reviewed through `b80a17b2b` (2026-08-30)

18 commits triaged since `3cda32d97`. Nine belong to the MCP arc and stay deferred with the rest of it (Formy has no MCP surface; adopting the server would mean owning an unauthenticated tool endpoint for a product whose users are not developers). `17a595d81` was already superseded. The remaining eight were adopted, all of them re-derived against Formy's diverged code rather than cherry-picked:

- **Relative signed URLs** (`2c466ba58`). Adopted, widened: Formy accepts a relative **or** absolute signature, because links generated before this change are already sitting in delivered webhooks and exported CSVs and must not start 403-ing.
- **Transient public-form failures** (`ec9675097`). Adopted with a distinction upstream does not make: a 401/403/410/422/451 is permanent, so the retry button is suppressed rather than offering an action that cannot work.
- **Email account flows** (`0397909c4`). Adopted. Per-IP hourly limit raised 30 → 60 for Israeli CGNAT, where one address can front a whole building; locking someone out of account *recovery* is the worse failure.
- **Definition validation** (`94d08800b`). Adopted and extended. The audit found that the hardcoded `/` regex delimiter silently broke `^\d{2}/\d{2}/\d{4}$` — the canonical Israeli date. `FormRegex` picks a delimiter that does not appear in the pattern. Condition trees are now depth- and count-capped at save *and* evaluation time, and duplicate property ids are rejected.
- **Chunk error observability** (`3f9dd9a2f`). **Deliberately not ported.** Upstream's `emitRouteChunkError: 'manual'` would regress Formy, whose plugin reloads at the *current* route while Nuxt's built-in reloads at the *target* route. Formy instead budgets one reload per path per minute and reports what the budget could not fix, so a broken deploy produces signal instead of an invisible loop.
- **VSelect ids** (`82ab5bb35`). Adopted. Option ids were global, so two selects on one page — city plus region is routine — produced duplicate DOM ids and pointed `aria-activedescendant` at the wrong list.
- **Self-hosting public URL** (`f6b1a67a5`). Adopted, and it exposed a real pre-existing bug: `api/.env.docker` never set `FRONT_URL`, so every Docker install sent emails whose links had no host.
- **PDF templates** (`b80a17b2b`). The computed-field half was already satisfied by `StoreFormSubmissionJob::applyComputedFields()`. Adopted the zone-integrity half: a malformed zone no longer fatals inside a queued job (a PDF that simply never arrives), and a zone pointing at a deleted field is rejected at save instead of rendering an empty box.

`php artisan formy:audit-form-definitions` reports stored definitions the new rules would now reject. It is read-only: those forms were saved legally under the old rules, and rewriting someone's logic unattended is a second silent change on top of the first.

### Reviewed through `3cda32d97` (2026-08-23)

- **Deferred with the remote MCP/guest-draft product.** `3cda32d97` *Make guest previews read-only* (#1274) hardens the newly launched MCP guest-draft contract: neutral handles replace implicit editor handoffs, previews remain read-only until explicit action, and ChatGPT widget remounts recover cleanly. Formy has none of the affected MCP apps, tools, draft services, plugin packages, Blade widget, or `/agent-drafts/preview` route. Importing any isolated piece would provide no capability and would bypass the still-unresolved OAuth, transport, write-scope, retention, and handoff decisions recorded under items 5 and 6.
- The security direction agrees with Formy's current boundary: anonymous AI and guest completion reads remain hard-off, and no unauthenticated draft can acquire an editor handoff. Revisit the full commit, not fragments, only if the remote-MCP guest-draft product is approved.

### Reviewed through `ebb1abb46` (2026-08-23)

- **Partially ported; MCP/plugin half remains deferred.** `ebb1abb46` *Improve AI-generated form quality* (#1273) introduced one authoring baseline shared by native AI prompts, MCP validation warnings, and an OpenAI/Codex plugin. Formy ports the native prompt improvement as `AgentFormAuthoringGuide`, adapted so respondent copy, contextual action labels, and completion messages are explicitly Hebrew-first. It is injected into both complete-form and add-fields prompts without replacing Formy's stronger payment-safety, computed-field, presentation-mode, notification, and blueprint-sanitizer rules.
- The commit's `AgentFormQualityAnalyzer`, MCP resources/tools/server changes, and plugin files remain part of the deferred remote-MCP product. They have no local caller, depend on the absent MCP field catalog and transport, and would not improve native generation merely by existing. Revisit them with item 5.2, when non-blocking warnings have a real agent correction loop.

### Reviewed through `4f6f371ce` (2026-08-23)

The 2 non-merge commits in `aee613da0..4f6f371ce`:

- **Deferred with the MCP product, not independently portable.** `51a44c43e` *Add MCP output schemas* (#1271) describes the response shapes of the 20-tool remote MCP surface introduced by the already-deferred six-commit MCP/OAuth/guest-draft arc. Formy intentionally has none of those `App\Mcp` tools or the Laravel MCP transport installed. Importing only their schemas would add references to absent classes and provide no capability; importing the tool surface would reverse the recorded OAuth, transport, write-scope, and tenant-security decision without completing its prerequisites. Revisit this commit only as part of item 5.2 or a separately approved remote-MCP product.
- **Ported against Formy's real normalization path.** `4f6f371ce` *Preserve strikethrough in form help text* (#1272) adds `<s>` to the purifier allowlist and an update regression proving unsafe attributes and scripts are still removed. Upstream's second regression targets `FormDataNormalizer`, which belongs to the deferred MCP arc and does not exist in Formy; Formy's test exercises `UserFormRequest::prepareForValidation()` instead, the actual path that sanitizes persisted field help.

### Reviewed through `aee613da0` (2026-08-24)

The 9 non-merge commits in `c91db0f7..aee613da0`:

- **Ported.** `2a01e558e` *Harden submission formatter URL and email links* (#1263) and `fe82471b1` *Display uploaded images in email notifications* (#1238). Both were re-implemented rather than merged, because both touch `FormSubmissionFormatter`, which Formy has rewritten for Hebrew. See the seams in `PATCHES.md`; the substantive divergences are:
  - Link hardening is enforced by a standalone `api/app/Service/Forms/ExternalLinkSanitizer.php` rather than inline in the formatter, and it does **not** use `parse_url()`. `parse_url()` is byte-oriented: given `https://דוגמה.co.il` it does not fail, it silently returns a host with every UTF-8 continuation byte replaced by `_`. Rebuilding an `href` from that emits a corrupted destination, so a Hebrew-first product cannot use it. The sanitizer splits the URL itself and validates the host against a Unicode-aware pattern, so IDN and punycode both survive intact.
  - Inlined images share the PDF's byte budget instead of getting their own. A transport rejects an oversized message *whole*, so two independent ceilings can add up to a message nobody receives; the PDF is served first because it is the fiscal artifact. Type is decided by content sniffing, never by the respondent-supplied extension, and SVG is excluded.
- **Superseded, do not port.** `2a1370da6` *keep block settings on the rendered page* (#1269). Formy fixed the same root cause three days earlier in `5ff2a9e7f` with a single-pass design that derives page groups and boundaries together, plus three test files upstream has no equivalent of. Merging would replace a better fix with a worse one.
- **Deferred pending a product decision.** The six-commit MCP and OpenAI-plugin arc — `599847748` (#1261), `262e07a21` (#1265), `ec1e059e4` (#1266), `519c097f3` (#1267), `7af20ce79` (#1268), `aee613da0` (#1270). Tracked as items 5 and 6 of the parity review. The reasons are narrower than they first look, and are recorded here so they are not re-derived wrongly:
  - **Item 5 (agent-facing API): containment is complete; MCP remains deferred.** Local stdio can use a scoped Sanctum PAT from the environment and should not grow an OAuth flow. Remote Streamable HTTP is a different product and would require audience-bound OAuth 2.1; a long-lived PAT is simpler locally, not universally safer. Stage 5.0 now enforces an explicit route-to-ability map in `config/sanctum-routes.php`, including `any` and `all` requirements. Unmapped PAT routes are concealed as 404, missing abilities are 403, destructive/submission/member routes remain unmapped, correctly scoped cross-tenant resources are 404, and same-tenant role denials remain 403. `SanctumRouteAbilityContractTest` validates the live route map and preserves JWT behavior. Token lifecycle hardening, an MCP transport, agent writes, submission scopes, and remote OAuth are still separate unbuilt stages.
  - **Item 6 (guest AI): the public-route hazard is closed; guest generation remains hard-off.** Every existing AI authoring operation now requires `resolve.actor` plus `auth.multi`, independent of pricing mode. Requests have centralized character/JSON/block/output ceilings, provider diagnostics redact prompts and schemas, and authenticated formula generation consumes/refunds the shared monthly AI allowance like the other AI surfaces. `GuestAiAvailability` requires deployment intent, credentials, and code-level capability/handoff readiness; that readiness constant remains false, so configuration alone cannot expose guest AI. Public CTAs lead unauthenticated visitors to registration, `/forms/create/guest` keeps `aiAvailable: false`, and the marketing pages derive the authenticated Free/Lite allowances from the plan matrix. Capability ownership, durable guest budgets, captcha, handoff, retention, and anonymous completion reads remain unbuilt product stages.
  - **The OpenAI plugin manifest should not be ported at all.** OpenAI deprecated plugins in favour of GPT Actions and then MCP; the `ai-plugin.json` half of the arc is built to a dead spec.

### Reviewed through `7cfbd8b4` (2026-08-16)

All 28 non-merge commits in `8a78231f..7cfbd8b4` were audited commit by commit against the real tree. Verdict:

- **Already present.** Most had been implemented independently in Formy, frequently already Hebrew-adapted: form-save validation errors (#1211), RTL date-picker arrows (#1202), email double-escape (#1223), CSV UTF-8 BOM (#1217), bounded page sizes (#1225), file preview (#1209), footer legal links (#1245), the Make/Pabbly/Albato handlers (#1214, #1226, #1222, #1228, #1230), the workspace delete guard (#1249), and half of #1221.
- **Excluded from the pin by ownership policy.** Lifetime-license entitlements (#1212), OIDC account linking (#1220, #1224), the upstream pdf-editor subsystem (#1216, #1243), codex worktree scripts (#1213, #1218), Synology docs (#1246), and the force-English live demo (#1248). The PDF subsystem has since passed a separate conditional adaptation/security spike: qpdf normalization, a no-network Chromium Unicode overlay, and an FPDI/FPDF inert rebuild are viable on a prepared container, but no production route, schema, dependency, or editor was added; Vapor and unprepared self-hosted images remain a hard no-go.
- **Genuinely missing, now closed.** Signature normalization (#1236), the audio block (#1197), submission retention (#1215), and AI formula generation (#1194). #1194 was *adapted rather than ported*: it targets upstream's `computed_variables` subsystem and formula language, neither of which Formy has, so the generator was re-aimed at Formy's own computed-field engine and its restricted grammar. The audio block (#1197) was ported on a branch but landed on `main` independently in the meantime as the RTL-native `nf-audio` block; that implementation is the more mature of the two (dynamic AI schema, content-sniffed upload allowlist, richer Hebrew search aliases), so the port was dropped in its favour. See `PATCHES.md` for the seams.

### Why the pin was not bumped

Bumping is a controlled migration, not a cleanup step. Measured against `c91db0f7`:

- 183 upstream paths changed; **113 of them collide with Formy-modified files** — a 62% conflict rate.
- 16 collisions land in subsystems Formy consciously rejected — lifetime licenses, OIDC, the upstream pdf-editor, `computed-variables/`, and `api/app/Service/Formulas/Validator.php` (which competes with Formy's own `api/app/Service/Forms/Computed/FormulaValidator.php`, written against Formy's grammar).
- One collision is `client/data/live-demo-scenarios.js`, deleted on purpose — see the live-demo seam in `PATCHES.md`. Merging would resurrect it.

Since every commit in the range is now present, adapted, or consciously excluded, the pin carries no outstanding feature debt. Bump it only as a deliberate migration with a regenerated ownership manifest, following the procedure below.

### Not yet reviewed

- Nothing outstanding. `upstream/main` is at `b80a17b2b` and every commit since the pin has been triaged. This heading is the one most likely to go stale, which is why the `Reviewed through:` marker above — not this prose — is what the drift report reads.

### Ported since the audit

- `c91db0f7` — *Capture native campaign attribution on submissions* (#1247), landed 2026-08-16. **Ported Hebrew-first**, not merged. A closed 16-parameter allowlist lives in `api/app/Service/Forms/SubmissionAttribution.php` with JS twins in `client/lib/forms/submissionAttribution.js` and, because they are standalone and cannot import, inline copies in `client/public/widgets/{opnform-sdk,embed}{,-min,.min}.js`. Deliberate divergences from upstream:
  - Attribution is **first-touch** — recorded once and never overwritten, so editing a response cannot re-attribute it. It is written when nothing is recorded yet *and* the response is not already complete, which also lets the SDK handshake backfill a campaign that arrives after the first partial save.
  - Attribution is **not gated on `enable_ip_tracking`**. It carries no personal data, only campaign parameters the respondent's own link already exposed.
  - `tracking_parameters` is validated as **structure only** (`nullable|array`); `SubmissionAttribution::sanitize()` is the single authority on content. Attribution is telemetry and must never cost a respondent their answers — strict per-key validation would start rejecting real submissions the day a parameter is retired while browsers still serve a cached client bundle.
  - Upstream's `ATTRIBUTION_PARAMETER_LABELS` (hard-coded English inside the JS lib) is **omitted**. Labels resolve through `t('forms.submissions.attribution.*')` and `trans('messages.form_submission.attribution.*')` at the render site, matching how `ip_address` is handled. UTM concepts are translated (`מקור`, `אמצעי`, `קמפיין`); ad-network click ids keep the network name in Latin with a Hebrew qualifier (`מזהה קליק Google`), which is how Israeli marketers say them. Values render through `OpenText`, whose `dir="auto"` keeps Latin campaign names from being reordered inside the RTL table.
  - `mergeAttribution` lets the **iframe URL beat the parent URL**: parameters on an embed's `src` were placed deliberately, the parent URL is wherever the visitor happened to land.
  - Attribution columns are offered **only when relevant** — a parameter the form has actually received, or one the user already has a saved preference for. Defining all sixteen on every form would bury the answers behind empty columns.

  Covered by `client/test/unit/submission-attribution.test.ts` and `api/tests/Feature/Forms/SubmissionAttributionTest.php`, which assert the PHP, JS and widget allowlists cannot drift apart.

## Bump upstream

To roll the pin forward to a newer `upstream/main` SHA (or to a tagged release once we choose to align with one again):

```bash
git fetch upstream
NEW_SHA="$(git rev-parse upstream/main)"   # or `git rev-parse vX.Y.Z` for a tag
git merge "$NEW_SHA" --allow-unrelated-histories --squash
# Resolve conflicts; they should only ever be inside files in PATCHES.md.
# If conflicts appear in files outside PATCHES.md, the patch policy was
# violated somewhere — fix the root cause before committing.
git commit -m "chore(upstream): bump OpnForm to main <short sha>"
```

After the squash commit:

1. Update this file's **Pin** section with the new SHA + date and demote the previous pin to the historical line.
2. Regenerate the path inventory and update the migration/ownership manifest for the new target.
3. Regenerate lockfiles: `composer install` (in `api/`) + `npm install --package-lock-only` (in `client/`).
4. Run the full guard + test matrix: `scripts/check-patches.sh`, `scripts/check-no-enterprise.sh`, `scripts/check-upstream-pin.sh`, Pest, Vitest.

## Pin verification

Run the guard script before release to confirm `UPSTREAM.md` stays aligned with the real upstream tag object:

```bash
bash scripts/check-upstream-pin.sh
```

## Why flat layout

OpnForm's Dockerfiles, CI scripts, config files, and JWT key paths are all written relative to the upstream repo root. Nesting under `opnform/` would force patching dozens of paths in upstream files — a direct violation of our narrow-seam patch policy. Flat layout keeps the diff to zero for 99%+ of upstream files.

## What Formy adds (not part of upstream)

Everything listed below is ours and is NOT mirrored upstream. Upstream pulls must not clobber these:

- `README.md` (ours; upstream's preserved as `README.opnform.md`)
- `UPSTREAM.md`, `PATCHES.md`
- `docker-compose.formy.yml`
- `scripts/formy-dev-up.sh`, `scripts/check-patches.sh`, `scripts/check-no-enterprise.sh`
- `.github/workflows/formy-ci.yml`
- `api/.env.formy.example`, `client/.env.formy.example`
- `api/database/seeders/FormyLocalSeeder.php`
- `plan-opnFormHebrewDashboardEditorMvp.prompt.md`
- Future: Formy-owned services under documented seams in `PATCHES.md`.

## Upstream files Formy edits in place

Strictly limited to the allowlist in [PATCHES.md](./PATCHES.md). Every such edit is logged there with a short rationale.

The current allowlist covers seams from Phases 0–8 of `plan-opnFormHebrewDashboardEditorMvp.prompt.md` (i18n + RTL, actor abstraction, dashboard MVP, editor MVP, route cache, autosave race, signed download, email-appearance Hebrew/RTL, etc.). The dual source of truth is `PATCHES.md` for human-readable rationale and the `ALLOWLIST` array in `scripts/check-patches.sh` for CI enforcement.
