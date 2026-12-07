# Respondent data privacy: the factual answer

A customer asked, in Hebrew:

> אני צריך לדעת לגבי הפריטיות של המידע שממלאים בשאלון.
> *I need to know about the privacy of the data people fill into the questionnaire.*

This document is the answer, and the evidence for every part of it. It exists
because the answer was previously scattered across a privacy policy and a
features page that both overstated what Formy does — see
`scripts/check-commercial-claims.sh` for the claims that were removed and the
guard that keeps them out.

Support may send the Hebrew section at the end as-is. Everything above it is
the reasoning, so that nobody has to take the reply on trust.

## Who is responsible for what

Formy is the **processor**. The form owner is the **controller**: they decide
what to ask, who receives the answers, how long to keep them, and whether to
run their own measurement tools. Most of what a respondent is worried about is
therefore configured per form by the owner, not fixed by Formy.

This matters for the reply. "Is my data private on Formy" has a Formy half
(hosting, encryption, access, subprocessors) and an owner half (fields,
integrations, retention, tracking). Answering only the first half is what made
the previous pages misleading.

## Where the data is

| Question | Answer | Evidence |
| --- | --- | --- |
| Where are answers stored? | AWS, region `us-east-1`, United States | `infra/terraform/variables.tf#region`, `.github/workflows/deploy-prod.yml#env` |
| Can a customer choose a region? | No. Single region, all plans. No EU or Israeli residency option. | No `.tfvars` override exists anywhere in `infra/` |
| Is anything stored in Israel? | **No.** A separate evidence service for the new protected signing runs in AWS `il-central-1` (Israel), with its own WAF (`infra/evidence-plane/README.md`). Production is connected to it through repository variables, but the feature is off for every workspace, so no form data is sent to it or stored there. | `api/config/evidence.php#enabled`, `infra/terraform/variables.tf#evidence_plane_role_arns`, `.github/workflows/deploy-prod.yml#evidence_plane` |
| Encrypted between the browser and Formy? | TLS 1.2 and 1.3 only, HTTP redirects to HTTPS. TLS ends at the load balancer; behind it, inside the VPC, the app, Redis and Postgres hops are not all encrypted (policy §5, "Behind the load balancer") | `infra/terraform/alb.tf#aws_lb_listener.https`, `docs/security/information-security-policy.md` §5 |
| Encrypted at rest? | Yes — RDS `storage_encrypted`, S3 with SSE-S3 | `infra/terraform/rds.tf#aws_db_instance.this`, policy §5 |
| Field-level or end-to-end encryption? | **No.** Answers are readable by the application. | No client-side encryption exists in `client/` |
| Backups? | Automated, 7-day retention, inheriting RDS encryption | `infra/terraform/rds.tf#aws_db_instance.this` |

The region is the single most important fact for an Israeli customer with a
localisation requirement, and it is the one the old pages obscured. Lead with
it rather than letting them discover it later.

Once the evidence service is switched on for a workspace, a sealed copy of each
of that workspace's protected signing requests is also stored in Israel: the
approved answers and files, the signed PDF and the evidence record. Everything
else stays in `us-east-1`. Rewrite the rows above, the WAF gap and the Hebrew
reply before that happens, not after.

## Who can see the answers

| Who | Access | Evidence |
| --- | --- | --- |
| Workspace members | Per workspace, by role: admin, user, readonly | `client/components/workspaces/settings/Members.vue#roleOptions` |
| Formy staff, normal case | Form and submission **counts**, not answer content | `api/app/Http/Controllers/Admin/Backoffice/FormController.php#index`, `api/app/Http/Resources/Admin/Backoffice/FormSummaryResource.php#toArray` |
| Formy staff, impersonation | Support can sign into an account and read submissions. Starting the session is audit-logged, and so is each read or export of answers. | `api/app/Http/Controllers/Admin/ImpersonationController.php#impersonate`, `api/app/Http/Middleware/ImpersonationMiddleware.php#LOG_ROUTES` |
| Production servers | No SSH, no bastion, no `enable_execute_command` — there is no shell to log into | `docs/security/information-security-policy.md` §3 |

Do not claim staff cannot see submissions. Be precise about impersonation,
because there are two different levels of it:

- **Starting** impersonation is always written to the admin audit log, with the
  impersonated user's email and id (`AdminController::log('Impersonation started', …)`).
- **Reading answers** under impersonation emits an `[admin_action] Impersonator
  action` line naming the route, the form, the impersonator and the impersonated
  account. This covers opening a single submission, listing all of a form's
  submissions, downloading an attachment, downloading a generated PDF, and bulk
  export (`api/app/Http/Middleware/ImpersonationMiddleware.php#LOG_ROUTES`).
  The line deliberately records *that* answers were read, never the answers
  themselves: only form-write routes can log a request body
  (`api/app/Http/Middleware/ImpersonationMiddleware.php#LOG_PAYLOAD_ROUTES`).
