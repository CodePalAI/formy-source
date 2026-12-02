---
version: 1
slug: "client-pages-admin-users-vue"
primary_target: "client/pages/admin/users.vue"
related_targets: ["client/components/backoffice/UserDetailModal.vue","client/components/backoffice/UserOverviewDetail.vue"]
---

# Admin users

Mode: Operate. Scope: `/admin/users`, its inspector, and supporting directory data.
Audience: technical global admins investigating accounts and monitoring usage.
The user delegated decisions after a structured confirmation attempt.
Build path: code-led; no image-generation tool is available.

## Direction contract

THESIS: A snapshot-to-record workbench. Replace the wall of equally prominent
filters with a compact directory whose account evidence and actions are explicit.

OWN-WORLD: Inherit Formy's Rubik typography, white/cool-neutral surfaces, blue
selection and focus, restrained semantic status colors, and Nuxt UI controls.
No new brand, decorative charts, or oversized dashboard cards.

STORY: Read the global account snapshot, narrow a cohort, inspect one account,
then act with a named target and a visible outcome. Keep acquisition, exports,
live alerts, and support links available without making them all primary.

FIRST VIEWPORT: A concise heading and utility controls, one compact global
snapshot strip, a single search/status/plan row with expandable advanced filters,
and the working table. Every active constraint is removable. The signature
interaction is a full-height record inspector with previous/next account
navigation while the directory retains selection and position. Polling must not
move rows during inspection or bulk review. Transitions only communicate state.

FORM: Assigned candidate 7, snapshot-to-record workbench; seed key 25848279,
surface/operate. The grounded list was support-first lookup (1), account route
hierarchy (2), status-grouped triage queue (3), cohort explorer (4), live event
watchdesk (5), saved-query library (6), snapshot-to-record workbench (7).
Dealt alternatives were 7, 6, 5. With the user unavailable, execute the assigned
structure within the incumbent identity rather than opening an unanswered board.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Constraints

- Existing permission boundaries and confirmation semantics stay intact.
- Snapshot counts are global; result counts are filtered; neither is page length.
- Sensitive controls live in contextual menus or the full support record.
- Names, emails, IDs, exact timestamps, and mixed RTL/LTR content remain legible.
- Keyboard, narrow-screen, loading, empty, failed, stale, and partial-success states
  are required, not finishing extras.
- No shipping raster assets are planned.

## Hook classification

The `border-accent-on-rounded` finding in `UserDetailModal.vue` is the active
tab's bottom rule, not a card accent. Its color and underline communicate the
selected tab, and the rounded top corners preserve the tab focus treatment.
Retained as a contextual false positive; no detector suppression was added.
