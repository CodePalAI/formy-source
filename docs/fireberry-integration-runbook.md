# Formy for Fireberry runbook

Operational guide for the Fireberry CRM app (Milestone 1: a private app,
not on the Fireberry marketplace). What it is, how to run it locally, how to
register and release it, how to turn it on, and what to do when something
breaks. Verified platform behaviour is in
[`docs/fireberry/platform-facts.md`](fireberry/platform-facts.md); the
app's code is in [`integrations/fireberry/`](../integrations/fireberry).

The app does three things for a business that runs on Fireberry:

1. **Sends the right form from a card.** On an Account or Opportunity card,
   the Formy side panel shows what the card is missing, recommends a form by
   plain rules (a deal gets the agreement, a new customer gets onboarding,
   a customer with gaps gets "details and consent"), and shows it on a
   depicted phone with the customer's own details already in it. One click
   sends it: WhatsApp from the user's own phone (`wa.me`), email, a copied
   personal link, a QR code, or SMS where Formy can deliver it.
2. **Brings the answers back.** When the customer signs, the answers land in
   the card's own fields. Empty fields are filled; a field that already says
   something else is never overwritten without a person choosing. With the
   record component on the page the signed PDF is attached to the card;
   with background sync connected, a note is added to the card's timeline
   for forms a manager sent (see "The rules that matter").
3. **Gives the owner a control center.** The Formy page in Fireberry's top
   menu: setup, the forms per object and their field mapping, activity
   across cards, background sync, people, and the plan.

