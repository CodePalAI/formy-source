---
title: Authoring navigation audit
description: A content-minimized, authorized route contract for first-party authoring navigation.
---

# Authoring navigation audit

The browser and API use the `authoring-v1` contract to retain a finite set of
authoring page visits without retaining private form URLs, titles, searches,
answers or preview data. The default `/forms/` exclusion remains in place.
Unknown routes and legacy payloads do not receive an authoring exception.

This is first-party operational auditing, not a replacement for consented vendor
analytics. Existing editor events already reach PostHog through the product
analytics adapter. Missing first-party audit rows do not establish that no vendor
event occurred. This change neither adds vendor events nor changes vendor
consent, identity, capture settings or retention.

The admin user's **Website journey** tab uses a separate structured collection
contract for active time and safe clicks. It does not reinterpret these legacy
duration samples, join anonymous audit visitor IDs to accounts, or add replay
blobs/heartbeats to `admin_audit_logs`. Its optional public-form/signing coverage
requires its own authorized write context and does not relax this endpoint's
respondent exclusion. The form editor remains excluded from DOM replay.

## Route contract

Both the route name and exact path must match. A new child route requires explicit
review and additions to the client map, API policy and shared fixture.

| Route name | Retained path | Required access |
| --- | --- | --- |
| `forms-create` | `/forms/create` | Authenticated nonstaff user |
| `forms-create-guest` | `/forms/create/guest` | Guest or authenticated nonstaff user |
| `forms-slug-edit` | `/forms/[form]/edit` | Existing form, workspace membership, `update` policy |
| `forms-slug-show` | `/forms/[form]/show` | Existing form, workspace membership, `view` policy |
| `forms-slug-show-submissions` | `/forms/[form]/show/submissions` | Same `view` policy; no response content |
| `forms-slug-show-summary` | `/forms/[form]/show/summary` | Same `view` policy |
| `forms-slug-show-stats` | `/forms/[form]/show/stats` | Same `view` policy |
| `forms-slug-show-share` | `/forms/[form]/show/share` | Same `view` policy; not publication proof |
| `forms-slug-show-integrations` | `/forms/[form]/show/integrations` | Existing form, workspace membership, `manageIntegrations` policy |

The only admitted event is `navigation.page_view`, with properties
`audit_contract: authoring-v1`, the route name, and `phase: enter` or `phase: exit`.
The client sends canonical relative `url` and `path` values, not an absolute URL
or real slug. Form-specific requests send a numeric `target_id` solely so the API
can authorize access. The API does not retain that ID or attach a form target.
It reads only the form ID and workspace ID, then uses the existing form policies.

The API rebuilds metadata rather than retaining a filtered copy of the caller's
property bag. Stored authoring metadata is limited to the canonical path, those
three properties and `reported_by: client`. Duration and the existing visitor and
actor context remain available. Titles, locale, viewport, arbitrary properties,
queries and referrers are not retained for these events. Form referrers are also
suppressed when the next tracked page is an ordinary page such as pricing.

**Content-minimized does not mean anonymous.** The existing audit logger still
handles actor identity, browser/IP context and its existing access controls.
This contract does not claim legal compliance or change the separate metadata
of server-observed lifecycle events.

## Readiness, identity and exclusions

The client waits for page readiness and a matching, successful, idle,
non-invalidated private form query. It does not create another query observer,
make a telemetry-driven form request or inspect mutable preview content.
Nuxt's page-loading completion hook also handles the reused create/edit page.
An account or privilege change invalidates the client's reliance on cached
private success until the existing page query updates successfully again.

Mount, router and query-cache callbacks produce one entry per actual path visit.
Changing only query parameters, autosaving or refreshing the same actor/token
does not produce another authoring entry or a search event. Returning to a page
is a new visit. Different forms produce separate visits with the same canonical
path; their slugs are not exported. Exits are duration samples, not new entries.
Count `phase: enter` for entry totals.

Authoring requests use bearer-authenticated `fetch` with `keepalive` and
`referrerPolicy: no-referrer`, including exits. They do not fall back to an
unauthenticated beacon. A guest can report only generic guest creation. Admin,
moderator, template-editor, blocked and impersonated authoring traffic is excluded.
The independent `template_editor` privilege is excluded even without admin or
moderator privileges, and changes to it invalidate private-cache readiness.
Both existing
JWT impersonation claims remain protected; the existing middleware may reject
one with 403 before the opaque audit response. Blocked-account middleware also
retains its existing 403 response.

Public respondents, custom-domain respondent route names, embedded contexts,
unknown form children, unsuccessful private loads, raw URLs and older clients
without the contract remain excluded. The server rechecks ownership and policy;
a client assertion is not authorization. Operator exclusions in addition to the
default `/forms/` rule remain effective. An additional raw form-prefix exclusion
conservatively disables all form-specific authoring events: canonical input
cannot prove which private slug matched that exclusion. Use canonical
`/forms/[form]/...` prefixes when you intend to exclude only a route class.
A 202 response intentionally does not tell the caller whether the event was retained.

## Credential-bearing navigation