- Both impersonation claims are logged. A **moderator** gets `impersonating`, a
  **full admin** gets `admin_impersonating`; the middleware handles both.
- A **moderator** is additionally restricted to an allowlist of routes. A **full
  admin** is not, deliberately: an admin already holds the same reach directly
  through the admin API, so the allowlist would remove no capability. What an
  admin cannot escape is the log line above.
- Admins cannot impersonate other admins.

So the truthful sentence is "support can access your account to help you, and
every time support opens or exports your answers we record it." Two limits keep
this short of a full guarantee, and both are being addressed:

- These lines go to the **application log**, which is retained on the ordinary
  log schedule rather than as a durable, tamper-evident audit trail.
- The log is **not customer-visible**. A customer cannot review or export it
  today (see the gap list below). The staff audit API remains admin-only
  (`api/app/Http/Controllers/Admin/Backoffice/AuditLogController.php#__construct`).

## Who else receives the answers

Two separate groups, and the difference matters to a respondent.

**Formy's own processors** — always in the path:
AWS (hosting, storage, and SES for mail), Sentry (error monitoring), Google
Workspace (Formy's mail), hCaptcha or reCAPTCHA (only where the owner enabled
it; receives the respondent's IP), ipinfo (only where the owner enabled IP
collection; it receives a visitor's IP to look up the country for the form's
view statistics). Formy's own subscriptions are sold by Paddle as Merchant of
Record (`api/config/cashier.php`, `PADDLE_SANDBOX=false` in
`infra/terraform/service_common.tf`); Paddle receives the account holder's
billing details and never a form or an answer. Stripe is not in the path: it is
only the in-form payment block, which is off in production (`payments.enabled`
false, read from `/api/content/feature-flags` on 2026-10-17).

**Formy's SMS provider, when the owner uses SMS** — Micropay
(`api/app/Services/Messaging/Drivers/MicropayProvider.php`) carries signing
invitations and reminders, signers' verification codes, bulk-send invitations,
CashCow order invitations and SMS notifications of a new response, on paid
plans. It receives the recipient's number and the message text; a notification's
text includes whatever answers the owner put in it. Formy's delivery records keep
only the last two digits of the number and a keyed hash (`DeliveryLedger::begin`).

**Integrations the form owner connects** — entirely the owner's choice, and the
answers leave Formy's boundary when one is active:
Google Sheets, Google Drive, Slack, Discord, Telegram, Zapier, Make, n8n,
Activepieces, Albato, Pabbly, Morning (חשבונית ירוקה), generic webhooks, and
email notifications. The live list is `client/data/forms/integrations.json`,
and a form's own connections are visible to its owner on the integrations
screen.

A respondent asking "who sees this" cannot be answered generically, because the
honest answer depends on which integrations that specific form has.

A public form's address can also carry answers, in its query string: a prefill
or bulk-send link puts them there. Formy's API request log keeps only the origin
and path of the page that made a request (`docker/nginx.prod.conf`,
`combined_referer_path`), and so do the API's own error reports
(`SentryUrlScrubber`), which also never include a request body, so a failed
submission does not send its answers to Sentry (`max_request_body_size` in
`api/config/sentry.php`). Error reports from the browser and from the page
server, and the audit trail's record of the page, replace those values with
`[redacted]` (`client/lib/privacy/scrub-credential-urls.js`, used by
`client/sentry.client.config.ts` and `client/sentry.server.config.ts`, and
`RequestContext::redactUrl`); they keep the campaign and routing keys (`utm_*`,
`ref`, `template`, `embed`, `iframe`).

The API's error reports and its stack traces in the server log also leave out
the values passed to each function on the stack, where an answer, an ID number,
a signature image or a password would otherwise ride along. PHP records no
argument values in exception traces (`zend.exception_ignore_args = On`, set for
every API, queue and scheduler process by `docker/php-fpm-entrypoint`; a one-off
`aws ecs run-task` command skips that script, so each one-off command must pass
`-d zend.exception_ignore_args=On` itself, as `docs/pdf-image-repair-runbook.md`
and `infra/prod-readonly/run.sh` do; `formy:repair-pdf-images` also sets it when
it starts), and
`SentryUrlScrubber` empties every frame's variables before an event leaves. A
report keeps each frame's file, line and function.

Browser error reports carry no IP address: the SDK sends none
(`sendDefaultPii` is off) and every event tells Sentry not to infer one
(`infer_ip: 'never'`, `client/lib/sentry/noIpAddress.js`). Without that, Sentry
recorded the address the `/_e` tunnel connects from, Formy's own NAT gateway, as
every visitor's IP. A respondent, or anyone else without an account, is instead
identified by a random `anon:<uuid>` that lives in that tab's sessionStorage and
ends with it (`client/lib/sentry/anonymousVisitor.js`); nothing about the
device or network goes into it. A signed-in owner is identified by their account
id only (`client/lib/sentry/userContext.js`).

