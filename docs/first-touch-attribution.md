---
title: "First-touch account attribution"
description: "Capture, classification, privacy and coverage contracts for account acquisition."
---

## Preserve the first observation

Formy records the first available browser acquisition snapshot and passes it to
email registration, OAuth redirect context and Google One Tap. An existing
account's acquisition is not updated on login. This is **not** last-touch or
last-non-direct attribution.

Valid old, partial and unversioned cookies remain authoritative. Their age, auth
landing or lack of a new version is not a reason to replace them. Internal `ref`
parameters and later campaign visits do not overwrite the snapshot.

An invalid cookie can be replaced at initial capture with a currently observed
snapshot marked `recovered_invalid`. That is a partial observation, not recovery
of an unknown earlier visit. Request preparation never invents a registration-page
first touch. An absent capture timestamp remains absent, not signup time.

## Browser storage and privacy

The existing `formy_attribution` cookie uses path `/`, SameSite Lax and a maximum
one-year lifetime. Reading a valid cookie does not extend that lifetime.
Browsers can refuse or evict cookies earlier. Nuxt app-local state bridges
independent composable calls before a cookie watcher flushes, and when persistence
is unavailable within that app instance. It does not recover data after a hard
reload, cookie deletion, a different device or browser privacy restrictions.

New snapshots and outgoing projections of old snapshots are bounded to 3,800
URI-encoded bytes, including cookie name and 128 bytes reserved for attributes.
Field limits apply before the total budget. Optional fields are removed
deterministically when needed; opaque click IDs longer than 255 characters are
omitted, not shortened into different IDs. `omitted_fields` contains only bounded
field names, never rejected values. Dropped source evidence must not become a
false direct classification.

Landing pages are path-only. URL userinfo, query strings and fragments are not
needed for this acquisition model and are removed. Existing credential-path
redaction rules also apply. Referrer paths remain available when safe and within
the budget; an oversized referrer can be reduced to its origin. A new record
therefore does not preserve a referrer's search query. Historical account records
are not rewritten, and existing admin rendering of their original values is
unchanged.

First-party acquisition retains its existing consent boundary. `_fbp` and `_fbc`
are sent and normalized only with explicit marketing consent. Malformed optional
advertising-cookie encoding is ignored with a constant diagnostic, not a value
dump or an exception that prevents registration. Revocation suppresses these
identifiers in subsequent payloads. No additional persistent storage, fingerprinting, tracking
SDK, cross-domain identifier or consent-policy change is introduced.

First-party status alone does not establish a legal exemption. Refer to your
deployment's privacy policy and qualified privacy review for legal obligations.

## Normalizer version 3

New registrations store the following provenance in the existing
`users.acquisition_data` JSON field:

| Field | Meaning |
| --- | --- |
| `normalizer_version` | Server classification/normalization contract, currently `3` (version 3 added the `ai_assistant` channel; version 2 rows keep `2`). |
| `capture_version` | Validated browser version, when supplied. Absence means unversioned, not version 2. |
| `payload_source` | `first_touch`, `legacy_utm`, or `none`, selected by the server. |
| `coverage_status` | `captured`, `partial`, `missing`, or `invalid`. |
| `classification_basis` | The rule that produced the channel, including the Google-app ambiguity described below. |
| `capture_status` | Browser `fresh` or `recovered_invalid`, when supplied. |
| `omitted_fields` | Known field names removed or bounded during normalization. |

Meaningful first-touch evidence wins over legacy UTM data. The earliest stored
legacy entry is a fallback only when the explicit payload has no usable
acquisition evidence. Consent, screen, language or version metadata alone is not
acquisition. Missing and invalid observations retain null acquisition columns;
metadata alone never counts as tracked.

Known fields from a future capture version can still be used without replacing
the original snapshot. Keep its supplied version separate from the server
normalizer version. Do not backfill versions onto existing accounts.

## Channel precedence

The vocabulary is `organic`, `ai_assistant`, `paid`, `social`, `referral`,
`email`, `direct` (the order every report and filter lists them in), or null for
untracked/insufficient evidence.

1. Recognized paid media win.
2. An explicit `ai-assistant` (or `ai_assistant`) medium is `ai_assistant`.
   Other explicit media use the documented email/social/organic/referral map;
   unrecognized explicit media are conservatively referral.
3. Without a medium, an AI-assistant source (basis `ai_source_alias`) is checked
   before the email, social and search aliases; then exact supported source
   aliases or source domains determine the channel. An unknown explicit source is
   referral, not overridden by a conflicting referrer.
4. Without source/medium, an AI-assistant app referrer (`ai_app_referrer`) or
   host (`ai_host`) is checked first, then known search and social referrer
   hosts. Other valid external referrers are referral.
