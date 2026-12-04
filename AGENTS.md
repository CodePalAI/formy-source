# AGENTS.md

Instructions for AI coding agents working in this repository.

## Scope

- This file applies to the full repository.
- If a deeper `AGENTS.md` exists in a subdirectory, follow the deeper file for files in that subtree.

## Repository Overview

- Monorepo with:
- `api/`: Laravel 11+ / PHP 8.3 backend.
- `client/`: Nuxt 3 / Vue frontend (JavaScript, not TypeScript by default).
- `docs/`: Mintlify documentation.

## Working Style

- Make focused changes that directly solve the request.
- Prefer editing existing patterns over introducing new architecture.
- Keep diffs small and avoid unrelated refactors.
- Preserve existing conventions and file organization.

## Setup And Commands

- Frontend (`client/`):
- Install: `npm install`
- Dev server: `npm run dev`
- Lint: `npm run lint`
- Tests: `npm run test` (single run; use `npm run test:ui` for interactive mode)
- Backend (`api/`):
- Install: `composer install`
- Runtime: PHP 8.3 (see `.php-version`; the local Docker API container is authoritative).
- Tests from repository root: `./scripts/test-api.sh`
- Focused tests: `./scripts/test-api.sh tests/Feature/ExampleTest.php`

## Validation Before Handoff

- Run targeted checks for changed areas first.
- If frontend code changed, run `npm run lint` (in `client/`) and relevant tests.
- If backend code changed, run relevant `./scripts/test-api.sh --filter=...` and broaden only if needed.
- Report what was run and what could not be run.
- `Frontend (Node)` is a status-only roll-up. Standalone manual CI compilation runs separately alongside checks and test shards; production deployments use their real client image build, including manual deployments. On Ubicloud, `Frontend checks` runs as three jobs: `Frontend checks (static)` and the browser tests in two halves, `(browser 1/2)` and `(browser 2/2)`. Inspect the actual pending prerequisite with `env -u GH_TOKEN gh api repos/CodePalAI/formy/actions/jobs/<job-id>` rather than trusting the roll-up's summary line.
- `Backend (PHP)` is likewise a status-only roll-up of the three `Backend tests (shard i/3)` jobs (four on Ubicloud), which split the API suite with `scripts/backend-test-shard.sh` (Pest 3 has no `--shard`); `scripts/preflight.sh` still runs the whole suite at once.
- `Migrations (Postgres)` is likewise a status-only roll-up of the ten `Postgres tests (<group>)` jobs, which split the schema checks and isolated PostgreSQL suites by run time; `scripts/preflight.sh` runs them all in its one migrations job.
- The repository variable `FORMY_CI_RUNNER=ubicloud`, or a manual run's `runner` input, moves `formy-ci.yml`'s CPU-bound jobs to Ubicloud's x64 runners; nothing else reads it, and deploy jobs stay on GitHub's runners. `infra/README.md` ("GitHub Actions minutes") has the sizes and measurements.

## Pushing to main

Formy ships by pushing straight to `main`. There are no pull requests, and every push to `main` deploys. To keep the GitHub Actions bill down, `deploy-prod.yml` skips its cloud run of `formy-ci.yml` for a push that `scripts/preflight.sh` already verified on this machine. The `formy-ship` skill (`.github/skills/formy-ship/SKILL.md`) is the runbook, including what each outcome means.