Two owner decisions back this (Tomer Gal, 2026-11-01). First, the Sentry
project `formy-php` has "Prevent Storing of IP Addresses" on
(`scrubIPAddresses`, set 2026-11-01 09:45 UTC; the organisation-level setting is
unchanged). Sentry therefore removes IP addresses from every new event the
project stores: from the API and page server too, and from browser bundles that
predate the code above. Second, the visit id is set without waiting for the
cookie banner: it is anonymous, lasts one visit and is used only for error
monitoring.

## Owner tracking scripts

A form owner can attach their own Google Analytics, Meta Pixel or Google Tag
Manager to a public form. Until recently those scripts loaded as soon as the
page rendered — Meta Pixel fired `PageView` before the respondent had read a
word. They are now gated on the respondent's explicit consent, asked once per
form, naming the actual tool, and refused entirely inside an embed.

Evidence: `client/lib/privacy/form-tracking-consent.js`,
`client/components/open/forms/FormAnalyticsScript.vue`, with the behaviour
pinned by `client/test/nuxt/form-analytics-consent.spec.ts`.

Formy's own analytics (PostHog, Clarity, Amplitude, GA4, FeatureBase) run on
Formy's marketing and dashboard pages behind the cookie banner, and are
deliberately **not** loaded on public form pages.

The separate first-party website-journey feature can retain minimal public-form
and signing-page navigation when its respondent-coverage policy is enabled.
The existing successful page load supplies a short-lived write-only context;
the journey service rechecks the form's protected status. This is not permission
to collect answers, signatures, live signing URLs, respondent email or IP.
Protected questionnaires and embeds remain excluded. Page identity and active
time can be associated with a Formy account only through that browser's later
authenticated account context, never by matching a respondent's submitted email.
Enabling protected mode or password protection irreversibly revokes the form's
earlier journey history and write proofs, including in-flight old-version writes.
Switching back does not restore that history; daily pruning deletes revoked rows.

Its optional local replay does not record respondent forms, signing documents,
the editor or private dashboard content. Marketing-page replay is masked,
performance-bounded and off by default. This feature is operational first-party
collection, separate from the consent for an owner's advertising scripts; that
distinction alone is not a legal basis for deploying it. Review the actual
disclosure and processing basis before enabling additional coverage.

## What the owner controls per form

- **IP address collection** — off unless enabled (`enable_ip_tracking`, Basic and up).
- **Partial submissions** — whether answers are stored before the respondent presses submit (`enable_partial_submissions`).
- **Auto-save** — keeps unsent answers on the respondent's own device, in the browser's localStorage (`client/lib/forms/composables/usePendingSubmission.js`), so a reload does not lose them. On these forms only, when the page's code fails to load, what the respondent had typed into it is kept in that tab's sessionStorage for at most 30 minutes and handed back to the form once it loads (`client/lib/forms/typed-before-load.js`); other forms do not keep it. Neither sends anything to Formy.
- **Masked input** — `secret_input` renders a text field as a password field. It hides typing on the respondent's screen. It does **not** encrypt the value or mask it in the responses view.
- **Retention** — a per-form retention period with automatic deletion (`api/app/Console/Commands/PurgeExpiredFormSubmissions.php`). Deletion is permanent.
- **CAPTCHA** — hCaptcha or reCAPTCHA, per form.

Two things are stored with a response regardless of those toggles, and it is
better to say so than to be found out:

- **Campaign attribution** — first-touch UTM/campaign parameters carried by the
  link the respondent clicked. Ungated by design, written once and never
  overwritten (`api/app/Jobs/Form/StoreFormSubmissionJob.php#storeSubmission`).
- **Signature evidence** — for forms with a signature field, a hash binding the
  exact answers that were signed, for tamper-evidence. Deliberately independent
  of the IP toggle (`api/app/Jobs/Form/StoreFormSubmissionJob.php#storeSubmission`).

Note also that IP collection is double-gated: the form flag *and* the plan
feature must both be on. That decision has exactly one home,
`FormPrivacyPolicy::storesRespondentIp()`
(`api/app/Service/Privacy/FormPrivacyPolicy.php#storesRespondentIp`), and both
callers that need it — the submission row and the audit trail — read it from there.

That single home is not tidiness. The audit trail did not ask the question at
all until it was checked against this document: `AuditLogger` attaches the
current request's context to every row it writes, and for `submission.created`
the current request is the *respondent's*. The result was that the respondent's
IP, device, user agent and session were recorded for every submission to every
form, ignoring the owner's setting, the plan gate and the protected preset
alike — while this file claimed the opposite. The suppression now lives in
`api/app/Observers/Audit/FormSubmissionAuditObserver.php#created` and
`api/app/Service/Audit/AuditLogger.php#snapshot`, and is covered per field by
`api/tests/Feature/Privacy/AuditTrailRespondentIdentityTest.php`, including a
control asserting the IP *is* still recorded when an owner turned collection on
deliberately.