5. Other campaign tags are referral. A valid landing with no campaign/referrer
   is direct only when source evidence was not discarded. Bare click IDs do not
   establish a channel.

Host checks use domain-label boundaries and explicit search surfaces, not company
name substrings. For example, `accounts.google.com`, `docs.google.com`,
`mail.google.com`, `mail.yahoo.com`, `notgoogle.example` and `google.com.example`
are not search hosts.

Google country roots are recorded from Google's
[supported-domain list](https://www.google.com/supported_domains), checked
September 5, 2026. They remain supported as
[Google consolidates country domains](https://blog.google/products/search/country-code-top-level-domains/).
The source map also includes selected search surfaces for Bing, DuckDuckGo,
Yahoo Search, Ecosia, Yandex, Baidu and Brave. This finite map is a versioned
heuristic, not a complete or permanently accurate catalog.

The exact Android referrer
`android-app://com.google.android.googlequicksearchbox` retains organic-family
compatibility with basis `google_app_proxy`. The
[official Google app](https://play.google.com/store/apps/details?id=com.google.android.googlequicksearchbox)
includes both Search and Discover. That referrer is **not proof of a web-search
click, a typed query or a customer's Search Console query**. Other Android
packages are not classified as organic merely for containing "google".

## AI assistants

`ai_assistant` is the channel for visits an AI assistant sent: ChatGPT tags its
links `utm_source=chatgpt.com`, while Perplexity, Gemini, Claude and Copilot
arrive as referrers. It is defined once, in
`api/app/Service/Acquisition/AiAssistantSources.php` (hosts, bare source aliases,
Android app packages and the two declaring mediums), and mirrored once in
`client/lib/ai-assistant-sources.js`; a client test fails if they
drift. Hosts match on domain-label boundaries, so `www.perplexity.ai` is an
assistant and `notchatgpt.com` or `chatgpt.com.example` are not.

The list is evidence-based. Hosts come from Matomo's maintained
[`AIAssistants.yml`](https://github.com/matomo-org/searchengine-and-social-list/blob/master/AIAssistants.yml)
(last changed 2026-07-15), which is compiled from real referrers, and every
assistant Formy has recorded itself is on it: `chatgpt.com` as source and
referrer, `gemini.google.com` and `www.perplexity.ai` as referrers (production,
2026-10-10). App packages are the assistants' Google Play ids, checked
2026-10-10. Add an entry only with the same kind of evidence.

Known blind spots, by design:

- Google's AI Overviews and AI Mode arrive from `google.com` and stay `organic`,
  as Google Analytics also counts them.
- Copilot inside Bing search arrives as `bing.com` and stays `organic`; a host
  cannot tell it from a search click.
- An assistant that strips the referrer and adds no tag arrives as `direct`, and
  someone who reads an answer and later searches for Formy by name arrives as
  `organic`. This is why the self-reported answer is reported next to it.

### Historical rows are read, not rewritten

Accounts stored before version 3 keep their original label: legacy ChatGPT
signups say `social` (the first classifier matched substrings, and
`chatgpt.com` contains `t.co`), a few Gemini signups say `organic` (it matched
"google"), and version-2 ChatGPT signups say `referral`
(`unclassified_campaign`). There is **no backfill**. Every report reads the
channel through `App\Service\Acquisition\AcquisitionChannel` instead: a stored
row whose own medium, source or referrer names an assistant, under the
precedence above, is reported as `ai_assistant`; every other row is reported
exactly as stored. A recorded `paid` channel always stands, and an untracked row
stays untracked, so coverage counts do not move.

The rule exists twice, as PHP (`reported()` / `forUser()`) and as one SQL
expression (`sql()`) for grouping, filtering and sorting; a test pins the two to
the same answers. Readers that use it: `/admin/analytics`, the `/admin` overview,
the users list's channel filter, sort and column, the user detail panel (which
also shows the label stored at signup when they differ), the creator
activation and return reports, `formy:checkout-evidence`, the sales
digest and `infra/prod-readonly/snippets/growth-overview.php` (which emits
`channel` and `stored_channel`). New code that reports a channel must use it too;
never group by `users.acquisition_channel` directly.

Rolling back is a code revert: no row changed. Taking a host out of the list
returns the matching history to its stored label.

### Report AI share both ways

The acquisition section of `/admin/analytics` shows the AI-assistant share of
the selected signup cohort twice: by first touch (the reported channel) and by
the "AI chat" answer to "how did you hear about us" (`hear_about_us =
ai_assistant`). Both are shares of the whole cohort and both are lower bounds;
each misses different people, and neither feeds the other. The larger one is the
**planning number**. The CSV export carries all three as
`acquisition.ai_share.*`.

### Google Analytics parity

GA4's default channel group has an "AI Assistant" channel, but by its published
definition it only catches referrer-detected assistants (it assigns medium
`ai-assistant`); a `utm_source=chatgpt.com` visit without a medium matches no
default rule and lands in "Unassigned". To see
the same channel there, create a custom channel group (Admin → Data display →
Channel groups → Create new channel group), add a channel named "AI assistants"
whose condition is **Source matches regex** any of these three (one condition
each, joined with OR), plus **Medium exactly matches** `ai-assistant`:

```text
^(.*\.)?(chatgpt\.com|chat\.openai\.com|labs\.openai\.com|perplexity\.ai|gemini\.google\.com|bard\.google\.com|notebooklm\.google\.com|copilot\.microsoft\.com|claude\.ai|chat\.deepseek\.com|grok\.com|meta\.ai)$
^(.*\.)?(chat\.mistral\.ai|chat\.qwen\.ai|chatglm\.cn|yiyan\.baidu\.com|ai\.baidu\.com|you\.com|duck\.ai|iask\.ai|app\.jasper\.ai|app\.writesonic\.com|chatplus\.com|chat-gpt\.org|doubao\.com|kimi\.com|kimi\.moonshot\.cn|yuanbao\.tencent\.com)$
^(chatgpt|openai|perplexity|gemini|copilot|claude|grok|deepseek|com\.openai\.chatgpt|ai\.perplexity\.app\.android|com\.anthropic\.claude|com\.google\.android\.apps\.bard|com\.deepseek\.chat|ai\.x\.grok|ai\.mistral\.chat|com\.facebook\.stella)$
```

Then reorder it below the paid channels and above Organic Social, Organic Search
and Referral, so paid traffic keeps its channel and the assistants take theirs.
These regexes are derived from the same list; the client wiring test fails if
they stop matching it.

## Compare coverage by release period

Use the existing backoffice Analytics **acquisition section** with a selected
custom date range. Its coverage numerator is accounts with a nonempty channel;
its denominator is registrations in that selected period. The separate lifetime
coverage panel is not release-period coverage.

Record the actual deployment SHA/time and normalizer version with a comparison.
Choose equal pre/post periods in the displayed timezone and exclude a mixed
cutover day when appropriate. Use version/provenance fields in authorized
aggregate reporting to distinguish old unversioned capture, new capture, legacy
fallback, partial observations and missing data. A tracked channel does not imply
a complete landing or certain source.

Do not interpret better classification or a larger tracked share as SEO growth.
Search Console web/country totals and account cohorts are different populations;
do not divide them into a signup conversion rate or attach queries to accounts.
For business evaluation, use mature qualified-activation cohorts and separately
reconcile payment and recurring-use evidence. A positive completed invoice record
or active subscription does not prove captured cash or retained revenue.

## Forward-only rollout and rollback

There is no historical backfill or migration. Existing accounts retain their
original acquisition columns and JSON; the AI-assistant reading of older rows
happens at read time, as described above. Reverting the focused application
change affects future capture/normalization and that reading only; do not delete
cookies or rewrite version-2 or version-3 rows during rollback. The extra JSON
fields are additive for old readers.

Monitor registration errors, consent-bound identifier handling, encoded cookie
size, untracked/partial coverage and classification basis. A decrease in organic
share from removal of false positives is not itself a regression.

Review equal windows after deployment and once D7/D30 business cohorts have
matured. Implementation completion is not evidence of signup, SEO or revenue
uplift.

## AI-assistant confirmation strip

Visitors whose current visit started from an AI assistant (`utm_source` such as
`chatgpt.com`, or a referrer host such as `chatgpt.com`, `perplexity.ai`,
`gemini.google.com`, `claude.ai` or `copilot.microsoft.com`) see a small,
dismissible strip on `/`, `/pricing`, `/features/*`, `/solutions/*`,
`/templates/*` and `/tools/*`. It confirms Hebrew/RTL, the free start, the free
signed-document allowance and the entry paid price, all read from the live plan
matrix, and links to the digital-signature legal section.

- Detection lives in `client/lib/marketing/ai-referral.js` and is presentation
  only: it reads the entry URL and `document.referrer` in the browser, keeps the
  result in `sessionStorage` for the visit, and never changes the first-touch
  snapshot or its server-side channel classification. Bing search is excluded on
  purpose.
- The strip renders client-side after hydration, so the server HTML is
  identical for every visitor and crawler. Dismissal is kept in `localStorage`;
  signed-in visitors never see it.
- Its CTA links to `/register?ref=ai_confirmation`, or
  `/register?template=<slug>&ref=ai_confirmation` on a template page. `ai` is a
  signup-ref family and `ai_confirmation` is an allowlisted template ref, so the
  ref survives the login/register switch and OAuth sign-up. Count its signups
  in the signup-ref funnel with the `ai_` prefix.
