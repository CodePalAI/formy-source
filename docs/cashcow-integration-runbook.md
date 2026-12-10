# CashCow (קאש קאו) App Market runbook

Operational guide for Formy's CashCow app: what to paste into CashCow when
registering it, how to turn it on, what to do when something breaks. The
merchant-facing guide, in Hebrew, is [`docs/integrations/cashcow.mdx`](integrations/cashcow.mdx).

The app does three things for a CashCow store:

1. **Connect.** CashCow opens Formy's settings page inside the store admin
   (an iframe). The merchant links the store to a Formy workspace once.
2. **Forms on the store.** CashCow injects one small script into every page of
   the store (`store_loaded`). It shows the forms the merchant chose: a floating
   button, a popup, or inline on product, content and thank-you pages.
3. **After purchase.** When an order reaches a status the merchant chose, the
   customer gets a Formy form to fill, or a document to sign, prefilled from the
   order, by email (and SMS with the merchant's consent attestation). The
   settings page shows each order's trail: received, sent, opened, filled or
   signed, or why it stopped.

Billing is Formy's own plans. Connecting and storefront forms work on every
plan; after-purchase sends need Bulk Send (Lite and up); SMS needs a plan with
phone delivery; every document signed counts against the workspace's monthly
signed-document allowance.

## The rules that matter

- **Nothing in a CashCow event is trusted.** AppMarket events carry no store id
  and no signature, and the event URL is registered once for the whole app. An
  event is only a nudge: Formy reads the order back from each connected store's
  own API and uses that copy. A forged event costs a few cheap lookups.
- **Polling is the source of truth.** CashCow sends `payment completed` at
  checkout, not when a merchant later marks an order paid. Every five minutes
  Formy reads the last two days of orders of every store with an active rule,
  and every night the last fourteen.
- **One form per order and rule, ever.** A unique (order, rule) row makes every
  path idempotent: the event, the poller and a manual retry can all see an order
  and it is still sent once.
- **Only orders placed after a rule was switched on.** Turning a rule on, or
  back on, never sends anything to past customers.
- **A rule stops itself rather than send something broken** (form unpublished
  or deleted, document changed since review, mapped field gone, plan lost) and
  emails the workspace admins, at most once a day per reason.
- **The settings page never sees a Formy cookie.** CashCow frames it from
  another site, where browsers block third-party cookies. It works with a store
  session in the `X-Formy-CashCow-Session` header, minted from CashCow's
  `signed_request`. Linking a store to a workspace happens in a first-party
  popup (`/cashcow/connect`) where the merchant is signed in to Formy.

## Register the app at CashCow

Sign in at <https://api.cashcow.co.il/AppMarket/Account> with the CashCow user
that will own the app and create a new app with these values.

| CashCow field | Value |
| --- | --- |
| Name | `פורמי — טפסים וחתימה דיגיטלית` |
| Description | See [Listing copy](#listing-copy) |
| Image | `docs/images/cashcow/formy-app-360x200.png` (white background, as the public apps page shows them). `formy-app-360x200@2x.png` and the square `formy-app-512.png` are there if CashCow asks for another size. |
| Settings URL | `https://formy.co.il/cashcow/app` |
| Pricing URL | Leave empty. Merchants pay Formy directly; plans are on `https://formy.co.il/pricing`. |
| Event: `payment completed` | `https://formy.co.il/api/cashcow/events/<CASHCOW_EVENT_SECRET>/payment-completed` |
| Event: `customer created` | Leave empty. Not used. |
| Client event: `store_loaded` | `<script async src="https://formy.co.il/widgets/cashcow.min.js"></script>` |

`<CASHCOW_EVENT_SECRET>` is the value you generate in the next section. The URL
only accepts 16-128 characters of `A-Z a-z 0-9 _ -`.

If CashCow asks which permissions the app needs: store information, orders and
products. It never reads customers or store users.

After saving, CashCow shows the app's **id** and **token**. The token decrypts
every `signed_request`; treat it like a password and never paste it in a chat,
a ticket or the repository.

### Listing copy

Name:

> פורמי — טפסים וחתימה דיגיטלית

One line (the public apps page shows one):

> טפסים בחנות, והסכם לחתימה לכל לקוח שמשלם — עם פרטי ההזמנה כבר ממולאים.

Description:

> פורמי מחברת לחנות טפסים ומסמכים לחתימה דיגיטלית, בלי קוד ובלי להעתיק שום דבר.
>
> **טפסים בחנות:** כפתור צף, חלון קופץ או טופס בתוך העמוד — בעמודי מוצר, בדפי תוכן ובעמוד התודה. מתאים ליצירת קשר, להצעת מחיר, להזמנה בהתאמה אישית ולהצהרת בריאות לפני סדנה.
>
> **אחרי רכישה:** כל לקוח שמשלם מקבל לבד טופס למילוי או הסכם לחתימה, עם השם, הטלפון, הכתובת והמוצרים מההזמנה כבר ממולאים. במייל, ואם תרצו גם ב-SMS.
>
> **מעקב:** לכל הזמנה רואים מה נשלח, מי פתח, מי מילא ומי חתם, ומה לעשות אם משהו נעצר.
>
> החיבור, והטפסים בחנות, זמינים בכל חבילה של פורמי, גם בחינמית. שליחה אחרי רכישה זמינה מחבילת לייט.

Category: "המרות וביצועים", unless CashCow opens a forms category.

## Turn it on in production

Everything is off until all three steps are done, and each step alone changes
nothing a merchant can see.

1. **Store the secrets** in `formy/prod/app` (`infra/README.md`, "Secrets").
   Values are read from a prompt, never from the command line:

   ```bash
   openssl rand -hex 24          # the event secret; paste it into the event URL above too
   python3 scripts/secrets/app_secret.py set CASHCOW_EVENT_SECRET
   python3 scripts/secrets/app_secret.py set CASHCOW_APP_TOKEN
   ```

   The next deploy wires them: `deploy-prod.yml` checks which of the two the
   bundle holds and passes them to the API tasks only.
2. **Set the repository variables** (Settings → Secrets and variables →
   Actions → Variables):

   | Variable | Value |
   | --- | --- |
   | `CASHCOW_APP_ID` | The app id CashCow showed. A launch signed for any other app is refused. |
   | `CASHCOW_STORE_ALLOWLIST` | For the pilot, the CashCow store ids that may use the app, comma-separated. Empty means every store. |
   | `CASHCOW_INTEGRATION_ENABLED` | `true` |

3. **Deploy** (re-run **Deploy to Production**). Then open the app from the
   test store's admin (תוספות ← חנות האפליקציות ← פורמי) and walk through
   [Smoke test](#smoke-test).

The settings page may be framed by `https://app.cashcow.co.il` and any
`https://*.cashcow.co.il` origin. If CashCow serves store admins from another
domain, set `NUXT_CASHCOW_FRAME_ANCESTORS` on the client task (space-separated
HTTPS origins); the connect popup is never frameable.

| Setting | Where | Default |
| --- | --- | --- |
| `CASHCOW_INTEGRATION_ENABLED` | API, queue, scheduler | `false` |
| `CASHCOW_STORE_ALLOWLIST` | API, queue, scheduler | empty (every store) |
| `CASHCOW_APP_ID` | API, queue, scheduler | empty (any app id) |
| `CASHCOW_APP_TOKEN` | API (secret) | none: every launch is refused |
| `CASHCOW_EVENT_SECRET` | API (secret) | none: the event URL answers 404 |
| `CASHCOW_SESSION_SECRET` | API (optional) | derived from `APP_KEY` |
| `CASHCOW_SIGNED_REQUEST_MAX_AGE` | API | `900` seconds |
| `CASHCOW_*_PER_MINUTE` | API | see `api/config/cashcow.php` |
| `NUXT_CASHCOW_FRAME_ANCESTORS` | client | `https://app.cashcow.co.il https://*.cashcow.co.il` |

## Smoke test

On the production store, in this order:

1. Open the app from the store admin. Expect "לא מחובר עדיין" and a
   **חיבור ל-Formy** button.
2. Connect. A popup opens on `formy.co.il/cashcow/connect`; sign in, choose the
   workspace, approve. The popup closes and the page says "שלום …, החנות
   מחוברת". Every admin of that workspace gets a "store connected" email.
3. **טפסים בחנות:** add a published form as a floating button, save, then
   **הצגה בחנות שלי**. The store opens in a new tab with a preview ribbon and
   the button. Without the preview, the live store shows it within a minute.
4. **אחרי רכישה:** add a fill rule on "שולם" and press **שליחת דוגמה אליי**.
   The sample arrives at the email of the Formy user who linked the store.
5. Place a real paid order (a test payment method, or mark a manual order
   paid). Within five minutes the **פעילות** tab shows the order received and
   sent, and the customer's email has the prefilled form.

## Kill switch

```
CASHCOW_INTEGRATION_ENABLED=false
```

Set the repository variable and deploy. Then:

- the settings page says the connection is unavailable, and launches are
  refused;
- the storefront script gets an empty configuration and shows nothing;
- the poller and events stop, and queued sends finish as "skipped: unavailable";
- links, rules, placements and activity are kept, and disconnecting still works.

To stop one store instead, set `CASHCOW_STORE_ALLOWLIST` to every other store id
(or, for a single merchant, disconnect it from the Formy workspace settings
tab). Turning the switch back on does not send anything for orders that came in
while it was off, unless they are still in the two-day polling window and their
rule is active.

## When something breaks

Logs are structured and prefixed `cashcow.`; nothing logs the account token,
the signed request, or a customer's email or phone.

| Symptom | Likely cause | What to do |
| --- | --- | --- |
| The page inside CashCow says "לא הצלחנו לזהות את החנות" | `CASHCOW_APP_TOKEN` wrong or missing, or `CASHCOW_APP_ID` does not match. Log: `cashcow.launch.rejected` with the reason; `cashcow.launch.refused` means the store is not in the allowlist. | Check the token in `formy/prod/app` against CashCow's app page, or the allowlist; redeploy. |
| "עבר זמן מאז שפתחתם את הדף הזה" | The store session (8 hours) or the signed request (15 minutes) expired. | Normal. Reopening the app from the store admin fixes it. |
| The frame shows the browser's "refused to connect" page | The admin is on an origin `frame-ancestors` does not allow. | Find the parent origin in the browser console and add it to `NUXT_CASHCOW_FRAME_ANCESTORS`. |
| The connect popup never reports back | A popup blocker, or the merchant closed it. | The page offers "פתיחת החיבור בחלון חדש" and polls the link request for 15 minutes either way. |
| Forms do not show on the store | Form unpublished or closed, placement paused, page choice excludes this page, or the store is not in the allowlist. | The forms tab flags unpublished forms. `GET /api/cashcow/storefront/v1/config?store=<id>` shows exactly what the store gets. |
| A customer got nothing | The activity tab says why: no email on the order, status changed, rule paused, plan, quota, CashCow unreachable. | Fix the cause, then **לשלוח שוב** on the order. A retry never resends something already delivered. |
| A rule paused itself | Its form changed, was unpublished, lost a mapped field, or the plan lost Bulk Send. Admins were emailed. | The merchant reviews and switches it back on; it resumes with new orders only. |
| Every send fails with "access lost" | CashCow refuses the store's account token (app removed or permission withdrawn). Log: `cashcow.store.access_lost`. | Reopening the app from the store admin refreshes the token; the store recovers by itself. |
| Events answer 404 | `CASHCOW_EVENT_SECRET` missing, or the URL at CashCow has a different secret. | Harmless for delivery (polling still runs) but slower. Align the two. |

Sentry groups these under the `cashcow` paths; the event and link-request URLs
are scrubbed of their secrets before they leave the server.

## Data and retention

What Formy stores per store: name, owner name and email, store URLs, CashCow's
store id, the account token (encrypted at rest), the link (workspace, who, when)
and the SMS consent attestation (when, version).

Per order it keeps only what sending once needs: the order id, status, total,
customer name, product names and when it was seen. Emails and phones are read
from CashCow at send time and live on only in the Bulk Send recipient the
workspace owns, like any other Formy send.

`cashcow:prune` runs daily at 04:20:

- orders that never matched a rule go after 90 days (the poller looks back 60 at most);
- orders that did, with their activity trail, go after 13 months;
- finished link requests go after 30 days.

What was sent, and the answers, stay in the workspace under Formy's own
retention. Disconnecting erases the account token and the SMS attestation
immediately and pauses every rule.

## Local development

```bash
PATH=/opt/homebrew/opt/php@8.3/bin:$PATH CODEX_NODE_BIN=<node 24> ./scripts/codex-worktree-up.sh
./scripts/cashcow-dev.sh
```

The worktree stack runs the app against a pretend store (`CASHCOW_DRIVER=fake`,
refused in production). `cashcow-dev.sh` serves a stand-in CashCow admin that
frames the settings page at 1168 px (with a 390 px toggle) and a stand-in
storefront running the loader, and prints fresh links. Place an order and send
the `payment completed` nudge with:

```bash
(cd api && php artisan cashcow:dev-order --env=codex --email=you@example.test)
```

`php artisan cashcow:dev-launch-url` prints a launch link on its own. Under
Playwright, sign in at `/login` (`e2e@example.test` / `Abcd@1234`): the
worktree's auto-login steps aside for automation.

After editing `client/public/widgets/cashcow.js`, rebuild the minified file with
`npm run widgets:cashcow` in `client/`; a unit test fails while they differ.

## Accessibility and QA evidence

The settings page, the connect popup, the storefront dialog and the workspace
settings tab were checked with axe (WCAG 2.0/2.1 A and AA) at 1168 and 320 CSS
px, with text at 200%, by keyboard (tab order, visible focus, right-to-left
arrows in tabs and radio groups), and visually at 1168 × 800 and 390 px. No
automated violations remain. Not yet tested: NVDA, JAWS and VoiceOver; Safari;
forced colors; and the real CashCow admin frame. Nuxt UI's hover state on
primary buttons (white on 75% blue, about 3.3:1) is an app-wide finding, not
specific to this app.

## Open questions for CashCow

Asked of Yaniv Feldman (info@cashcow.co.il). Each has a working answer in the
code; a reply can only simplify it.

1. Can events carry the store id? Until then each order is located through
   every connected store's `Stores/Orders?OrderID=`.
2. Is there any signal when an order is marked paid after checkout? Until then
   the poller covers it. What are the API rate limits?
3. Event delivery: content type, retries, timeout, sender IPs, any signature.
4. `signed_request`: is `date` UTC or Israel time, and what freshness window is
   expected? (Both readings are accepted, within 15 minutes.)
5. Uninstall: is there a developer-side signal? Until then a refused token marks
   the store "access lost".
6. The host page: `appmarket_settings.css` returns 404, and the JS only posts
   the page height. Are they required for review? Does the admin still resize
   the frame on `{type:'height'}`? (Formy sends it itself.)
7. The admin's parent origins, and the iframe's sandbox flags (the connect
   popup needs `allow-popups`).
8. May the app rely on `Products/GetProducts` and the `Products` fields in
   `Stores/Orders`?
9. Does `SendOrderUpdate.order_notes` append or replace? (Not used yet.)
10. Are `store_id`, `cc_type`, `cc_oid`, `cc_page_info`, `#order_data` and the
    `--brand-primary` variables stable for the storefront script?
11. Listing and review: image size, name and description limits, category,
    review steps, required privacy, terms and support URLs, and a test store
    with a test payment method.