The respondent's own Formy account leaked the same way. The dashboard sends its
sign-in token with every API call, so anyone signed in to Formy who answered
somebody else's form was written into that form's `submission.created` and
`submission.completed` rows by account id, name and email. The protected preset
did not stop it, because the suppression above cleared the request context and
not the actor, and an owner with the activity log saw the respondent's name on
the entry. A response stores no account, and now neither do its audit
rows: the submission job runs a respondent's answer inside `RespondentRequest`
(`api/app/Jobs/Form/StoreFormSubmissionJob.php#handle`), and while that scope is
open `api/app/Service/Audit/AuditLogger.php#resolveActor` takes no actor from
the request. A support session that submits a form while impersonating keeps its
`impersonator_id`, and writes the owner makes, such as replacing an answer,
keep their actor.

Deletion events are deliberately exempt: `submission.deleted` is raised by
whoever removed the row, so its request context describes the actor, which is
the question an audit trail exists to answer.

**Form views.** Each guest view of a public form adds a row to `form_views` for
the owner's statistics: the traffic source, device type, browser and operating
system. The IP itself is not stored, hashed or otherwise. Where
`storesRespondentIp()` allows IP collection, the IP goes to ipinfo for the
visitor's country and only the country is kept; a protected questionnaire's view
is a bare count (`api/app/Http/Controllers/Forms/PublicFormController.php#view`,
`api/app/Service/Forms/Analytics/UserAgentHelper.php#getMetadata`). Earlier
builds stored a SHA-256 of the IP and the date on every view, which nothing
read, and sent the IP to ipinfo whatever the form's settings. `forms:database-cleanup`
folds view rows into daily counts and deletes them every hour, so the stored
hashes are gone within an hour of the fix reaching production.

## Lists the owner keeps for batch fill

Batch fill (מילוי מרוכז) keeps a saved list per form, so the owner can create
one response per row on behalf of the people on it. The rows are personal data
the owner enters deliberately — names, apartment numbers, email addresses,
phone numbers, amounts — and they live where answers live: the same database,
region and encryption at rest.

| Question | Answer | Evidence |
| --- | --- | --- |
| What is stored? | One list per form: the columns (form fields) and up to 1,000 rows of values, plus who saved it and when. A payment card number is refused when the list is saved. The form assistant flags a value that looks like an Israeli ID number; it does not refuse it. | `api/app/Services/BatchFill/BatchFillListService.php`, `api/config/batch_fill.php` |
| Who can see or change it? | Admins and editors of the workspace. Read-only members don't get the tab, and the API refuses them. | `api/app/Http/Controllers/Forms/BatchFillController.php` |
| Is anything sent to the people on the list? | Nobody receives a link. A response created from a row sends what the form already sends for any response — notifications, a copy to an email field, integrations — and the owner sees each of them, with a count and a switch, before confirming the round. SMS to the respondents themselves is never sent, because it needs their own consent. | `api/app/Services/BatchFill/BatchFillConsequences.php`, `api/app/Services/BatchFill/BatchFillMessageKinds.php` |
| When is it deleted? | Whenever the owner deletes the list. Moving a form to the trash keeps its list, so restoring the form restores it. Deleting the form permanently, or deleting the workspace, deletes the list, its rows and its runs by database cascade. Deleting a contact unlinks it from rows; values already copied into the list stay until the owner removes them. | `api/database/migrations/2026_10_18_210000_create_batch_fill_tables.php` |
| What do runs keep? | A row's values stay on a run only until its response exists, because the response is the record. Values of rows that never became a response are dropped 30 days after the run ends, and the run itself, which records which row got which response, is deleted after 400 days. | `api/app/Console/Commands/BatchFill/PruneBatchFillRuns.php` |
| Does a response record who created it? | Yes: `meta.batch_fill` names the run, the row and the workspace member who created it, and the responses table shows it. That is the owner's account, never a respondent's. | `api/app/Services/BatchFill/BatchFillProvenance.php` |

## Employee files (קליטת עובדים, private pilot)

Employee onboarding keeps a new hire's identity paperwork: ID card photos,
bank confirmations, police certificates, pension forms, signed declarations
and the contract terms. It is the most sensitive data Formy holds, so it is
fenced more tightly than form answers. The product is off unless an
administrator of the workspace holds the `employee_onboarding` account flag
(`docs/features/employee-onboarding.mdx`).

