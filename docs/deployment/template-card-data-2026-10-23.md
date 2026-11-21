# Template card-data fix 2026-10-23 (D3): deploy runbook

D3 stops two public templates from asking for payment card data. The bill payment authorization (`bill-payment-authorization-form-template`) asked for the full card number with a 4580… example, its expiry and the CVV. The ATM card activation (`atm-card-activation-form-template`) asked for the card number, the PIN («קוד סודי»), the expiry, the CVV and an activation code, and its copy recommended collecting them. PCI DSS forbids keeping the CVV or the PIN once a payment is authorized, and Formy's terms (section 4) forbid collecting card numbers and the CVV in form fields. Both pages stay public, with their slug, name, title, meta description, H1, FAQ, structured data, sitemap entry and taxonomy.

`docs/deployment/template-card-data-2026-10-23/d3-check.py` is the read-only checker, with three modes: `pre`, `post` and `html`. Run it from a scratch directory outside the checkout: `pre` saves `d3-baseline.json` there, and `post` reads it back.

```bash
CHECKOUT=<checkout of the commit you ship>
TOOLS=$CHECKOUT/docs/deployment/template-card-data-2026-10-23
mkdir -p ~/d3-checks && cd ~/d3-checks
```

## Why there is no migration this time

D1 and D2 rewrote `templates` rows with `formy:apply-template-content`. These two slugs have no row. Production proxies them from the upstream catalog (`api.opnform.com/templates`) under a Hebrew overlay. That shows in three places:

- `GET /api/templates` lists them after the database block (ids 62 and 68, both `created_at` 2023-09-08) without `content_origin` or `share_url`, which every row has;
- `GET /api/templates/<slug>` returns the upstream record, so `TemplateController::show()` found no row;
- the upstream ids collide with rows of ours (id 62 is also `rental-extension-addendum-form-template`).

The command would only log `skip <slug>: no templates row`, and the API, the MCP template tools and the AI template prompts would keep serving upstream's Card Number, CVV and PIN fields.

So D3 makes both templates **Formy-owned** content files (`"origin": "formy"`, `"replaced": "upstream_proxy"`, `"revamped_at": "2026-10-23"`), the way six upstream templates were revamped before them (`client/data/templates/README.md`, "Owned templates"). The API serves an owned file for its slug, on its own and in the list, whatever upstream says. The page and "use this template" render the same file. Nothing is written to the database.

## What ships

| Piece | Effect |
| --- | --- |
| `client/data/templates/content/bill-payment-authorization-form-template.json` | Owned file. The form asks for the payer, the bill, the amount, frequency and dates, consent, signature and date, and at most the card's last 4 digits and type. Two new sections and three new FAQ entries say why a form must not ask for the CVV, and how to charge through a terminal or a secure payment page. |
| `client/data/templates/content/atm-card-activation-form-template.json` | Owned file. A request that names the card by its last 4 digits; no card number, PIN, expiry, CVV, activation code or ID upload. The bank completes the activation in a channel it already trusts, such as a call to the phone number on the account, never the number typed in the form. A new section and two FAQ entries say why. |
| `client/data/templates/pages/<slug>.json` (both) | `sources`: PCI SSC FAQ 1280 and the glossary entry for sensitive authentication data, read 2026-10-23. They show as "מקורות" and as `citation` on the `CreativeWork`. `last_reviewed` 2026-10-23. |
| `client/lib/forms/card-data-fields.js`, `client/test/unit/template-card-data.test.ts` | The label patterns, and a guard that fails when any field in any content file, or in the reviewed copy that writes the API rows, asks for card data or shows a full card number as an example. |
| `api/tests/Feature/Templates/CardDataTemplatesTest.php` | With upstream still answering the old records, the API serves both slugs from their files, on their own and in the list. |
| `client/test/e2e/card-data-templates.spec.ts` | On a Codex stack: the API lists and serves both files once, with id null; "use this template" creates each form with exactly the file's fields, attributed to the slug, with no page error or failed API call; the ATM form takes a valid request and refuses a card number in its notes. Passed 3/3 on 2026-10-23. Nothing under `test/e2e` runs in CI. |
| `client/data/seo/template-page-provenance.js` | Records for both pages, checked 2026-10-23, citing `payment-field` so they are re-checked the day payments in a form go live. Brief: `docs/seo/briefs/templates/_batch-2026-10-23-card-data.md`. |

