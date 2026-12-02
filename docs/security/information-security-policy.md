# Formy — Information Security Policy

| | |
| --- | --- |
| **Owner** | Formy engineering lead |
| **Applies to** | The `formy.co.il` production service and everyone with access to it |
| **Contact** | support@formy.co.il |
| **Version** | 1.0 |
| **Effective** | 2026-08-18 |
| **Review cadence** | At least once per calendar year, and after any material change to the production architecture |
| **Last reviewed** | 2026-08-18 |

This document states what Formy actually does today. It is deliberately not
aspirational: a control that is not implemented is listed under
[Known gaps](#13-known-gaps) rather than described as if it exists. Anything
added here must be true at the time it is written, because this policy is
provided to third parties as evidence.

---

## 1. Scope

Formy is a hosted form-builder. The production service runs entirely on AWS in
account `570560310884`, region `us-east-1`, and is defined as code in
`infra/terraform` and `infra/bootstrap`. There is no company-owned server
hardware, no data centre cage, no self-managed hypervisor and no office network
with a path into production.

This policy covers the production service and the systems used to change it:
AWS, GitHub, and Google Workspace.

## 2. Cardholder data

**Formy does not store, process or transmit payment card numbers.**

Card payments — both Formy's own subscription billing and the optional payment
field a form owner can add to their form — are handled by Stripe. The card
number is entered into a Stripe Elements iframe served from Stripe's own origin
and is exchanged for a token in the browser. The PAN never reaches a Formy
server, a Formy database, a Formy log or a Formy backup.

Two consequences follow, and both are deliberate:

- Formy's card-data environment is empty. There is nothing to segment, encrypt
  at rest, or securely delete, because it was never received.
- Form owners are contractually prohibited from collecting card numbers through
  free-text fields, and that prohibition is enforced in software: submissions
  containing a value that validates as a payment card number are rejected. See
  `api/app/Rules/NoPaymentCardNumberRule.php`. Collecting card details is what
  the Stripe-backed payment field is for.

## 3. Access control

- **Production compute is not interactively accessible.** The application runs
  on AWS Fargate. There is no SSH, no bastion, no jump server, no EC2 key pair
  and no `enable_execute_command` on any ECS service. There is no login to
  disable, rotate or audit, because there is no shell.
- **Human access to AWS** is through the AWS console with MFA required. Access
  is limited to the engineers who need it.
- **Automated access to AWS** is through GitHub OIDC. This is deploy-time
  federation between GitHub Actions and AWS IAM — it is not an end-user sign-in
  feature, and Formy has no customer-facing SSO. The `formy-gha-deploy` role is
  assumed only for the duration of a workflow run; the account holds no
  long-lived deploy access keys. The temporary administrator credentials used
  for the one-time bootstrap are revoked immediately after (see
  `infra/README.md`).
- **Only deploy jobs can ask for that role.** Every workflow's token is
  read-only by default, and only the jobs that call
  `aws-actions/configure-aws-credentials` may request an OIDC token. The CI
  jobs, which run third-party npm and composer install scripts, cannot. Every
  action is pinned to a commit SHA, not a movable tag.
  `scripts/check-workflow-permissions.mjs` enforces both in the guardrails job
  and in `scripts/preflight.sh`.
- **Formy's data refuses other projects' identities.** The AWS account is
  shared with other projects of the same owner (section 13). The uploads
  bucket, both access-log buckets and every `formy/prod/*` secret carry a
  resource policy that denies reading or changing their contents to every
  identity except Formy's ECS task roles, its deploy role and its named
  operators, whatever their own IAM policies allow. Defined in
  `infra/terraform/formy_data_guard.tf`.
- **Source control and mail** are GitHub and Google Workspace, both with MFA
  enforced. `main` is the only branch that deploys.
- **Application accounts** support TOTP two-factor authentication
  (`api/app/Service/Auth/TwoFactorAuthService.php`) and password rules are
  enforced centrally (`api/app/Rules/PasswordRules.php`).

## 4. Network segmentation

The production VPC is described in `infra/terraform/network.tf` and
`security_groups.tf`. The shape is:

- Public subnets hold only the Application Load Balancer and a single NAT
  instance for outbound traffic.
- All application tasks run in private subnets with `assign_public_ip = false`.
- The only inbound path from the internet is the ALB on TCP 80 and 443. Port 80
  redirects to 443; it serves nothing.
- The database and cache accept connections only from the application security
  group. RDS is `publicly_accessible = false`.
- Security groups are referenced by group ID rather than CIDR, so the
  ALB → application → database chain cannot be widened by an address change.

## 5. Encryption

- **In transit:** TLS 1.2 and 1.3 only, pinned to
  `ELBSecurityPolicy-TLS13-1-2-2021-06` on the ALB listener. HTTP redirects to
  HTTPS. Verified each quarter by the scan in section 7.
- **Behind the load balancer:** TLS ends at the ALB. Inside the VPC the hops
  are not all encrypted: the ALB forwards plain HTTP to the API tasks on port 80
  and to the client tasks on port 3000 (`alb.tf`, target groups `api` and
  `client`); Redis runs with `transit_encryption_enabled = false` (`redis.tf`;
  at rest it is `true`); and the API connects to Postgres with
  `sslmode = 'prefer'` (`api/config/database.php`), which `rds.tf` does not
  override, so TLS to the database is not enforced.
- **At rest:** RDS uses `storage_encrypted = true`. The uploads bucket, the
  Terraform state bucket and the CloudTrail archive all use SSE-S3. All three
  buckets have a full public access block.
- **Secrets:** application secrets live in AWS Secrets Manager under
  `formy/prod/*` and are injected into task definitions at runtime. They are
  never committed. Every push is scanned for secrets by gitleaks and TruffleHog
  before it can deploy (`.github/workflows/deploy-prod.yml`).

## 6. Logging and monitoring

- **Infrastructure and administrative activity:** a single account-wide
  CloudTrail (`formy-account-trail`) records management events, including
  console sign-ins and other global-service events, to a dedicated S3 bucket
  with log file validation enabled and 400-day retention. Defined in
  `infra/bootstrap/main.tf`.
- **Application activity:** `AdminAuditLog`, written by
  `App\Service\Audit\AuditLogger`, records authentication, form lifecycle,
  billing, integration and administrative events with actor, IP and outcome.
- **Runtime logs:** each ECS service ships stdout to its own CloudWatch log
  group.
- **Request logs:** the CloudFront distribution in front of `formy.co.il`
  writes an access log of every request to a private, encrypted S3 bucket,
  deleted after 30 days. The ALB behind it can log to the same bucket, but
  that stays off while the ALB also serves CodePal's hosts. Defined in
  `infra/terraform/edge_access_logs.tf` (infra/README.md, "Edge access
  logs").
- **Errors:** Sentry covers the browser, Nitro SSR, the Laravel API, the queue
  worker and the scheduler. Scheduled jobs report cron monitors, so a scheduler
  that silently stops is alerted on rather than discovered later.

## 7. Vulnerability management

| Control | Frequency | Where |
| --- | --- | --- |
| Container image CVE scan | Every image push | ECR `scan_on_push` (`infra/bootstrap/main.tf`) |
| Secret scanning (gitleaks + TruffleHog) | Every deploy | `.github/workflows/deploy-prod.yml` |
| PHP dependency advisories (`composer audit`) | Quarterly | `.github/workflows/security-scan-quarterly.yml` |
| JS production dependency advisories (`npm audit`) | Quarterly | same |
| External port scan of the public surface | Quarterly | same |
| TLS version and cipher enumeration | Quarterly | same |
| Hosted form and stored-submission sweep | Weekly | `formy:scan-hosted-content` |

The quarterly workflow publishes its output as a build artifact retained for
400 days, so a full year of history is available without anyone having to
remember to download it.

Patching is continuous rather than scheduled: dependencies are updated on
`main` and reach production on the next deploy. The runtime platform (Fargate),
the database engine (RDS Postgres 16) and the cache are AWS-managed and patched
by AWS within the declared maintenance windows.

## 8. Change management

- All production change is code. Nothing is configured by hand in the AWS
  console except the one-time bootstrap steps documented in `infra/README.md`.
- Every change to `main` runs the `formy-ci.yml` suite before it can deploy:
  repository guardrails, backend and PostgreSQL tests, frontend lint and
  tests. It runs on GitHub Actions. The exception is a push that
  `scripts/preflight.sh` verified on the workstation that pushed it: the suite
  ran there, and a `Formy-Preflight` commit trailer names the verified tree.
  Documentation-only commits on top of such a commit inherit its
  verification: they change nothing that runs in production, and the claim
  guards still run on them on GitHub Actions. GitHub cannot check that
  record. It rests on only the owner's workstation pushing to `main`: its
  pre-push hook refuses a push to `main` that preflight did not verify, and
  Copilot repository hooks refuse the agent commands that would skip that
  hook. Any other push gets the full suite on GitHub Actions, and the suite
  also runs there against `main` every week.
- Deploys are gated on that suite, the secret scans and successful image builds.
- ECS deployment circuit breakers roll a failed release back automatically. A
  failed database migration crashes the new task and triggers that rollback.
- A post-deploy smoke test checks the API health endpoint and the homepage.

## 9. Data retention and deletion

- Form submissions are removed by `PurgeExpiredFormSubmissions` according to
  the retention configured for the workspace.
- Audit history is trimmed by `PruneAuditLogs`.
- Nonprofit / student discount proof documents are deleted by
  `billing:purge-discount-proofs` 30 days after the moderator's decision
  (`FORMY_DISCOUNT_PROOF_RETENTION_DAYS`), immediately when a request is
  withdrawn or lapses undecided, and with the account. They live in the private
  bucket under `discount-proofs/`, are never emailed, and each view goes through
  an audited five-minute signed link.
- RDS automated backups are retained for 7 days.
- CloudTrail records, from every region, are retained for 400 days, then
  expired by S3 lifecycle policy. A log file that is overwritten or deleted
  keeps its original version for 30 days.
- Deletion requests from data subjects go to privacy@formy.co.il and are
  handled under the published privacy policy.

## 10. Hosted content

Formy hosts forms and pages authored by its customers. The prohibited-use terms
(`client/pages/terms-conditions.vue`, section 4) forbid, among other things,
pornography, gambling, weapons, tobacco and drugs, counterfeit goods, and the
collection of payment card numbers outside the Stripe-backed payment field.

Monitoring is both proactive and reactive:

- **Proactive.** `formy:scan-hosted-content` runs weekly on the application
  scheduler. It re-checks recently stored submissions for anything that
  validates as a payment card number — which is what turns section 2 from a
  claim about the door into a verified property of what is actually stored —
  and reads public form titles, field labels and help text (never answers) for
  forms built to collect card details or to trade in the restricted categories
  above. Every run is recorded in the audit log, including clean ones, so the
  absence of findings is itself evidence that the monitoring happened.
- **Reactive.** Reports arrive through `/report-abuse` and `/report-content`
  and are handled by `AbuseReportController`.

Findings from either route go to the same moderation mailbox. The sweep never
suspends an account on its own: keyword matches on restricted trades are noisy
by nature — a smoking-cessation survey and a tobacco shop look identical to a
keyword — and wrongly disabling a live form is worse than a short review delay.
Confirmed violations result in the content being removed and, where warranted,
the account being suspended.

## 11. Incident response

1. **Detect** — Sentry alerts, a failed deploy, a failed quarterly scan, an
   abuse report, or a report to support@formy.co.il.
2. **Contain** — revoke the affected credential, roll back the deploy, or
   suspend the account. Deploy rollback is the fastest lever and is automatic
   for health-check failures.
3. **Assess** — establish what was reached, using CloudTrail for infrastructure
   activity and `AdminAuditLog` for application activity.
4. **Notify** — affected customers, and any acquirer or regulator whose
   notification terms apply, without undue delay.
5. **Review** — record the cause and the corrective action, and update this
   policy if the incident showed it to be wrong or incomplete.

## 12. Third parties

The service depends on AWS (hosting), Stripe (payments), Google Workspace
(mail), GitHub (source and CI) and Sentry (error monitoring). Each is a
recognised provider under its own security programme. Formy's own controls stop
at the boundary of each; the dependency is documented here so that it is not
mistaken for something Formy operates.

## 13. Known gaps

Listed so that this policy stays honest and so that the next review has a
starting point.

- **No independent penetration test.** The quarterly scan in section 7 is a
  self-assessment built from free tooling. It is not an ASV scan and not a
  penetration test. Formy stores no cardholder data, which is what keeps the
  obligation at this level; if that changes, a qualified third party must take
  over.
- **No WAF.** The ALB has no AWS WAF web ACL. Application-layer filtering is
  currently limited to the framework's own protections plus CAPTCHA on public
  forms.
- **No GuardDuty or VPC flow logs.** CloudTrail covers the control plane and
  the request logs in section 6 cover HTTP requests; there is no network-flow
  record. Each carries a recurring cost that has not yet been judged
  proportionate.
- **Secrets rotation is manual.** Values in Secrets Manager are rotated by hand
  rather than on a schedule.
- **Shared AWS account.** Formy runs in an account it shares with other
  projects of the same owner, some of whose users and roles hold
  AdministratorAccess or full S3 access, several with long-lived access keys.
  The resource-policy Deny in section 3 keeps them from reading Formy's files,
  logs and secrets, but an administrator can change that policy, so it guards
  against misuse of their credentials rather than against an administrator.
  The full boundary is an AWS account of Formy's own.
- **Single NAT instance.** Outbound egress runs through one `t4g.nano` fck-nat
  instance in an Auto Scaling group of size 1. A replacement causes a ~1–2
  minute egress gap. This is a cost/availability tradeoff, recorded in
  `infra/terraform/network.tf`.

## Review log

| Date | Reviewer | Outcome |
| --- | --- | --- |
| 2026-08-18 | Engineering lead | Initial version. Written alongside the Isracard server-farm security declaration; added CloudTrail, the quarterly scan workflow and the card-number submission block as part of the same change. |