| Question | Answer | Evidence |
| --- | --- | --- |
| Where are the files? | On the private employee disk (the default private disk in production, so the same S3 bucket, region and encryption at rest as answers), under a per-workspace, per-file prefix. Nothing is public; a file is reached only through a signed link that expires in ten minutes. | `api/config/employees.php`, `api/app/Service/Employees/EmployeeStorage.php` |
| Who can see them? | Workspace members by product role: managers, coordinators and reviewers open files; viewers see the overview and summaries only, with no identity documents and no downloads. A Formy admin sees nothing in a workspace unless the flag is on; an impersonating moderator is refused, and an impersonating admin is recorded by id. | `api/app/Service/Employees/EmployeesAccess.php`, `api/app/Http/Middleware/EnsureEmployeeOnboardingAccess.php` |
| What does the hire's link open? | One employee file, nothing else (a fix link opens only the one returned item). The token is random (48 characters), stored only as a hash, expires (30 days by default), is revoked when a new one is sent, stops when the file is archived or the flag is turned off, and is rate limited. The portal sends no analytics and no referrer, and is kept out of search engines. | `api/app/Service/Employees/PortalLinks.php`, `api/app/Models/Employees/EmployeePortalLink.php` |
| Is access recorded? | Every view of a document, download, approval, rejection, send, reminder and settings change is written to the file's activity log, with the member (and the impersonator, if any). The log keeps ids, document names and index numbers, counts, states and channels, never the hire's name, ID number, phone, email, answers, uploaded file names or extracted data; the IP is kept only as a keyed hash. | `api/app/Service/Employees/EmployeeAudit.php` |
| Does AI read the documents? | When an OpenAI key is configured, page images are sent to the model to file them and read key data, as with the proposal review, and the call is metered like every other AI call. Without one, or when the model is unsure, keyword rules on the page text file what they can and HR files the rest; nothing waits on the model. | `api/config/employees.php`, `api/app/Service/Employees/Files/AiPageReader.php`, `api/app/Service/Employees/Files/SmartFiler.php` |
| What reaches the hire's phone or inbox? | Only their first name, the organisation's name and the link. A returned item's message is the same; HR's reason is read behind the link. No document, ID number, reason or answer is ever put in an SMS, WhatsApp or email. | `api/config/employees.php`, `api/app/Service/Employees/EmployeeMessenger.php` |
| Is it exposed to assistants (MCP)? | No. The whole product is excluded from the MCP operation inventory. | `api/resources/mcp/operations/excluded.php` |
| When is it deleted? | Archiving a file stops its link and keeps its documents. Deleting the workspace deletes every file by database cascade; the stored files are removed with it. The sample set and its files are removed in one click. | `api/database/migrations/2026_10_30_100000_create_employee_onboarding_tables.php` |

## What the plan changes, and what it does not

Support gets asked "is this a paid feature" immediately after "is my data
private", and answering the second without the first invites a follow-up. The
distinction is also the more flattering one for the cheaper tiers, so there is
no reason to be coy about it.

**Ungated — every plan, including free:**

| Protection | Evidence |
| --- | --- |
| TLS 1.2+ between the browser and Formy, encryption at rest | `infra/terraform/alb.tf#aws_lb_listener.https`, `infra/terraform/rds.tf#aws_db_instance.this` |
| Measurement scripts load only after the respondent consents | `client/lib/privacy/form-tracking-consent.js` — no plan check exists in the file |
| Retention window with automatic deletion | `SubmissionRetentionService`, no plan feature declared |
| Bot protection, permanent deletion of a response | — |
| Audit log of staff impersonation and of each answer read | `api/app/Http/Middleware/ImpersonationMiddleware.php#LOG_ROUTES` |

**Plan-dependent:**

| Capability | From |
| --- | --- |
| Hidden/secret input field | Lite |
| Collecting respondent IP | Basic |
| Saving partial submissions | Basic |
| `שאלון מוגן` preset | Basic |
| Custom outbound SMTP | Pro |

**Available from Basic: the `שאלון מוגן` preset.** One switch on the form's
privacy tab that suppresses several collection channels at once. What it stops:

| Channel | Effect while the preset is on |
| --- | --- |
| Respondent IP address | Not collected |
| Partial submissions and autosave | Not stored |
| Email, Slack, Discord and Telegram notification content | Announces arrival without the response, and without the PDF |
| Past-answer suggestions | Not offered |
| Measurement scripts (GA / Meta / GTM) | Not loaded, even where consent was given |
| UTM / referrer attribution | Discarded on receipt |

Every row is enforced from one place, `api/app/Service/Privacy/FormPrivacyPolicy.php`.
The notification-content pins live in
`api/app/Service/Privacy/FormPrivacyPolicy.php#MASKED_INTEGRATION_SETTINGS`;
integration handlers apply the mask through
`api/app/Integrations/Handlers/AbstractIntegrationHandler.php#__construct`.
Each channel has a test named for it in
`api/tests/Feature/Privacy/ProtectedQuestionnaireTest.php`. The plan gate lives in
`api/config/plans.php` and the admission rules in `api/app/Http/Requests/UserFormRequest.php`.

What it does **not** stop, and what support must say when asked:
- **Forwarding integrations keep sending the response.** Google Sheets, Drive,
  webhooks, Zapier, Make, n8n and the rest never consult those flags. Only the
  four notification handlers above read them. The form's privacy tab names the
  owner's own connected forwarding integrations before they activate it.