First run `scripts/preflight.sh --policy`. If it says releases from this machine are orchestrated (Tomer's Mac is one), these rules replace the rest of this section:

- You never push to `main` or run `scripts/preflight.sh --push`. Commit on your branch, then message the release orchestrator that `--policy` names with the range on main (`origin/main..<your SHA>`), a summary of the change, every migration or config change it makes, and the light checks you ran. The orchestrator reviews it, and the release driver composes, verifies and pushes it.
- Run heavy jobs (a preflight, a full Pest, Vitest or Playwright run, a Docker image build, a terraform plan with providers) only through `~/.cache/formy-heavy/heavy-run.sh "<team: what>" -- <command>`, one at a time on the whole machine. Light checks (one test file, lint) need no slot.
- Preflight enforces both. `--push` and the pre-push hook let an update to `main` through only with the release orchestrator's live GO for its exact tree. A run of any job beyond guardrails starts only in heavy-run.sh's slot, once the machine-wide lock and the host allow it.
- The release orchestrator, not you, decides how each release is verified (Tomer's standing decision, 11 Nov 2026). A local preflight is the default whenever the Mac can start one right away. When a local preflight would hold the release up, the orchestrator sends it to cloud CI without asking Tomer, and the release driver pushes it under the GO with `FORMY_CLOUD_CI=release git push origin <SHA>:main`. A local preflight would hold a release up when:
  - heavy-run.sh's slot is taken, or other heavy jobs are queued for it;
  - the Mac conductor holds heavy work. Preflight's host gates show part of that: the Mac-wide heavy lock (the policy's `mac_lock`) is not the Formy bridge's, or the host is not ready (less free disk than `min_free_gb`, a `critical_file` that exists, or, where the policy names one, a `health_file` that does not say `state=ok`). The conductor's own verdict counts as well: `bash ~/.copilot/mac-guard/conductor.sh health` ends in `VERDICT HOLD`, its critical flag `/tmp/mac-critical` is set, or heavy.sh runs the exception regime it keeps while that flag is on (one job at a time, and only while no other runs);
  - Tomer is using the Mac or has asked to keep it free, so the release would wait for a night window;
  - preflight records that the Mac cannot run the suite (`scripts/preflight.sh --env-blocked`); or
  - a preflight of the release's tree failed only on a known local-only flake: a failure cloud CI does not show, which the orchestrator has seen on other trees and names in its release record.
  - The decision rests on cloud CI running on Ubicloud (`FORMY_CI_RUNNER=ubicloud`): about $0.44 a deploy, and finished before the client image is built. While that variable is unset, cloud CI runs on GitHub's runners (about $1.30 a deploy, and longer than the build), and choosing it takes Tomer's word again.
- Never write `~/.config/formy/release-policy` or the GO beside it (`release-go`), and never set `FORMY_RELEASE_POLICY_FILE`. The release driver writes the GO on the orchestrator's word; the Copilot hooks deny the rest.
- Emergency override: deleting `~/.config/formy/release-policy` switches all of this off at once, with no deploy. Only Tomer, or the release driver on Tomer's word, may do it.

Anywhere else, to ship:

- Commit, then run `scripts/preflight.sh --push` from your worktree. It is the one way code reaches `main`.
  - It rebases onto `origin/main` when `main` has moved, both before it starts and again if `main` moves while it runs. A conflict stops it with nothing pushed and the rebase aborted: run `git rebase origin/main`, resolve the conflicts, then run it again. It will not rebase over uncommitted changes.
  - It runs everything `formy-ci.yml` runs against a clean checkout of your commit: guardrails, the full Pest suite, migrations and the isolated Postgres suites, the MCP harness and ingress checks, the frontend checks, and the unit suite in both timezones.
  - Its guardrails also run the gitleaks scan that `deploy-prod.yml` gives the public source archive (`scripts/scan-public-source.sh`), which no `formy-ci.yml` job runs. A finding there stops every deploy from main until a fix lands. Make a test value that only looks like a secret plainly fake (repetitive, low entropy) rather than allowlisting it.
  - It then adds a `Formy-Preflight: <tree>` trailer to the tip and pushes `HEAD:main`.
  - A full run takes about 20 minutes. Run it synchronously with a long wait (e.g. `initial_wait: 600`, then keep reading until it exits), and do not hand off before it finishes. Runs from different worktrees queue on one lock.
  - A docs-only change (`docs/**`, `*.prompt.md`) runs only the guardrails and gets no trailer. It needs none: the cloud treats it as verified when every commit between it and an attested one is docs-only too.
- Batch related work into one push: each full run verifies one exact tree.
- If it fails, fix the cause, commit, and run it again.
  - While iterating, `scripts/preflight.sh --only <job>,<job>` re-runs single jobs (`--list` names them). A partial run never attests.
  - Per-step logs are under `~/.cache/formy-preflight/runs/`. The migrations job's Postgres data is deleted when the job ends (its `server.log` stays); `FORMY_PREFLIGHT_KEEP_PG=1` keeps it for a day.
- If this machine cannot run the suite, preflight says why, records it, and pushes for cloud CI by itself. GitHub Actions then runs the full suite before deploying, at the old cost. Tell the user in your handoff what blocks local preflight and what fixes it.
  - It recognises a missing tool (the Node major in `client/.nvmrc`, PHP 8.3, composer, PostgreSQL, terraform, python3, gitleaks at the version `deploy-prod.yml` pins when no Docker daemon can run its image, or a Docker daemon it cannot start with `colima start`) and a Chromium that cannot launch (a reboot clears the known macOS cause).
  - The record sits in the repository's git directory, so every worktree sees it: the next `--push` from any session goes straight to cloud CI rather than rediscovering the failure. It lapses after three hours or at a reboot, and a run that gets its whole toolchain and Chromium working clears it. `scripts/preflight.sh --env-blocked` prints it.
  - `FORMY_CLOUD_CI=1 git push origin HEAD:main` is accepted only while that record stands. `FORMY_CLOUD_CI=user git push origin HEAD:main` is for when the user explicitly asks for cloud CI; never use it on your own initiative. The hook refuses `FORMY_CLOUD_CI=release` here: it belongs to the release driver of an orchestrated machine.
- Never push to `main` with `--no-verify` or with `core.hooksPath` pointed elsewhere, never force-push or delete `main`, never write or copy a `Formy-Preflight` trailer by hand, and never create or edit the preflight stamps or the environment record.
  - The pre-push hook refuses a push to `main` that preflight has not attested.
  - The Copilot hooks in `.github/hooks/` deny those commands before they run, and at session start they point `core.hooksPath` back at `scripts/hooks/` if a clone lacks it. Copilot loads repository hooks only in a folder it trusts. Every Copilot app session trusts its worktree; a bare `copilot -p` in an untrusted folder does not load them, but the pre-push hook still applies there.
  - A forged trailer ships untested code with no cloud CI to catch it.
- Anything that reaches `main` another way (a web merge, a bot, a code commit without the trailer) gets full cloud CI automatically. `formy-ci.yml` also runs on `main` every Saturday, so a green local run that the cloud would fail still surfaces within a week.
- Pull requests get no CI: `formy-ci.yml` has no `pull_request` trigger. To run the cloud suite on a branch deliberately, use `env -u GH_TOKEN gh workflow run formy-ci.yml --repo CodePalAI/formy --ref <branch>`.
- The pre-push hook is installed per clone with `bash scripts/install-hooks.sh`. Its patches guard (`FORMY_SKIP_PATCH_HOOK=1` skips it) is described in `README.md`.

## GitHub CLI (`gh`) and pull requests

Read this before running any `gh` command in this repo. Two independent traps, and both present as something other than what they are.

- `GH_TOKEN` is set in the agent environment and **shadows the keyring credential by precedence**, authenticating as an account with no `CodePalAI` membership. `gh api repos/CodePalAI/formy` then returns `404 Not Found` carrying **no `X-GitHub-SSO` header**, which reads like a missing org grant — so the obvious next move is re-authenticating, and that changes nothing. Prefix every call with `env -u GH_TOKEN`. Note that `git push` is unaffected, because it goes over SSH with a different credential: the branch pushes cleanly and only the API calls fail, which makes the cause harder to see.
- Bare `gh` resolves the default repo to the **public upstream `OpnForm/OpnForm`**, not this fork. `gh pr create` then fails with `No commits between OpnForm:main and CodePalAI:<branch>`, which sounds like a rebase or branch problem and is neither. Pass `--repo CodePalAI/formy --base main` explicitly.
- Together: `env -u GH_TOKEN gh pr create --repo CodePalAI/formy --base main --head <branch> --title '...' --body-file <file>`

## Codex Worktrees

- Codex worktrees use the managed environment in `.codex/environments`.
- The setup action provisions an isolated PostgreSQL Docker volume and seeded local Laravel/Nuxt stack for the current checkout.
- A checkout's stack (Compose project, database, ports) follows from a hash of its path, and two paths can hash alike. The scripts refuse to start, reset or destroy a stack another checkout created, and print a free number: rerun with `CODEX_WORKTREE_HASH=<n>`, which the checkout remembers until `codex-worktree-destroy.sh`.
- Use the `Start app`, `Reset DB`, `Stop app`, and `Run E2E` actions, or their `scripts/codex-worktree-*.sh` equivalents.
- Payments in forms stay off in a worktree stack unless it starts with `CODEX_CARDCOM_FAKE=1`. The flag also starts a pretend Cardcom; see "Testing without Cardcom" in `docs/cardcom-payments-runbook.md`.
- The scripts print the worktree-specific UI URL. Verify this URL before trusting browser results; do not use the shared `docker-compose.dev.yml` stack for worktree checks.
- Opening the worktree root URL signs in the seeded global and workspace admin automatically — **except under automation**: `client/plugins/00.codex-auto-login.client.js` bails when `navigator.webdriver` is set, so Playwright/Puppeteer must log in at `/login`. Credentials are `e2e@example.test` / `Abcd@1234` for manual and automated tests.
- The seed includes three sample forms and five completed submissions across two public forms.

### Running the stack from a git worktree

`scripts/codex-worktree-up.sh` assumes tooling the host may not have. What works:

- **Node**: the scripts reject Node 25+ (a local Node 26 is common). Point them at a supported runtime with `CODEX_NODE_BIN=/path/to/node-22/bin/node`.
- **PHP**: the composer lock caps PHP at 8.4, so a local PHP 8.5 cannot `composer install`. Put 8.3 first on `PATH` (`PATH=/opt/homebrew/opt/php@8.3/bin:$PATH`) and copy `api/vendor` from the main checkout — copy it, do **not** symlink; a symlinked `vendor` breaks Laravel's container bootstrap and Pest's `uses(...)->in('Feature')` mapping.
- Putting it together: `PATH=/opt/homebrew/opt/php@8.3/bin:$PATH CODEX_NODE_BIN=~/…/node ./scripts/codex-worktree-up.sh`.
- Playwright against that stack: `./scripts/codex-worktree-test-e2e.sh`, or manually with `PLAYWRIGHT_NO_WEB_SERVER=1 PLAYWRIGHT_DEV_SERVER=1 PLAYWRIGHT_BASE_URL=<UI url> PLAYWRIGHT_API_BASE_URL=<API url> npx playwright test`.
- Pest in a worktree: `cp .env.example api/.env`, `php artisan key:generate`, then `php -d memory_limit=-1 vendor/bin/pest` with the 8.3 binary (the default 128 MB limit dies at the end of the suite).
- **Running the Docker stack poisons host Pest runs.** The API container runs `artisan optimize` on boot and writes `api/bootstrap/cache/{config,routes-v7,...}.php` into the *bind-mounted* checkout, baking in the container's `base_path` (`/usr/share/nginx/html`). A subsequent host `vendor/bin/pest` then fails every test at bootstrap with `Unable to create a directory at /usr/share/nginx/html/storage/app`. It looks like thousands of broken tests and is neither. Fix with `rm -f api/bootstrap/cache/*.php` before running Pest on the host.
- `client/test/e2e/opnform-flows.spec.ts` is **stale** — all 16 cases fail before touching the feature under test. Its helpers were written against the upstream English UI (`getByTestId("login-page")`, `"Choose a form style"`, `"form-base-simple-contact"`), none of which survived the Hebrew editor rework. Failures there are not your regression; reviving it means rewriting the helpers. `client/test/e2e/form-editor-preview.spec.ts` is the maintained suite. Nothing under `test/e2e` runs in CI.

## Formy for Fireberry (`integrations/fireberry/`)

- A separate React + Vite + TypeScript package (Hebrew/RTL only) that Fireberry hosts inside its CRM; the API side is `api/routes/fireberry.php`. Read [`docs/fireberry-integration-runbook.md`](./docs/fireberry-integration-runbook.md) and [`docs/fireberry/platform-facts.md`](./docs/fireberry/platform-facts.md) before changing either.
- `npm run check` in the package (CI runs it as `npm run fireberry:check` from `client/`). `npm run dev` starts the components and a local Fireberry stand-in on port 5180 against your worktree stack; `npm run capture` drives the whole round trip there.
- The write-back rules are shared with the API through `integrations/fireberry/test-vectors/diff.json`; change both sides together.
- Test inside the real Fireberry only on records named "(דוגמה)", only with the private dev app (`ids/dev.json`), and never send to a sample record's email or phone. Always run `npx fireberry debug <id> --stop` when you finish. Never publish to the Fireberry marketplace without explicit approval.

## Project Conventions

- Frontend:
- Use Nuxt UI v3 + Tailwind patterns already used in the codebase.
- Prefer Composition API and existing composables.
- Use Promise chaining style (`.then().catch().finally()`) where this project already enforces it.
- Backend:
- Follow Laravel conventions, Form Requests, Eloquent relationships, and Pest tests.
- Keep controllers thin and place business logic in services when appropriate.

## Cursor Rules (Source Of Truth)

- For detailed conventions, read and follow:
- [`.cursor/rules/opnform-overview.mdc`](./.cursor/rules/opnform-overview.mdc)
- [`.cursor/rules/front-end.mdc`](./.cursor/rules/front-end.mdc)
- [`.cursor/rules/api-query.mdc`](./.cursor/rules/api-query.mdc)
- [`.cursor/rules/front-end-testing.mdc`](./.cursor/rules/front-end-testing.mdc)
- [`.cursor/rules/back-end.mdc`](./.cursor/rules/back-end.mdc)
- [`.cursor/rules/back-end-testing.mdc`](./.cursor/rules/back-end-testing.mdc)
- [`.cursor/rules/forms.mdc`](./.cursor/rules/forms.mdc)
- [`.cursor/rules/formula-engine.mdc`](./.cursor/rules/formula-engine.mdc)
- [`.cursor/rules/docs.mdc`](./.cursor/rules/docs.mdc)

## Documentation Changes

- When behavior, configuration, or workflows change, update docs in `README.md`, `docs/`, or both.

## Content Authorship And Approval

Tomer Gal gave a standing approval on 2026-10-16 ([decision](./docs/seo/decision-log/2026-10-16-tomer-authorship-standing-approval.md)). Superseded in part on 2026-11-27 ([decision](./docs/seo/decision-log/2026-11-27-authorship-narrow.md)): it stays an internal record, and a page says he approved it only where his own approval is recorded.

- Tomer Gal's byline goes only on pages in the byline lists (the families that render it today, `TEMPLATE_GUIDE_BYLINES` and `OWNED_OFFICIAL_FORM_GUIDES`, `LAYOUT_NOTE_BYLINE_PAGES`). A page joins them only with his own OK; otherwise it ships with the impersonal note. Use only the facts in `client/data/authors.js` and never list AI as an author.
- His approval of a page is recorded only in `client/data/seo/tomer-approvals.js`, by his own OK, with the digest of the text he approved. Never add, extend or refresh an entry yourself, and remove a page's entry in the same commit that changes its approved authored text. The internal records (`STANDING_APPROVAL.approval` from `client/data/editorial/standing-approval.js`, `approvedBy`) stay bookkeeping in each mechanism's own format, and no page shows them as his approval. For blog posts, still run `npm run content:review:approve` in `client/` once your change is final: it records that the agent checked the post's current revision under the editorial policy, not Tomer's approval.
- On a page without his name, never wait for a manual review, and never add a blocking review gate. A page with his name ships new or changed authored text only with his own OK; a change to a link target, a CTA or a generated list does not need it.
- You are the fact-checker: verify every claim against the code, the live service or an official source. Never claim a manual fact-check, or a legal or tax review, that did not happen.
- Read an outside source only as its host allows. [`docs/seo/official-forms/hosts.md`](./docs/seo/official-forms/hosts.md) records, host by host, whether an agent may read it and how; [its README](./docs/seo/official-forms/README.md#who-may-be-read) sums it up. Two rules hold for every source:
  - A host that refuses an automated read (a block page, a 403, a challenge) is never read another way: no other endpoint, no borrowed client id, no Origin or Referer headers, no proxy, and no other fetch tool such as `web_fetch`. Such a source goes to a person.
  - Search engines are never queried by script, and neither is a site's own search.
- Say how AI-assisted content was made with `<ContentProvenanceNote>` (never on legal pages): R ("he is responsible for this page, and AI tools helped with the draft and research") when the page renders his byline (pass `byline`), I ("written with AI assistance") everywhere else, and the A line ("approved the publication of this page on <date>") only from `tomer-approvals.js`. Mark AI-made images and videos in the file, the JSON-LD and on the page. Show the product only in real captures ([decision](./docs/seo/decision-log/2026-10-16-ai-disclosure-and-iptc.md)).
- Before you create or substantively change an indexable page, write its brief and complete the Definition of Done in [`docs/seo/page-brief-and-definition-of-done.md`](./docs/seo/page-brief-and-definition-of-done.md).
- Every indexable page has to pass [the helpful content scorecard](./docs/seo/page-brief-and-definition-of-done.md#the-helpful-content-scorecard): Google's "helpful, reliable, people-first content" questions as Formy checks ([decision](./docs/seo/decision-log/2026-11-04-helpful-content-standard.md)). Start the brief from "Why": who the reader is, what job they came to finish, and why Formy should write it. Rate the page in brief §17, and give a page that only exists to catch searches, or that falls outside [Formy's focus](./docs/seo/page-brief-and-definition-of-done.md#formys-focus), the verdict noindex or retire rather than more words. Search Console sets the order of work, never the verdict. Page verdicts and the weekly review live in [`docs/seo/audits/2026-11-helpful-content/`](./docs/seo/audits/2026-11-helpful-content/README.md).

## Safety

- Do not commit secrets or tokens.
- Do not change licensing files or enterprise-only code boundaries unless explicitly requested.

## Cursor Cloud specific instructions

### Project overview

OpnForm is a no-code form builder with two main services: a **Laravel 11 API** (`api/`) and a **Nuxt 3 client** (`client/`). Development uses Docker Compose (`docker-compose.dev.yml`) which runs PostgreSQL, the API (PHP-FPM), the client (Nuxt dev server), and an Nginx ingress.

### Starting the dev environment

```bash
# Docker must be running first (see Docker gotcha below)
cd /workspace && docker compose -f docker-compose.dev.yml up -d
```

Wait ~60s for the client container to finish `npm install` + Nuxt build on first start. The app is then available at `http://localhost:3300` (client) and `http://localhost:8082` (API via Nginx). Those are the `docker-compose.dev.yml` defaults — `FORMY_UI_PORT` and `FORMY_API_PORT` override them. Confirm with `docker ps --format '{{.Names}}\t{{.Ports}}'` before trusting a URL; the client does not listen on 3000 and the API does not listen on 80.

On first run, navigate to `http://localhost:3300/setup` to create the admin account.

### Docker gotcha (nested containers)

This cloud environment runs inside a container, so Docker requires `fuse-overlayfs` storage driver and `iptables-legacy`. The daemon config at `/etc/docker/daemon.json` is already set. To start dockerd:

```bash
sudo dockerd &>/tmp/dockerd.log &
sleep 3
sudo chmod 666 /var/run/docker.sock
```

### Stale Docker API image

The published `jhumanj/opnform-api:dev` image may lag behind the repo's `composer.json`. If the API container fails with missing class errors (e.g. `TwoFactorServiceProvider not found`), run:

```bash
docker exec opnform-api sh -c "curl -sS https://getcomposer.org/installer | php -- --install-dir=/usr/local/bin --filename=composer"
docker exec opnform-api composer install --no-interaction --optimize-autoloader
docker restart opnform-api
```
