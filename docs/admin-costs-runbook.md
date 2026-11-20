# API costs runbook (`/admin/costs`)

Operational guide for the API costs page: what Formy pays each vendor, what is
left, and when to top up. Open it when an "API costs" admin alert arrives, when
a card on `/admin/costs` says "Needs setup", or before adding a vendor. The
design lives in the code comments (`api/config/costs.php`,
`api/app/Service/Costs/`).

## The rules

- **Server-side only.** Every check runs in Laravel. The browser gets numbers,
  statuses and links, never a key, a token or a vendor's raw error text.
  Snapshots hold numbers and short error codes (`unauthorized`, `rate_limited`)
  only.
- **Optional keys never break a deploy.** A check whose key or IAM grant is
  missing shows "Needs setup", with the steps to add it. Nothing else changes.
- **Payment processors are revenue, not vendors.** Paddle, CashCow, Cardcom,
  Stripe and AppSumo are deliberately not listed.
- **Not customer quotas.** A workspace's signature, storage, AI or SMS quota
  is a different feature. This page is about Formy's own accounts with its
  vendors.

## What is monitored

| Vendor | Used for | How it is read | Needs |
| --- | --- | --- | --- |
| OpenAI | Every AI feature | Spend: organization Costs API (`GET /v1/organization/costs`) with an admin key, else Formy's AI usage log (`ai_usage_events`). Hard spend limit: `GET /v1/organization/spend_limit`. Balance: no API, so it is recorded on the page and the spend since is subtracted. Out of credit: the provider probe (`ai:probe-provider`, every 5 min). | `OPEN_AI_API_KEY`; optional `OPENAI_ADMIN_API_KEY` |
| AWS | Hosting, database, storage, CDN, email | Cost Explorer `GetCostAndUsage` (month to date by service) and `GetCostForecast`, filtered by Formy's cost-allocation tags `Project=formy` (main stack) and `Project=formy-evidence` (evidence plane): the account is shared with other products. Asked at most every 12 hours, twice a day ($0.01 a request). | IAM `ce:GetCostAndUsage`, `ce:GetCostForecast`; Cost Explorer enabled |
| Amazon SES | Every email | SESv2 `GetAccount`: 24-hour quota, sent in the last 24 hours, sending enabled, enforcement status, sandbox | IAM `ses:GetAccount` |
| Micropay | SMS | `scheduleSms.php` with `act=credit` (prepaid SMS balance). Burn and runway come from the balance history. The last `insufficient_credit` send is shown. | `MICROPAY_API_TOKEN` |
| Meta WhatsApp | WhatsApp messages | Phone number `whatsapp_business_manager_messaging_limit`, `quality_rating`, `health_status`; WABA `pricing_analytics` (daily cost). Error 131042 on a send in the last 24 hours means a payment-method problem. | `META_WHATSAPP_ACCESS_TOKEN`, `META_WHATSAPP_WABA_ID`, `META_WHATSAPP_PHONE_NUMBER_ID` |
| IPinfo | Visitor location in analytics | `GET https://ipinfo.io/me`: requests this month against the plan limit | `IPINFO_TOKEN` |
| Unsplash | Stock photos | `X-Ratelimit-Limit` / `X-Ratelimit-Remaining` headers (per hour) | `UNSPLASH_ACCESS_KEY` |
| Sentry | Error tracking | `stats_v2`: errors accepted this month, and errors rate limited in the last 24 hours with the reason (a quota drop is critical) | `SENTRY_COSTS_AUTH_TOKEN` (org:read) |
| Google Cloud | Sign-in, Drive picker, Sheets, reCAPTCHA | Links only: Formy holds no credential that can read Google billing | — |
| Twilio, GREEN-API, Postmark, Mailgun | Supported, not used in production | Twilio balance (`Balance.json`) when configured. The others are links only. | their keys |

Vendors this deployment does not use are listed under "Not used by this
deployment" and are never asked.

## Statuses and thresholds

| Status | Means |
| --- | --- |
| Top up now (critical) | Balance at or below zero, under the critical floor, or under `runway_critical_days`; quota at or above `quota_critical_percent`; month-to-date spend over the monthly budget; or a vendor signal (out of credit, SES shut down, WhatsApp blocked, a Sentry quota drop) |
| Low | Under the low floor or `runway_low_days`; quota at or above `quota_low_percent`; month-end forecast over the budget; or a warning signal (SES probation or sandbox, WhatsApp quality red) |
| Check failing | The vendor rejected the key, timed out, or answered something unreadable |
| Needs setup | A key or IAM grant is missing, or (OpenAI) no balance has been recorded yet |

Defaults are in `api/config/costs.php`: runway 14 days low and 5 days
critical, quotas 80% low and 95% critical. Each prepaid vendor has its own
balance floors (OpenAI $25 and $5, Micropay 500 and 100 SMS), and the postpaid
vendors have monthly budgets (AWS $250, the same as the Terraform budget;
WhatsApp $50). Change any of them per vendor from the page ("Thresholds"). An
empty field goes back to the default. Every change is audited.