- **Signature evidence.** On a form with a digital signature, the signature's IP
  and user agent are still recorded. They are deliberately independent of the IP
  toggle, because without them the signature cannot be defended.
- **Our own access.** The preset changes what is collected, not who can reach
  what was. See the end-to-end encryption gap below.
- **Responses already collected.** It applies going forward.

Two properties worth stating to a hesitant customer. It is **reversible**: the
owner's real settings are masked on read rather than overwritten, and stripped
from incoming updates while it is on, so turning it off restores exactly what
they had. And it **cannot be activated without a retention decision** — either an
automatic deletion window, or a written justification and a named owner for the
data.

The counter-intuitive consequence is worth stating out loud to a
privacy-sensitive customer on a cheap plan: because `ip_tracking` and
`partial_submissions` are `false` below Basic and the IP path is double-gated,
**a free or lite form cannot collect IP addresses or partial answers at all.**
That is not a setting an administrator might have left on by accident — it is
not reachable. On those tiers the honest answer to "what do you collect about
the person filling this in" is narrower than on a paid one.

This also bounds what the `שאלון מוגן` preset can be sold as. On Basic and above
it suppresses the channels listed earlier; two of them (IP, partial submissions)
are already unreachable on free and lite, so the preset's marginal value there
would be the remainder — which is part of why it is gated at Basic rather than
offered as a free upsell hook. Turning the preset **off** is not gated on either
side, so a workspace that downgrades is never stranded in a mode it cannot leave.

## Known gaps — state these rather than wait to be asked

- **No independent penetration test.** The quarterly scan is a self-assessment built from free tooling (`docs/security/information-security-policy.md` §13).
- **Customer-facing activity log: limited, and off by default.** A workspace admin
  can now read an activity log at Settings → יומן פעילות, served by
  `api/app/Http/Controllers/Audit/WorkspaceActivityLogController.php#index`. Three
  limits are load-bearing and should be stated rather than discovered:
  it is granted per account by the `activity_log` feature flag (no plan tier
  enables it during rollout, so most customers do not have it; see
  `api/config/plans.php#tiers`); it covers form,
  submission, integration and workspace events only; and it is **not** a record
  of who *read* answers — support reads go to the application log and
  impersonation rows carry no `workspace_id`, so neither can be scoped to one
  customer. Export is not available yet. Do not call it an access log.
  Staff activity that is visible is labelled as staff rather than naming an
  employee (`api/app/Http/Resources/Workspace/ActivityLogResource.php#actorPayload`).
  A respondent is never named, even one signed in to Formy: their submission
  rows carry no account.
- **No region selection**, on any plan.
- **No field-level or end-to-end encryption.**
- **No signed DPA document** exists in this repository. Do not promise one without checking with whoever would sign it.
- **No WAF in front of the application**, and no per-request or network-flow logging (§13). Only the evidence service above has a WAF, and it protects nothing else.

## Ready-to-send Hebrew reply

Written at roughly CEFR B2: short sentences, no unexplained jargon, every
technical term glossed. Send it as-is. It states what is missing as plainly as
what exists, because a privacy answer that only lists strengths is the kind that
gets contradicted later.

**Subject:** פרטיות המידע בשאלון — תשובה מלאה