The form editor's warning on a card-data label ships as its own commit.

### Fields before and after

| Template | Before | After |
| --- | --- | --- |
| bill payment | account holder, account number, bank, routing number, amount, payment date, purpose; page break; card holder, **card number** (`למשל: 4580123412341234`), **card expiry**, **CVV** | intro with the warning; payer: full name, mobile, email; bill: customer or account number with us, what the charge is for, amount in ₪, frequency, first charge date, last charge date (optional); card: type and last 4 digits (both optional; the last 4 take exactly 4 digits, input mask `9999`); consent wording; consent checkbox, signature and date (required) |
| ATM card activation | account number, **card number**, **PIN**, **expiry date**, **CVV**, activation code, ID upload | intro with the warning, and activation only through the bank's own verified channel; full name, ID number (mask `999999999`), mobile (for updates; the activation call goes to the number on the account), email (optional), account number, the card's last 4 digits (mask `9999`), which card arrived (new, replacement, renewal), notes (optional), a declaration that the account and the card are theirs |

### What the deploy changes

- **The API.** Its image bundles `client/data/templates` (`/api/healthcheck` reports `"template_content": "bundled"`). The new task serves both slugs from their files as soon as it runs: `provenance` `{ origin: formy, replaced: upstream_proxy, revamped_at: 2026-10-23 }`, `id` null (no row), and the list entry replaced where it stood.
- **The pages.** Same slug, title, meta description, canonical, H1, breadcrumbs and FAQ questions; the new sections and FAQ entries are added. The image becomes the neutral `/img/social-preview.jpg` (og:image, `primaryImageOfPage`, the gallery and hub cards), because an owned template's image comes from a cover and neither has one, as the three childcare templates show today. `dateModified` and the sitemap `lastmod` move to the ship. The sitemap's `changefreq` and `priority` become `weekly` and `0.7`, as for every owned template: the API's sitemap source now lists the slug, without those hints, and Google ignores both. The gallery and hubs are cached for up to an hour.
- **The last 4 digits and the ID number** keep their input masks (`9999`, `999999999`) only where `input_masks` is on, as in production: elsewhere the API drops a mask when it saves the form (`FormDefinitionValidator`). The length caps (4 and 9) hold either way.
- **Existing forms are not affected.** A form keeps its own copy of the structure.
- **No database write, no migration, no deploy-log lines.**

## Password fields (same release, own commit)

Three more templates asked for a password, which a form must never collect. Each is now a Formy-owned file, with a note where the field was ("את הסיסמה לא מזינים בטופס: תגדירו אותה בעצמכם בקישור מאובטח…"):

| Template | Was | Removed | `replaced` |
| --- | --- | --- | --- |
| `mobile-banking-enrollment-form-template` | our row 30, seeded from its local record | "סיסמה", "אימות סיסמה" | `formy_db`: the API keeps serving id 30, from the file |
| `new-account-application-form-template` | proxied from upstream | "סיסמה" | `upstream_proxy` |
| `gaming-community-forum-registration-form-template` | proxied from upstream | "סיסמה" | `upstream_proxy` |

- The description and FAQ answers that listed a password among the details to collect now say it is set through a secure link. Name, summary, SEO title and description, H1, every FAQ question and the sitemap entry stay. Compared between production and the local stack on 2026-10-23, only the image (neutral, no cover), the sitemap `lastmod` and its weekly/0.7 hints change.
- `client/test/unit/template-password-fields.test.ts` fails on a password field in any template layer or reviewed row file. `api/tests/Feature/Templates/PasswordTemplatesTest.php` serves the three from their files over a stale row and upstream records. `client/test/e2e/password-templates.spec.ts` (4/4) creates each through "use this template" with no password field.
- Post-deploy, by hand: `curl -s https://formy.co.il/api/templates/<slug>` shows `provenance.origin: formy`, no `password` field and no field named "סיסמה".

## 1. Pre-check (within about 1 h before the push)