Burn per day is the vendor's own daily spend where it reports one. Otherwise it
is the average drop in balance over the last 7 days of snapshots, with any
rise (a top-up) skipped. Runway is balance ÷ burn.

## Alerts

`formy:api-costs-check` runs hourly at :17 from the scheduler. It checks every
vendor that is due, keeps the snapshots (120 days), and raises an admin alert of
type `costs.provider`. That alert lands on `/admin/alerts`, is emailed to
`ADMIN_EMAILS` (or `FORMY_MODERATION_EMAIL`), and posts to Slack. An alert is
sent when a vendor:

- turns low, critical or failing (failing only after 2 checks in a row);
- gets worse than the last alert;
- is still critical 24 hours after the last alert (a daily reminder);
- is fine again after an alert (a "back to normal" note).

The state is kept per vendor in `api_cost_providers.alert_status`, so a vendor
that stays low raises no further alerts. Each alert names the numbers and links
straight to the vendor's top-up page and to `/admin/costs`.

Run it by hand with `php artisan formy:api-costs-check`. Add `--force` to ask
every vendor now, even one checked recently (Cost Explorer still waits its twelve
hours), or `--provider=micropay` to check one.

## The page

- Loading the page re-asks only vendors whose last check is older than 15
  minutes. "Refresh now" re-asks every vendor and can be used once a minute.
- **OpenAI balance.** Read the credit balance on the billing page and press
  "Record balance / top-up" → "The balance right now". After a top-up, record
  it as "A top-up I just made": the amount is added to what is estimated to
  remain.
- The Costs tab shows how many vendors need attention: red when any is
  critical, amber otherwise. The overview shows a banner when any vendor is
  critical.

## Owner setup (one time)

1. **AWS Cost Explorer.** Sign in as the root user or a billing admin. Open
   Billing and Cost Management → Cost Explorer → Launch Cost Explorer (it cannot
   be enabled through the API). Then go to Billing → Cost allocation tags and
   make sure the user-defined tag `Project` is Active (it carries `formy` and
   `formy-evidence`). Data appears within 24
   hours. The IAM grant is in `infra/terraform/ecs.tf`
   (`task_app_cost_monitor`) and is applied by the deploy.
2. **OpenAI admin key** (optional; gives billed spend and the spend limit). An
   organization owner creates it at platform.openai.com → Settings →
   Organization → Admin keys → Create. It needs read access to usage and
   costs. Then run `python3 scripts/secrets/app_secret.py set
   OPENAI_ADMIN_API_KEY` and deploy. Until then, spend is Formy's own estimate.
3. **Sentry token.** In Sentry (organization `codepal-lv`), create an Internal
   Integration: Settings → Developer Settings → Custom Integrations → Create
   New Integration → Internal Integration, with Organization: Read. Then run
   `python3 scripts/secrets/app_secret.py set SENTRY_COSTS_AUTH_TOKEN` and
   deploy.
4. **OpenAI balance.** Record it once on the page, as described above.

Both optional keys are wired by presence. `deploy-prod.yml` checks which ones
`formy/prod/app` holds and passes only those to the tasks
(`cost_monitor_secret_keys`), so a deploy without them behaves exactly as
before.

## Switches

| Setting | Default | Effect |
| --- | --- | --- |
| `FORMY_COSTS_MONITOR_ENABLED` | `true` | Turns the checks and alerts off. |
| `FORMY_COSTS_AWS_ENABLED` | `true` in production | AWS Cost Explorer checks |
| `FORMY_COSTS_AWS_COST_TAG` | `Project=formy,formy-evidence` | Cost Explorer filter, `Key=value[,value]`; empty reads the whole account, which other products share |
| `FORMY_COSTS_AWS_MONTHLY_BUDGET_USD` | `250` | Default AWS budget |
| `FORMY_COSTS_META_WHATSAPP_MONTHLY_BUDGET_USD` | `50` | Default WhatsApp budget |
| `SENTRY_COSTS_ORGANIZATION` | `codepal-lv` | Sentry organization slug |

## Adding a vendor

Add an entry to `providers` in `api/config/costs.php`: name, billing model,
unit, the env var it needs, the links and any thresholds. Then add an adapter
in `api/app/Service/Costs/Providers/`. The adapter puts its calls on the shared
pool in `request()` and parses them in `parse()`, and on failure it returns a
`CheckFailed` with a short code. Use only the vendor's documented balance,
quota or usage API. A vendor with no such API uses `ManualOnly`. Add the
vendor's purpose to `admin.backoffice.costs.providers.*` in `client/i18n/lang/`
(he and en), and add a test with the vendor's documented response to
`api/tests/Feature/Costs/CostProvidersTest.php`.