> שלום,
>
> תודה על השאלה. היא חשובה, ואני עונה עליה בפירוט. אני כותב גם מה יש לנו וגם
> מה **אין** לנו, כדי שתוכלו להחליט על בסיס מידע מלא.
>
> **1. איפה המידע נשמר**
> התגובות והקבצים נשמרים בשרתי AWS בארצות הברית (אזור us-east-1). Formy פועלת
> מאזור אחד בלבד. **אי אפשר לבחור אזור אחר** — לא באירופה ולא בישראל, בשום
> מסלול. אם יש לכם דרישה רגולטורית לאחסן מידע בישראל, חשוב שתדעו זאת מראש.
> אשמח לדבר על כך אם זה תנאי הכרחי עבורכם.
>
> **2. הצפנה**
> התעבורה בין הדפדפן ל-Formy מוצפנת (TLS 1.2 ומעלה), והמידע מוצפן גם באחסון. יש גיבויים
> אוטומטיים שנשמרים 7 ימים.
> חשוב שתדעו: **אין הצפנת קצה-לקצה.** כלומר, מבחינה טכנית המערכת שלנו יכולה
> לקרוא את תוכן התגובות. הצפנה שרק הלקוח מחזיק את המפתח אליה — אנחנו לא
> מציעים כרגע.
>
> **3. מי רואה את התגובות**
> אתם, ומי שהזמנתם לסביבת העבודה — לפי ההרשאה שנתתם לו (מנהל, משתמש, או צפייה
> בלבד).
> מצוות Formy: בשוטף אנחנו רואים רק מספרים (כמה תגובות התקבלו), לא תוכן. אם
> תפנו לתמיכה ותצטרכו עזרה בתקלה, איש צוות מורשה יכול להתחבר לחשבון שלכם ואז
> הוא רואה את מה שאתם רואים, כולל תוכן. **גם החיבור עצמו וגם כל צפייה, הורדה
> או ייצוא נרשמים ביומן אצלנו.**
>
> **4. מי עוד מקבל את המידע**
> מצד Formy: AWS (אחסון ודואר), Sentry (ניטור שגיאות), ו-hCaptcha או reCAPTCHA
> אם הפעלתם הגנה מבוטים.
> מצדכם: **כל אינטגרציה שאתם מחברים לטופס מקבלת את התגובות** — Google Sheets,
> Drive, Slack, Telegram, Webhook, Zapier, מורנינג וכדומה. מרגע שהמידע הגיע
> לשם, הוא כפוף גם למדיניות של אותו שירות. הרשימה המדויקת נמצאת במסך
> האינטגרציות של הטופס.
>
> **5. כלי מדידה**
> אם הוספתם Google Analytics, Meta Pixel או Google Tag Manager — הסקריפטים
> נטענים **רק אחרי** שמי שממלא את הטופס אישר זאת במפורש.
>
> **6. מה בשליטתכם בכל טופס**
> אם לאסוף כתובת IP או לא; אם לשמור תגובות חלקיות לפני לחיצה על "שליחה"; שדה
> קלט מוסתר לערכים רגישים כמו ת"ז; תקופת שמירה עם מחיקה אוטומטית; והגנה
> מבוטים. מחיקת תגובה היא סופית.
> לשקיפות מלאה: פרמטרי קמפיין (UTM) שמגיעים בקישור שנלחץ נשמרים עם התגובה
> **גם כשמעקב IP כבוי**.
>
> **7. מצב "שאלון מוגן" — אם הנושא רגיש במיוחד**
> יש מתג אחד בהגדרות הטופס, בלשונית "פרטיות", שמכבה כמה ערוצי איסוף יחד:
> • לא נאספת כתובת IP
> • לא נשמרות תגובות חלקיות
> • ההתראות באימייל, Slack, Discord ו-Telegram מודיעות שהתקבלה תגובה — **בלי
>   התוכן ובלי PDF מצורף**
> • השלמה אוטומטית מתגובות קודמות מושבתת
> • פרמטרי הקמפיין נזרקים
> • סקריפטי המדידה לא נטענים כלל
>
> שלוש הסתייגויות שחשוב שתדעו **לפני** שתפעילו:
> 1. **אינטגרציות שמעבירות מידע החוצה ממשיכות לקבל את התוכן המלא** (Google
>    Sheets, Drive, Webhook, Zapier ודומיהם). זה מה שהן עושות. המסך יציג לכם
>    בשמות את אלה שמחוברים אצלכם, לפני ההפעלה.
> 2. בטופס עם חתימה דיגיטלית, ראיות החתימה (IP ומכשיר) עדיין נשמרות — אחרת אי
>    אפשר להוכיח את החתימה.
> 3. ההגדרה חלה על **תגובות חדשות בלבד**, לא על מה שכבר נאסף.
>
> המצב **הפיך**: ההגדרות הקודמות שלכם נשמרות וחוזרות ברגע שתכבו אותו. כדי
> להפעיל אותו תתבקשו גם להחליט מה קורה למידע בסוף — מחיקה אוטומטית אחרי
> תקופה, או ציון מי אחראי עליו ולמה הוא נשמר.
>
> **8. מה תלוי במסלול**
>
> | מה | מאיזה מסלול |
> | --- | --- |
> | הצפנה באחסון ובחיבור בין הדפדפן ל-Formy | **כל המסלולים, כולל חינם** |
> | טעינת סקריפטי מדידה רק אחרי אישור | **כל המסלולים** |
> | תקופת שמירה ומחיקה אוטומטית | **כל המסלולים** |
> | הגנה מבוטים | **כל המסלולים** |
> | מחיקה סופית של תגובה | **כל המסלולים** |
> | שדה קלט מוסתר | Lite ומעלה |
> | איסוף כתובת IP | Basic ומעלה |
> | שמירת תגובות חלקיות | Basic ומעלה |
> | מצב "שאלון מוגן" | Basic ומעלה |
> | שרת דואר יוצא משלכם | Pro ומעלה |
>
> נקודה שכדאי לשים לב אליה: במסלולים **Free ו-Lite כתובת IP ותגובות חלקיות לא
> נאספות כלל.** זו לא הגדרה שמישהו יכול להשאיר דלוקה בטעות — היא פשוט לא
> זמינה. במובן הזה, במסלולים האלה נאסף פחות מידע מאשר במסלול בתשלום.
>
> **9. מה שאין לנו, ועדיף שתדעו מראש**
> • אין מבחן חדירה (penetration test) של חברה חיצונית. יש סריקות אבטחה
>   אוטומטיות שרצות בכל עדכון גרסה ואחת לרבעון.
> • יומן הפעילות שאתם יכולים לפתוח בעצמכם מוגבל: הוא מציג פעולות על הטפסים
>   (יצירה, מחיקה, קבלת תגובות, חיבור אינטגרציות), אך לא מתעד מי צפה בתגובות,
>   ואין ממנו ייצוא. הוא גם לא פתוח לכל החשבונות — צריך שנפעיל אותו לכם.
> • אין אפשרות לאחסן את המידע בישראל או באירופה.
> • אין הצפנה שרק אתם מחזיקים את המפתח אליה.
> • אין לנו הסכם עיבוד מידע (DPA) חתום כסטנדרט. אם אתם צריכים כזה, דברו איתי.
>
> **אם תגידו לי באיזה טופס מדובר**, אשלח לכם את ההגדרות שלו בפועל: מה נאסף,
> לאן זה נשלח, וכמה זמן זה נשמר. ואם המידע רגיש במיוחד, אשמח לעבור איתכם על
> ההגדרות ולהמליץ מה להפעיל.
>
> בברכה,