Billing is Formy's own (Paddle), never Fireberry's. The integration needs
Basic or above; every Fireberry organization gets one 14-day Basic trial,
no card, that starts at the first real send (see [The trial](#the-trial)).

## The rules that matter

- **Nothing Fireberry's SDK says is proof.** The SDK gives a user id, a name
  and an organization id, unsigned. Formy proves a person itself: a six-digit
  code emailed to the address on their Fireberry profile, or approval in a
  first-party formy.co.il window for anyone who already has a Formy account
  (required for accounts with two-factor verification and for staff).
- **No CRM data before a person connects.** The bootstrap endpoint receives
  only the organization id; the preview of a customer's form is drawn in the
  browser from the card. Card values reach Formy only when someone sends.
- **Never put CRM data in a URL.** A personal fill link carries only an
  opaque token; the values live server-side, encrypted, and are purged after
  the retention window.
- **Never overwrite a card silently.** The diff rules (empty → fill, same →
  leave, different → a person decides) are one specification shared by the
  API (`DiffEngine.php`) and the app (`src/core/diff.ts`) through
  `integrations/fireberry/test-vectors/diff.json`.
- **Write as the person, not as the organization, when someone is looking.**
  The panel and the record component write with the viewer's own Fireberry
  permissions. The organization's API token (background sync) is optional,
  encrypted at rest, never returned to a browser, and a sender can never
  make it decide a conflict they could not decide themselves. The one
  exception is the timeline note: Fireberry's SDK refuses to create one
  (2026-10-29), so after a component writes the answers, Formy adds the
  note over REST with the organization's token, and only for forms a
  manager sent, which that token may write anyway. Without a token there
  is no note, and the panel claims none.
- **A test never touches a card.** A send to yourself (and a QR before the
  trial) shows what *would* land in the card, as a preview.
- **The organization's token writes only what a manager sent.** A sender's
  request waits until someone opens the card, and then that person's own
  Fireberry permissions apply. A deal's customer card is written only if the
  deal still points to it.
- **A popup approval completes only in the window Fireberry opened.** The
  approval answers with a one-time code that the formy.co.il page posts to
  the opening component's origin; the request's state alone never finishes
  a connection. Impersonation sessions cannot approve.
- **A code never hands over an account someone else may hold.** An emailed
  code for an address whose Formy account was never verified claims that
  account for the address's owner first (as an OAuth sign-in does), so
  whoever registered the address loses every way in, 2FA included. While
  the owner has not reviewed what the claim left in place, a first
  connection gets a workspace of its own, never one the claim left others
  in. Verified accounts with two-step verification, and staff, link only
  through the popup.
- **Respect the organization's API quota.** Fireberry allows 100 calls a
  minute and as few as 500 a day on its Free plan. The side panel loads on
  every Fireberry page at 0×0 and does nothing until opened; one card read
  per open; field metadata cached for a day.
- **Never toast or write on load.** Toasts answer a person's action only;
  write-back happens only while the panel or the record component is on
  screen.
- **Formy is the source of truth.** Uninstalling wipes the app's data in
  Fireberry; everything that matters (connections, sends, answers, returns)
  is in Formy.

## Architecture

```mermaid
flowchart LR
  subgraph Fireberry["app.fireberry.com"]
    Side["Side panel\n1-<id>.apps.fireberry.com"]
    Record["Record component\n(Account, Opportunity)"]
    Page["Formy page\n(top menu)"]
  end
  Side -- "SDK postMessage\n(card read, update)" --> Fireberry
  Record -- "SDK + record.storage\n(signed PDF)" --> Fireberry
  Side -- "HTTPS /api/fireberry/v1\nX-Formy-Fireberry-Session" --> API["Formy API"]
  Record --> API
  Page --> API
  API -- "fill link (SMS / email)" --> Customer["Customer's phone\nformy.co.il/r/<token>"]
  Customer -- "signed answers" --> API
  API -- "optional background sync\nand timeline notes\n(organization token)" --> FB["Fireberry REST\napi.fireberry.com"]
```

- **Sessions.** A 30-minute access token in `X-Formy-Fireberry-Session`;
  a 30-day refresh token, rotated on every use with reuse detection, in a
  partitioned `__Host-formy_fb_rt` cookie that the three components share
  (they have different origins and no shared storage). A refresh that claims
  another Fireberry user or organization starts signed out and leaves the
  cookie alone. Each component keeps its access token in sessionStorage
  under "<organization>:<user>" and uses it only while the SDK reports that
  same person: when someone else signs in to Fireberry in the tab, or the
  same person opens another organization, every other stored token is
  dropped, never sent. Field metadata is cached per organization and person
  too.
- **CORS.** `FireberryCors` answers only the exact component origins
  (`FIREBERRY_COMPONENT_IDS` or `FIREBERRY_COMPONENT_ORIGINS`; never a
  wildcard, since every app on Fireberry shares `*.apps.fireberry.com`).
  Credentials are allowed only on the session and connect routes.
- **Senders take no seat.** People who only send from cards are
  `fireberry_identities` with the `sender` role, not workspace members. Every
  send records who sent it, shown as "נשלח על ידי …" on the request, in the
  activity trail and in the greeting the customer sees.
- **Partner connections.** `partner_connections` models "came via
  Fireberry" (also CashCow and Morning) with its funnel timestamps: first
  open → account → first send → first completion → first write-back (the
  value moment) → token connected → paid. `/admin/partner-connections` and
  the analytics funnel read it.

## Configuration

| Variable | Default | What it does |
| --- | --- | --- |
| `FIREBERRY_INTEGRATION_ENABLED` | `false` | The deployment switch. Off: components show "Formy לא זמין כרגע", every endpoint refuses, write-back waits. Already-sent fill links keep working. The faster stop is the runtime pause (see "Kill switch"). |
| `FIREBERRY_ORG_ALLOWLIST` | empty (all) | Comma-separated Fireberry organization ids allowed during a staged rollout. |
| `FIREBERRY_COMPONENT_IDS` | empty | The app's component ids; expanded to `https://1-<id>.apps.fireberry.com` origins for CORS. Add the private app's ids now and the marketplace app's later. |
| `FIREBERRY_COMPONENT_ORIGINS` | empty | Extra exact origins, if ever needed. |
| `FIREBERRY_DEV_ORIGINS` | `http://localhost:5181..5183` | The component dev servers. Ignored in production. |
| `FIREBERRY_SESSION_SECRET` | derived from `APP_KEY` | Signs the 30-minute access tokens. Rotating it only expires those; components refresh silently from the cookie. |
| `FIREBERRY_TRIAL_DAYS` / `FIREBERRY_TRIAL_SMS_ALLOWANCE` / `FIREBERRY_TEST_COMPLETIONS_CAP` | 14 / 20 / 5 | The trial. |
| `FIREBERRY_FILL_LINK_TTL_DAYS` | 30 | How long a personal link opens. |
| `FIREBERRY_WRITEBACK_PER_MINUTE` | 40 | Background write-back calls per organization per minute (Fireberry allows 100). |

In production the first three are repository Variables of the same names,
passed to every Laravel task by Terraform (`deploy-prod.yml` →
`infra/terraform/service_common.tf`); the rest keep their defaults. None of
them is an input of the native entitlement fingerprint, so changing one is a
plain deploy, never a re-seal.

The runtime pause is not an environment variable: `php artisan
fireberry:pause --on|--off|--status` switches a database setting that every
gate reads beside `FIREBERRY_INTEGRATION_ENABLED` (see "Kill switch").

The plan feature is `fireberry_integration` (Basic, Pro and Unlimited). The
admin feature flag of the same name grants it to one account and is marked
dangerous: it bypasses the plan gate and the trial. It never reaches past the
switch, the pause or the allowlist (its catalog entry has no
`deployment_flag`).

Scheduled: `fireberry:trial-recaps` (hourly, held to the lifecycle send
window) sends the day-10, day-13 and trial-ended emails once each;
`fireberry:prune` (daily 04:35) purges spent fill-link values and sign-in
material.

## The trial

- Every Fireberry organization gets one 14-day Basic trial, no card. It
  starts at the **first real send**: a send to anyone other than the user
  themself. Previews, QR codes before the trial and sends to yourself do not
  start it; before the trial they are free tests, capped at five per
  organization, outside the signed-document quota. The cap counts the tests
  still open as well as the completed ones (an expired one gives its place
  back), checked again under a lock on the connection where the link is
  made. After the trial starts, a send to yourself is still a preview that
  never writes to a card, but its document counts like any other. Whether a
  send is a test is decided by the server, never by the component: "send to
  myself" always goes to the signed-in person's own address, whatever the
  component sent, and an email to one's own address is a test only on the
  email channel (a WhatsApp, an SMS or a copied link reaches whoever it is
  sent to).
- One trial per organization (it survives reinstalling) and one per Formy
  account; a Formy user who already used the signature-form trial still gets
  this one once.
- The trial includes 20 SMS where Formy can deliver SMS for the workspace,
  and spends them only while the trial supplies the plan. WhatsApp from the
  user's own phone and email stay unlimited.
- SMS needs a provider that delivers without a per-recipient consent: a
  send from a CRM card records none yet (an open product question for
  Milestone 2), so through the managed Micropay provider production uses,
  every message would be refused. Where SMS cannot be delivered
  (`FireberrySms::available()`, reported as `sms_available`), the
  components neither offer SMS nor mention the trial's SMS, bootstrap
  reports `trial.sms: 0`, and the server refuses an SMS send
  (`sms_unavailable`) before it creates a link or starts the trial.
- Days 10 and 13: a recap in the panel and by email (what was sent, filled
  and written back, and the price).
- Day 15: a **soft lock**. New sends pause; history, statuses and returns
  keep working, already-sent forms still complete and write back, templates
  and mapping are kept, and upgrading is one click (a new tab on
  formy.co.il, already signed in through a one-time handoff).
- The price shown anywhere comes from `config/plans.php` through the API;
  the app has no prices of its own.

## Local development

1. Start the worktree stack (Fireberry is enabled there):
   `PATH=/opt/homebrew/opt/php@8.3/bin:$PATH CODEX_NODE_BIN=<node 22-24> ./scripts/codex-worktree-up.sh`.
   Note the API URL it prints.
2. In `integrations/fireberry`, create `.env.development.local`:
   `VITE_FORMY_API_BASE=<API URL>`, `VITE_FORMY_APP_URL=<UI URL>` and
   `VITE_FIREBERRY_SAMPLE_ONLY=1`, then `npm ci` and `npm run dev`. That
   starts the three components (5181–5183) and a local stand-in for Fireberry on <http://localhost:5180>: pick a
   sample card, a component and a permission level from its toolbar. The
   stand-in answers the SDK from fixtures (`dev/host/fixtures.ts`), shows
   toasts and badges, and applies updates to its fixture cards; like
   Fireberry, it refuses to create a note.
3. Sign in with the emailed code: with the stack's log mailer, the code is
   in `api/storage/logs/laravel.log` (the subject ends with it). Pass
   `?org=<uuid>&user=<uuid>&email=<address>` to the stand-in for a fresh
   organization.
4. `npm run capture` drives the whole round trip against the stack —
   first open, code, send, the customer's real form on `/r/<token>`, the
   return, the record component and the Formy page — and writes review
   captures to `.impeccable/review/fireberry/` (git-ignored).

5. Without the stack: `npm run dev:gallery` serves the side panel's states
   from fixtures on <http://localhost:5184/?s=03> (01 first open, 03 ready to
   send, 07 a deal, 08 not on a card, 09 no mobile or email, 10 waiting, 13
   the return); `?surface=record&s=03` draws the record component and
   `?surface=page&section=start|forms|sync|plan` the Formy page (add
   `&plan=active` for a paying organization). `npm run capture:states`
   writes them (the panel at 450×844) to
   `.impeccable/review/fireberry/states/`, and `npm run a11y:states` runs axe
   on every state and checks reflow at 225 CSS px (the panel at 200% zoom)
   and WCAG's text spacing, with a report in
   `.impeccable/review/fireberry/a11y/`. No Fireberry, API or Docker.

Checks: `npm run check` (lint, types, unit and axe tests, a production
build with placeholder URLs, size budget, manifest source). CI runs it in
`frontend-checks` as `npm run fireberry:check`, so `scripts/preflight.sh`
runs it too.

## Inside the real Fireberry (debug mode)

The private dev app **formy-fireberry-dev** (`integrations/fireberry/ids/dev.json`)
is installed in the founder's organization. To load a component from your
dev server inside the real CRM:

```sh
cd integrations/fireberry/build/dev
npx fireberry debug <componentId> localhost:5181   # side panel
npx fireberry debug <componentId> localhost:5182   # record components
npx fireberry debug <componentId> localhost:5183   # Formy page
npx fireberry debug <componentId> --stop           # always stop when done
```

Chrome needs the Local Network Access permission for `app.fireberry.com`;
Firefox asks for it too ("app.fireberry.com wants to access other apps and
services on this device") the first time a page loads a component from
localhost. Whoever is signed in approves it.
Test only on records whose name ends with "(דוגמה)". Development builds
(the dev servers and `--target dev`) refuse to write to any other record:
field updates and the signed PDF alike, and they tell Formy not to add its
timeline note there. The guard reads the
name of the record actually written from Fireberry at the moment of
writing: the row read back must be that very record and its name must end
with "(דוגמה)" (a mark elsewhere in the name does not count), and a record
it cannot read is refused. It is on by default in those
builds; only `VITE_FIREBERRY_SAMPLE_ONLY=0` turns it off, which is never
done in a real organization. Production builds never carry it, whatever the
flag says (it would refuse every write to real cards while a smoke test on
sample cards passed): the code ignores the flag in production mode, and
`scripts/build.mjs` refuses to build a target other than dev with it set to
1, so keep it in `.env.development.local`, never in `.env` or
`.env.local`. Production builds write wherever the person's own Fireberry
permissions allow.
Never send to a sample record's email or phone; use the copied link, the
QR, or a send to yourself.

An agent driving Firefox through computer use reaches Fireberry's own page
(the top bar, page editing, menus) but not inside Formy's component frames,
which are cross-origin (2026-10-25). In Chrome the accessibility tree exposes
the frame's controls and the agent can work inside the panel itself
(2026-10-18), so physical runs use Chrome, with no other agent driving it.
Fireberry seems to allow one web session per user: keep Fireberry signed in
in one browser only during a run.

The throwaway `formy-spike` app (`8a1198ff-a5e6-483a-b006-4fe8b2a929d1`)
was deleted from the founder's organization on 2026-10-25, with the five
"[Formy spike] side …" tasks it had created (it made one each time its side
component loaded, and toasted on every page).

After install only the side-menu icon appears. The record component is
added per object by an admin from "עריכת עמוד" (page editing), and the
Formy page from "עוד ← עריכת תפריט".

## Register and release

`app.config.mjs` is the one source for every manifest; component ids live in
`ids/<target>.json`. `npm run build -- --target <dev|private>` builds with
that target's API, and `node scripts/manifest.mjs --target <target>` writes
`build/<target>/manifest.yml` beside the built components.

- **Formy's URLs.** Every target but dev needs them, as https URLs, in the
  environment (or a git-ignored `.env.production.local`):

  ```sh
  export VITE_FORMY_API_BASE=https://formy.co.il/api
  export VITE_FORMY_APP_URL=https://formy.co.il
  ```

  `scripts/build.mjs` (and `register.mjs`, which runs it) stops without
  them rather than ship components that call nowhere. The `.env.*` files
  are git-ignored, so a fresh checkout has none. dev builds read
  `.env.development(.local)` and may point at the local stack.
- **What gets packaged.** `dist/build.json` records which target a build was
  made for, and `manifest.mjs --target <target>` packages only a build made
  for that target. `npm run check` (CI) builds `--target check` with
  placeholder `formy.invalid` URLs, which can never be packaged.
- **First time:** `node scripts/register.mjs --target <dev|private>` creates
  the ids, registers the app with the CLI's credentials
  (`~/Library/Preferences/Fireberry CLI/config.json`), then pushes, deploys
  and installs it.
- **Later releases:** build, write the manifest, then from
  `build/<target>`: `npx fireberry push` and `npx fireberry deploy`.
- **Production private app:** register `--target private`, then add its
  component ids to `FIREBERRY_COMPONENT_IDS` in production before anyone
  opens it.
- **Marketplace:** not in Milestone 1. Never run `fireberry marketplace
  deploy` without the founder's explicit approval.

## Turn it on in production

**The one re-seal comes with the release, not with switching it on.** The
release that first ships Formy for Fireberry changes the native entitlement
fingerprint: the `fireberry_integration` tiers in `config/plans.php` and the
`fireberry_integration` entry in `config/feature-flags.php`. So that one
deploy runs with `reseal: true`. Until 2026-10-31 that drained the api, queue
and scheduler (about ten minutes of API 503s); a re-seal now freezes only
billing and entitlement writes, and forms stay up. Run it on the founder's OK,
inside the re-seal
window (01:00–05:00 Israel time, which the workflow enforces; see
`docs/development/mcp-durable-operations.mdx`, "The re-seal window"). Nothing
below is a fingerprint input: not the switch, the allowlist, the component
ids or the pause (all tested). Turning Fireberry on, narrowing it or stopping
it afterwards is a plain deploy or a one-off command, never a re-seal.

1. The release deploys dark: the repository Variables below are unset, so
   `FIREBERRY_INTEGRATION_ENABLED` is `false`. Ordinary Formy users see
   nothing new: the plan-change dialog leaves out the
   `fireberry_integration` label until launch, and the recap schedule sends
   nothing while Fireberry is off.
2. Register the production private app:
   `node scripts/register.mjs --target private` writes its four component
   ids to `integrations/fireberry/ids/private.json`.
3. Set three repository Variables (GitHub → Settings → Secrets and variables
   → Actions → Variables, or
   `env -u GH_TOKEN gh variable set <NAME> --repo CodePalAI/formy --body '<value>'`):
   - `FIREBERRY_COMPONENT_IDS`: the four component ids, comma-separated;
   - `FIREBERRY_ORG_ALLOWLIST`: `6faa241f-590b-47d8-bff9-9f61076c8ee2`, the
     founder's organization. Milestone 1 runs there only; in every other
     organization the components show "Formy לא זמין כרגע" with "Formy
     עדיין לא פתוח לארגון הזה בפיירברי." and connect answers
     `org_not_allowed`;
   - `FIREBERRY_INTEGRATION_ENABLED`: `true`.

   Terraform passes them to every Laravel task and refuses a list that is
   not comma-separated GUIDs (a wildcard or an origin URL fails the plan,
   not the app).
4. Deploy: the next push to `main`, or run `deploy-prod.yml` by hand with
   `reseal` left off. A deploy takes 25–41 minutes; nothing drains.
5. Run the smoke test below in the founder's organization, on "(דוגמה)"
   records.

**At the public launch (later, with the marketplace app):** first close
every item in "Before opening the allowlist" below. Then add the marketplace
app's component ids, empty the allowlist, and put the
`fireberry_integration` label back in `PLAN_FEATURE_LABELS`
(`client/lib/billing/plan-presentation.js`), so the plan-change dialog names
it. The label is client-only: no re-seal.

## Before opening the allowlist

Milestone 1 runs for the founder's organization only. None of these blocks
that; each must be closed, with tests, before the allowlist lets other
organizations in (from the release review of 2026-10-25):

- [x] **A code claims an unverified account before linking it.** The
  emailed code proves the address, but an existing account that holds it
  unverified may belong to whoever registered someone else's address with a
  password. Before the organization, the owner identity or the starter
  forms are bound to it (and before a member joins through it), the account
  is claimed exactly as an OAuth sign-in claims it
  (`UnverifiedAccountClaim`): the password, every earlier JWT, API tokens,
  MCP connections and other sign-in identities end, the owner gets
  `AccountClaimedEmail`, and the dashboard asks for a review when someone
  else's access remains. Tests:
  `tests/Feature/Fireberry/FireberryUnverifiedAccountClaimTest.php`.
- [x] **A claim never links the organization where the registrant still
  is, and 2FA cannot keep the owner out.** An account that verified its own
  address, added a second account as an admin, then moved to someone else's
  address is unverified again with that admin in place, and the claim keeps
  members. So while `claim_review_pending_at` is set, a first connection
  gets a new workspace of its own rather than the claimed account's (once
  the owner answers the review, their own workspaces are offered again).
  An unverified account with two-step verification is claimed by the code
  too: the popup refuses an unverified approver, so that 2FA could only
  keep the owner out. The claim works on the row it locks, and refuses an
  account that moved to another address meanwhile. Tests:
  `tests/Feature/Fireberry/FireberryUnverifiedAccountClaimTest.php`,
  `tests/Feature/Auth/UnverifiedAccountClaimLockTest.php`.
- [ ] **An empty allowlist lets nobody in, in production.** Today an empty
  `FIREBERRY_ORG_ALLOWLIST` means every organization, so a Variable cleared
  by mistake opens Fireberry to all. Opening it must take an explicit value
  (for example `*`), and provisioning a Formy account from Fireberry must
  run the ordinary registration checks (the same ones `/register` runs).
- [ ] **Blocked accounts are refused** when they join a connection and on
  every request in `AuthenticateFireberrySession`, not only at sign-in.
- [ ] **Returns are purged with what they came from.** Deleting a response,
  a form or a workspace also deletes its `fireberry_returns` rows and the
  fill links' `recipient_email` (and the rest of the recipient), so nothing
  of the answers outlives them.
- [ ] **Fireberry sessions end with the account's.** A password change,
  "sign out everywhere" and an email change revoke the user's Fireberry
  refresh tokens and any unused hand-off.
- [ ] **A real per-identity rate limit.** `formy.fireberry.app` is meant to
  limit each signed-in person, but the throttle runs before
  `AuthenticateFireberrySession` has set the identity (middleware order), so
  it falls back to the IP: one office shares a limit, and one person behind
  many addresses has none. Fix the order and test it. CashCow's limiter has
  the same latent bug.
- [ ] **The beacon checks the allowlist**, like bootstrap does, so an
  organization that is not allowed cannot write partner events.
- [ ] **Lite gets the partner trial**, as `config/plans.php` says (Free and
  Lite workspaces connected from Fireberry run on it), with a test.
- [ ] **A server-side sample-only guard for local stacks**
  (`FIREBERRY_SAMPLE_ONLY`), so background write-back with an organization
  token on a development stack writes only to "(דוגמה)" records, as the
  components already do.
- [ ] **SMS consent for sends from a card** (a product decision): until
  there is one, SMS is not offered where the provider needs a recorded
  consent (see "The trial").
- [ ] **One Morning business, one partner connection.** The Morning mirror
  is keyed by the Morning business id, so workspaces that connect the same
  business collapse into one `partner_connections` row (the last one
  written wins). It affects only what /admin shows.
- [ ] **A conflict decided while background write-back runs.** `decide()`
  and the write-back job both rewrite the return's `targets` JSON, and
  `decide()` does it outside the return's claim, so a decision made while
  a job writes the same return can be overwritten by the job's save. Take
  the claim (or lock the row) in `decide()`, or merge field by field.

## Smoke test

1. In a sample organization, open the side panel on a "(דוגמה)" Account:
   the form preview shows the card's details within five seconds.
2. Connect with the emailed code. The three starter forms appear; the
   mapping check runs once against the organization's fields.
3. Send a copied link. Open it on a phone, complete it, sign.
4. Within seconds the panel shows the return: filled fields under the
   card's own labels, any conflict waiting for a decision; with background
   sync connected and the form sent by a manager, the note in the card's
   timeline; with the record component on the page, the PDF in the card's
   files.
5. `/admin/partner-connections` shows the organization with first send,
   completion and write-back.

## Kill switch

**Pause first** (about 2–3 minutes, no deploy, no drain, no re-seal):
`php artisan fireberry:pause --on --by=<admin email> --note=<why>`. In
production, run it as a one-off task from the api's task definition, in the
api's network (the recipe from `docs/studio-power-runbook.md`, "Status from
the command line"):

```bash
CLUSTER=formy-prod
TASK_DEFINITION=$(aws ecs describe-services --cluster "$CLUSTER" --services formy-api \
  --query 'services[0].taskDefinition' --output text)
NETWORK=$(aws ecs describe-services --cluster "$CLUSTER" --services formy-api \
  --query 'services[0].networkConfiguration' --output json)
COMMAND='["php","artisan","fireberry:pause","--on","--by=<admin email>","--note=<why>"]'
TASK=$(aws ecs run-task --cluster "$CLUSTER" --task-definition "$TASK_DEFINITION" \
  --launch-type FARGATE --network-configuration "$NETWORK" \
  --overrides "{\"containerOverrides\":[{\"name\":\"api\",\"command\":$COMMAND}]}" \
  --started-by fireberry-pause --query 'tasks[0].taskArn' --output text)
aws ecs wait tasks-stopped --cluster "$CLUSTER" --tasks "$TASK"
aws logs get-log-events --log-group-name /ecs/formy/api --log-stream-name "api/api/${TASK##*/}" \
  --query 'events[].message' --output text
```

**What the one-off task does first.** The api image's entrypoint
(`docker/php-fpm-entrypoint`) treats any command but a queue worker or the
scheduler as the api role, so before `fireberry:pause` (even `--status`)
it runs `migrate --force --isolated`, `email:bootstrap --activate` (only
when `FORMY_EMAIL_BOOTSTRAP_ENABLED` is true), `optimize:clear` and
`optimize`. `optimize:clear` empties the application cache, which in
production is the shared Redis store (its cache database, not the queue's):
every rate limiter starts over, sign-in codes not yet used (FireberryCodes
keeps them in the cache) stop working and their attempt counters reset,
and `withoutOverlapping` mutexes and unique-job locks are let go. Every api
deploy does the same.
So run the task when you mean to switch, expect anyone mid-sign-in to ask
for a new code, and prefer the logs of the last switch to a `--status` run.

- Paused, Fireberry behaves exactly as with
  `FIREBERRY_INTEGRATION_ENABLED=false`: components show a quiet
  "Formy לא זמין כרגע" with nothing broken, bootstrap answers
  `unavailable`, sign-in and component sessions are refused (503
  `fireberry.unavailable`), and the trial recaps wait. Every server sees it
  within 30 seconds (a cached read).
- Fill links already sent still open and complete, and their returns are
  recorded. Background write-back waits (the job retries every 15 minutes).
  A pause longer than its six tries leaves the return open, and
  `--off` hands every open return back to write-back, so none is dropped.
- `--by` must be a Formy admin and `--note` is required. Every switch is in
  the admin audit log (`fireberry.pause` / `fireberry.resume`) with who,
  when, the note and the state before and after.
- The audit row is written before the switch is made; if it cannot be
  written, nothing changes and the command fails ("Nothing changed").
- While paused, every way in is closed: sign-in (start, resend, verify and
  finishing a workspace pick), the Formy-window approval (its page, the
  approval and the exchange) and the component sessions.
- `--status` prints the pause, the deployment switch and the result, and
  changes nothing (but see what the task does first, above).
  `--off --by=… --note=…` resumes and hands open returns back, including
  ones a closed tab had claimed. It hands back nothing while
  `FIREBERRY_INTEGRATION_ENABLED` is false.
- If the pause cannot be read (the database or the cache fails), Fireberry
  counts as paused. Nothing outside Fireberry reads it: ordinary submissions
  and fill-link opens never depend on it.
- There is no /admin control for it yet.

**Fallback, by deploy** (25–41 minutes, no drain): set the repository
Variable `FIREBERRY_INTEGRATION_ENABLED` to `false` and deploy; it has the
same effect and survives anything that clears the database setting. To stop
one organization, set `FIREBERRY_ORG_ALLOWLIST` without it (an allowlist of
only an unused GUID stops every organization) and deploy. Neither is a
fingerprint input, so neither needs `reseal`.

**After the fallback, run `--off`.** Background write-back retries six
times, 15 minutes apart, while Fireberry is off; a longer stop leaves those
returns open with no job behind them, and turning the Variable back on
does not queue them again. Once the deploy that turns it back on is live,
run the task with `fireberry:pause --off --by=<admin email> --note=<why>`
(it says how many returns it handed back), whether or not the pause was
ever on.

## Known behaviour

- **Two answers to one personal link at the same moment (asynchronous
  signed forms).** A signed form with no document template, payment or
  redirect is saved by a queued job after the respondent sees "accepted".
  When two answers to the same personal link arrive at once, the one that
  does not complete the link meets the ordinary signed-document quota
  inside that job (the link's reservation went to the other), and is
  refused there if the workspace has none left, after its respondent was
  already told it was accepted. It is rare, and it is how the job's
  existing storage and signed-usage checks already behave.
- **A lost write-back job blocks its return for up to three hours.**
  `FireberryWriteBackJob` is unique per return for 10800 seconds (longer
  than every wait between its attempts). If a worker dies mid-job, the
  lock stays until then and nothing can queue that return again. To
  recover, any one of:
  - wait it out, then run `fireberry:pause --off` (the one-off task in
    "Kill switch"), which hands every open return back;
  - run `fireberry:pause --off` now: the one-off task's entrypoint empties
    the cache store (above), which lets the lock go, and `--off` then
    hands the return back;
  - delete only that lock, in the cache's Redis database (database 1): its
    key is `laravel_unique_job:App\Jobs\Fireberry\FireberryWriteBackJob:fireberry-write-back:<return id>`,
    stored with the Redis and cache prefixes in front:
    `formy_database_formy_cachelaravel_unique_job:App\Jobs\Fireberry\FireberryWriteBackJob:fireberry-write-back:<return id>`
    (with `APP_NAME=Formy` and no `REDIS_PREFIX` or `CACHE_PREFIX` set, as
    in production). Then run `--off`.

## When something breaks

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| The panel says Formy is unreachable, only in one organization | Its component origin is not in `FIREBERRY_COMPONENT_IDS` (CORS) | Add the component ids; no deploy of the app needed. |
| "צריך להתחבר שוב ל-Formy" keeps returning | The browser blocks even partitioned (CHIPS) cookies, so the components cannot share or keep a session | The code sign-in still works per page; check the browser's cookie settings. |
| The code never arrives | Email suppression or the code throttle | Check the mail log for `FireberryConnectCodeMail`; the person can use the Formy window instead. |
| A template shows "צריך לתקן את המיפוי" | A mapped Fireberry field was deleted or renamed | Fix it in the Formy page's mapping editor; nothing is lost, the answers stay in Formy. |
| Answers wait on the card | Nobody with update permission opened it and there is no background token | Open the card with a user who can update it, or connect background sync. |
| Background sync says the key stopped working | The token owner was deactivated or changed their key | Paste a new key in "סנכרון ברקע". Pending returns are retried on connect. |
| No note in the card's timeline | Notes go over REST with the organization's token, only for forms a manager sent; Fireberry's SDK cannot create them | Connect background sync. A failed note shows as "ההערה לא נוספה לכרטיס" in the panel; the answers are in Formy either way. |

## Data and retention

- Card values sent with a link are stored encrypted on the fill link and
  purged `prefill_retention_days` (30) after it closes.
- Codes, popup states and handoffs are hashed, single-use and short-lived;
  `fireberry:prune` removes them.
- The organization token is encrypted (`FireberryCredential`), shown to no
  one, and deleted on disconnect.
- Disconnecting the organization ends everyone's access: every person's
  Fireberry identity is removed with its sessions, sign-in cookies and
  hand-offs, the token is forgotten and the template list cleared. A
  reconnection, to the same workspace or another, starts with nobody signed
  in and nobody holding an earlier role. The forms and every answer stay in
  the workspace they were sent from, and only a connection to that
  workspace sees them (or writes them to a card) again.
- After a reconnection to the same workspace, answers to requests sent
  before the disconnect come back in the panel as before, but background
  write-back leaves them alone: it writes only what a manager sent, and the
  identities that sent them were removed. Whoever opens the card (with
  update permission) writes them in the browser, as with any request.

## Open questions for Fireberry

- A signed identity (or an app token) for components, so a server can trust
  "this is user X of organization Y" without a code.
- Install and uninstall webhooks.
- `record.storage` from the side panel (today it throws there), so the
  signed PDF can be attached without the record component or a token.
- Creating a timeline note from a component (the host refuses
  `api.create('note', …)`), so a note can be added without a token.
- A documented REST path for the current organization's id, to bind a token
  to the organization it came from.