Signing navigation retains `/signing/[redacted]`, never the invitation token.
The emitter redacts URLs, paths and referrers, including the browser URL fallback
used by exit events. Credential-bearing pages use `fetch` with `keepalive` and
`referrerPolicy: no-referrer` even when unloading: a beacon cannot suppress a
same-origin HTTP Referer. Ordinary public guest navigation can still use beacons.
Canonical relative authoring, template and checkout paths remain unchanged.

The API independently redacts signing and bulk-invitation endpoint URLs and
referrers, retaining nonsecret suffixes such as `/submit`. A navigation row is
not proof of a completed participant action. These protections apply to new
events; they do not inspect or rewrite historical audit rows or establish that
past records contained no credentials.

## Interpreting outcomes

`/forms/create` opens a creation chooser; it does not prove the editor mounted.
An edit entry means a successful authorized private load, not a saved change.
A share-page entry means navigation, not successful publication, recipient
completion, payment or consent.

Use a deployment-date marker and count new contract entries separately from
historical audit data. Do not backfill missing events as abandonments or merge
PostHog events into this series without reconciling their distinct semantics.
Browser visitor IDs are not sessions, and the client-reported events are not
server-confirmed business outcomes.

The primary business outcome is a mature D7 signup cohort's first
server-confirmed published form, segmented by the existing acquisition evidence
where available. Navigation is diagnostic supporting evidence. Review comparable
windows at 14 and 28 days and follow D30 retention/payment cohorts when mature.
Do not divide independently scoped GSC clicks by account signups or attribute a
person to a GSC query. Publication does not prove a respondent completed a form.
Completed invoices with positive original totals do not establish captured cash,
settlement or retained revenue. This instrumentation establishes no uplift.

## Validation and isolated browser journey

The shared fixture is `client/test/fixtures/audit-authoring-routes.json`.
Client route and tracker tests cover canonicalization, private-query readiness,
account switches, duplicate callbacks, referrers, iframe exclusion and transport.
API endpoint tests cover authorization, payload minimization, legacy clients,
staff/impersonation, custom exclusions and rollback flags.

The browser spec is `client/test/e2e/audit-authoring.spec.ts`. Run it only against
an explicitly assigned, disposable loopback stack, with audit logging enabled,
the seeded local admin, synthetic-only mail and no live captcha or vendor
configuration. The spec blocks nonlocal browser network requests. Set both
`PLAYWRIGHT_BASE_URL` and `PLAYWRIGHT_API_BASE_URL` to the assigned URLs and
`PLAYWRIGHT_NO_WEB_SERVER=1` before using the existing Playwright runner.
Do not use a shared/default stack or production.

The journey registers a fresh ordinary user through the UI, saves an unverified
draft, uses the local admin endpoint solely to verify that synthetic account,
logs in normally through the UI, edits and publishes through the real editor,
and inspects actual persisted audit rows using the local admin API. It expects
one create entry, two intentional edit visits and one share entry, not duplicated
callbacks. It also exercises respondent and iframe exclusions and synthetic
private-content sentinels.

Login and registration controls remain disabled until their Vue setup is ready;
native recovery and terms links remain available. The journey waits for the
form's `aria-busy="false"` state and real API responses, not a fixed delay.
`client/test/e2e/auth-hydration.spec.ts` deliberately holds JavaScript on desktop
and mobile to exercise early typing and submission, then releases it and checks
normal API submission. Run that companion spec against the same assigned stack.
Before this readiness gate, early interaction could submit a native POST to the
UI route and discard entered values without reaching the auth API.

Admin verification is fixture setup, **not evidence of verification-email
delivery**. The test does not submit a response, complete a recipient journey,
contact an external vendor or charge money. Keep generated credentials, traces
and local data out of commits. The stack owner disposes of its synthetic data.

## Rollout and rollback

Deploy the API policy before or with the client. Old clients remain excluded;
an old API safely drops the new canonical events until its policy is deployed.
Record the actual joint deployment date as the measurement boundary.

Set `AUDIT_AUTHORING_NAVIGATION_ENABLED=false` and rebuild the normal Laravel
configuration cache to stop retaining the exception without disabling ordinary
audit navigation. The global audit, tracking, category and sampling settings
remain authoritative. The flag stops retention, not outgoing browser requests.
To roll back client emission as well, revert the client contract change or use
the existing client-wide audit switch, understanding that the latter also stops
ordinary client audit events. A rollback does not delete existing rows.

## Primary references

Reviewed on September 5, 2026:

- [PostHog identity guidance](https://posthog.com/docs/product-analytics/identify)
- [PostHog JavaScript configuration](https://posthog.com/docs/libraries/js)
- [PostHog privacy guidance](https://posthog.com/docs/privacy)
- [PostHog data collection](https://posthog.com/docs/privacy/data-collection)
- [Search Console and Analytics measurement differences](https://developers.google.com/search/docs/monitor-debug/google-analytics-search-console)
- [Fillout creation](https://www.fillout.com/help/make-a-form) and [sharing](https://www.fillout.com/help/sharing)
- [Jotform's public creation workflow](https://www.jotform.com/help/2-how-to-create-your-first-web-form/)

Competitor public documentation supports separating creation, publishing and
sharing concepts. It does not establish Formy conversion rates, competitor
rankings, a required vendor or a legal basis for collecting private content.