**Do not add a roadmap sentence to this.** Israeli hosting of the application,
a customer-visible access log and customer-held keys are all designed and none
are built. The Israeli evidence service is built and connected but switched off
for every workspace, so it stays out of this email until it is switched on. The
moment one appears in a sent email it becomes a commitment, which is the exact
failure this document exists to prevent. Section 1 offers a conversation
instead, which costs nothing and promises nothing.

## Keeping this document true

Every table row above cites a file, which is the only reason this document can
be trusted — and also the reason it decays. Code moves; prose does not follow.

Two guards run in CI (`.github/workflows/formy-ci.yml`):

- `scripts/check-commercial-claims.sh` pins the claims that were removed from
  the public pages, so the marketing surface cannot quietly drift back.
- `scripts/check-privacy-citations.sh` reads the citations out of *this* file
  and checks them using `scripts/check-privacy-citations.mjs`. Every cited path
  must resolve to a file; bare filenames must be unambiguous. A `#` suffix names
  a method, constant, or configuration block registered in that helper, not a
  GitHub line link. The block must resolve uniquely and still contain the
  expected evidence for the claim. Comments and unrelated blocks cannot
  satisfy it. Any numeric line ranges must also be valid and within the file.
  Removing a required reference or adding an unknown one fails the check.
  The guard also fails if production gains a shell or a second region,
  because both are stated as absolutes above. The one exception is
  `il-central-1` inside `infra/evidence-plane/`, and only while the three
  evidence-plane references above still show the feature off by default and
  the connection coming only from repository variables.
  The guard cannot read GitHub repository variables, so it cannot see the
  switches themselves. Production gets `EVIDENCE_PLANE_ROLE_ARNS` and
  `EVIDENCE_APP_ENV` in step 8 of `ops/signing-service/owner-guide.md`, with
  the feature still off, and the rows above describe that state. Rewrite them
  before the feature is switched on for any workspace (step 13), not after.

Adding imports, comments, or other code before the evidence no longer requires
a citation update. A missing or renamed block, or changed evidence inside it,
still fails. Re-read the claim against the source and confirm it is true
**before** changing its reference or expected evidence; pointing at unrelated
code just to make CI green would attach a citation to a falsehood.

Run the shell entry point locally with the Node version in `client/.nvmrc`;
it needs no npm packages. Both CI entry paths provision that runtime explicitly.

**Where the guards run.** Both run on every push to `main`.
`.github/workflows/deploy-prod.yml` calls `.github/workflows/formy-ci.yml` as its
gating `ci` job, so nothing deploys past a failed guard. A push that
`scripts/preflight.sh` already verified on the workstation that pushed it skips
that job: preflight runs the same suite there, both guards included. So does a
documentation-only push on top of a verified one. Pushes that cannot change the
deployed artifact also skip `ci`, to save build minutes, and `docs/**` counts as
one of those. That once meant editing *this file* alone and pushing straight to
`main` bypassed both guards completely: the check could not fail on the change
it exists to catch. The `claims-guard` job now runs them on every push that
skips `ci`, for any of these reasons. It is gated on the inverse condition, so
no commit runs them twice.

What it cannot check is the prose itself or every possible change in runtime
behaviour. The scoped checks are drift alarms, not a substitute for reviewing
the claim and its behavioural tests. The guard also fails when Formy
*gains* four capabilities this document calls absent — a client-side encryption
library, a WAF outside the evidence plane, a signed DPA, or an audit-log read path that loses its `admin`
middleware — because a disclosure that has quietly become untrue is worse than
no disclosure: support keeps reciting a limitation that no longer exists, and
withholds something the customer is entitled to. Those four fail loudly so the
gap gets deleted from this file rather than left standing.

The remaining gaps in "Known gaps" are not mechanically checkable. A third-party
penetration test or a region-selection feature will not announce itself to a
grep, so those two still depend on whoever ships them remembering this file.