```bash
python3 $TOOLS/d3-check.py pre
```

- Expect 2 `OK` lines and `2/2 as expected before the ship`. This saves `d3-baseline.json`.
- Each line shows `served_from=upstream`, the upstream id (62, 68), the card fields the API serves, the list index, `listed=1x` and the sitemap `lastmod`. The page line shows the title, the H1, 5 FAQ questions and the old field labels in the page payload.
- A slug is `BAD` if anything `post` compares against is missing from the page or the API (title, description, canonical, H1, FAQ, breadcrumbs, sitemap entry, types, industries): such a baseline proves nothing. Run `pre` again.
- **`served_from=formy`** before the ship means something already made the slug owned; find out what before pushing.

Rehearsal: 2026-10-23 18:37 IDT against production `c06d33f75`. 2/2 OK: bill payment `id=62 card_fields=Card Number,1234567890123456,Expiration Date,CVV list_index=183`, ATM `id=68 card_fields=Card Number,…,PIN,…,Expiry Date,…,CVV,… list_index=179`, both `sitemap=2026-05-24T09:53:50Z`. Run against production before the ship, `post` reports both as BAD with these findings, which shows it can see them.

## 2. Post-checks

1. **API and pages** (T+5 min), from the directory where you ran `pre`:

   ```bash
   python3 $TOOLS/d3-check.py post
   ```

   - The first line is `OK /api/healthcheck template_content=bundled`. Anything else means the API reads no owned file and serves the upstream records again: that is the deploy to fix.
   - Expect one `OK` line per slug with `served_from=formy id=None` (no row has the slug), the FAQ count up (5→8 and 5→7), the list index unchanged and a newer sitemap `lastmod`, then `all as expected`. The exit code is 1 if anything needs a look.
   - Each `OK` line is followed by the og:image change, Unsplash → `https://formy.co.il/img/social-preview.jpg`. That is expected.
   - Findings name what is wrong: the API still served from upstream; a card field in the API record or in any list entry; the slug listed other than once, or at another position; changed types or industries; a changed title, description, canonical, H1 or breadcrumb; a lost FAQ question, or fewer than 8 and 7; an old field label in the page payload; `4580` on the page; the slug missing from the sitemap, or its `lastmod` not newer.
   - Run against production before the ship, it reports both slugs BAD with exactly these findings (rehearsed 18:37 IDT), which shows it can see them.
2. **Links** (within 1 h, once the gallery and hubs have refreshed):

   ```bash
   python3 $TOOLS/d3-check.py html
   ```

   Expect every page `OK`: the gallery; the banking, business, insurance, real-estate and customer-service hubs; the payment, authorization and application type hubs; and the three templates that list the bill payment form as related (building committee receipt, mobile banking enrollment, joint account opening). Rehearsal before the ship, 2026-10-23 18:37 IDT: 12 of 12 OK. The gallery renders only its first cards on the server, so a missing link there is reported but not counted. The rental agreement lists the bill payment form only in its content file's fallback layer; its page override decides the live list, which never had it.

## Rollback

Revert the content commit and ship it through preflight. The two files go back to Hebrew overlays, and the API proxies the upstream records again, card fields included. There is no data to restore.

## Follow-ups this does not cover

- **Terms wording.** Done on 2026-10-24: §4 now allows the card's last 4 digits and its type, for identification only, and names the full number, expiry, CVV and PIN as forbidden (`docs/legal/drafts-2026-10/README.md`, T4).
- **The rejection message** (fixed in its own commit on this branch). An answer that looks like a card number used to be refused with "לגביית תשלום יש להשתמש בשדה התשלום המאובטח של הטופס" on every form, while no form has that field until payments go live. Now the respondent reads "אין להזין בטופס מספר כרטיס אשראי. לתשלום, פנו לעסק בדרך המאובטחת שהוא מציע.", and the line about the payment field only on a form whose payment block can take the payment (`FormPaymentState` ready).
- **Covers.** Both pages show the neutral image until each gets a cover.
- **Other credentials.** `mobile-banking-enrollment-form-template`, `new-account-application-form-template` and `gaming-community-forum-registration-form-template` ask for a password. That is not card data, so D3 leaves them alone.
