# Formy

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The template workspace serves non-technical business owners in Israel.
They need to create, adapt, and reuse forms without learning technical terms.
The interface must work comfortably on phones as well as desktop computers.

The confirmed audience for the admin users and email consoles is technical administrators.
They need control, visibility, and reliable account investigation rather than
presentation-oriented dashboards.

## Product Purpose

Formy is a Hebrew-first, RTL-first form builder with digital signatures.
People create forms, share them, and manage the responses in their workspace.
Ready-made templates and templates saved from existing forms provide reusable
starting points; choosing a template must not alter its original.
Repository evidence also includes subscriptions, attribution, and administrative
support.

## Operating Context

Administrators locate people by name, email, or numeric ID, investigate their
account and usage, and move into related forms, workspaces, billing, email
history, and audit records. The existing console also monitors live activity.
Email operators build criteria-based audiences, prepare and test messages,
control campaign delivery, and investigate per-recipient outcomes. Group sending
must retain consent, suppression, blocked-account, and deliverability protections.

## Capabilities and Constraints

The existing Nuxt client and Laravel API provide authenticated workspaces,
form creation, template management, public template discovery, and assisted
form creation. Preserve authentication, template ownership, private-template
access, and existing creation workflows.

The user confirmed that template discovery should offer featured selections
and the full searchable collection without requiring a separate gallery visit.
Saved templates and public gallery entries remain distinct collections.

Plans, quotas, and signing claims are governed by the existing product
configuration and README; these surface changes do not expand those claims.

- Preserve working workflows and existing admin/moderator permission boundaries.
- Administrative account changes must expose their consequence, pending state,
  and actual outcome; failures must not look like success.
- Operational counts must describe their actual scope and use server data.
- Keep the implementation within the existing Nuxt/Vue and Laravel application.
- Develop and exercise changes against isolated local data, not production users.

## Brand Commitments

Preserve the Formy name and existing product identity across both surfaces.
Hebrew, RTL layout, and English translations are repository-observed conventions
retained for this work, not newly asserted brand requirements.

## Evidence on Hand

- `README.md` describes shipped functionality and UI state contracts.
- `client/pages/templates/` contains personal and public template workflows.
- `client/data/forms/templates/` holds the existing Hebrew catalog.
- `client/css/tokens.css` and the dashboard components establish the current
  visual language; this page-level work does not rebrand the product.
- The current admin routes, localized copy, API resources, automated tests, and
  isolated worktree seed provide operational evidence. No production user records
  or invented commercial claims are needed for development.

## Product Principles

- Explain the next useful action in plain Hebrew.
- Keep frequent tasks visible and disclose secondary options progressively.
- Distinguish loading, failure, empty collections, and searches with no results.
- Preserve user-entered content and never present demo interactions as saved work.
- Make important account state legible before an administrator acts.
- Preserve investigation context across filtering, inspection, and navigation.
- Favor precise, discoverable controls over decorative complexity.
- Treat dangerous actions differently from read-only exploration.

## Accessibility & Inclusion

Support RTL reading, mixed Hebrew and Latin user content, keyboard operation,
clear focus indicators, reduced motion, and comfortable touch targets.

## Open Decisions

The user delegated the admin revamp and its final challenge pass. A structured
confirmation attempt established that they were unavailable until review.
Repository-observed conventions above are therefore explicit working
assumptions for that surface; this record does not claim a completed product-wide
interview or replace the template workspace's confirmed requirements.
