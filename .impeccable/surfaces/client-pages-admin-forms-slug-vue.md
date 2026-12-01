---
version: 1
slug: "client-pages-admin-forms-slug-vue"
primary_target: "client/pages/admin/forms/[slug].vue"
related_targets: ["client/components/backoffice/forms/AiProvenancePanel.vue","client/components/backoffice/forms/AiCompletionList.vue","client/components/backoffice/forms/FieldInventory.vue","client/components/backoffice/BackofficeStatCard.vue","client/lib/backoffice/forms.js"]
---

# Admin form record

Mode: Operate. Scope: `/admin/forms/[slug]`, its single-page record, and the AI
provenance evidence behind it.
Audience: technical global admins answering questions about one specific form.
The user asked for the revamp directly and chose the provenance policy when
asked; remaining decisions were delegated.
Build path: code-led; no image-generation tool is available.

## Direction contract

THESIS: A record you can stand behind. The page answers "what is this form, where
did it come from, and what has been done to it" — and grades every answer, so a
proven fact and a lead never look alike.

OWN-WORLD: Inherit Formy's Rubik typography, white/cool-neutral surfaces, blue
selection and focus, restrained semantic status colors, and Nuxt UI v3 controls.
Same console vocabulary as the users inspector: compact stat strip, monospace
identifiers, quiet bordered containers, and blue location state. The record map
is sticky on desktop and becomes a compact disclosure on mobile. No new brand
and no dashboard theatrics.

STORY: Read the identity and status, take in the usage strip, then move through
one continuous investigation — overview, AI, structure, integrations, and the
read-only form — without hiding any answer behind a tab. The page is searchable
and printable as one record; its map changes location, not which content exists.

FIRST VIEWPORT: Breadcrumb, then one identity header carrying title, slug,
numeric id, public URL, status, origin, ownership, dates, and the actions an
operator actually takes. The three identifiers are 44px copy targets. A two-up
mobile / four-up desktop usage strip completes the header before the sticky
record map and continuous document begin. The signature interaction is the
graded provenance section: a one-line verdict that states its own evidence,
complete proven history shown plainly, and unproven leads held behind a separate,
collapsed, visually distinct section that is never counted as history.

FORM: Continuation of the console's established record-inspector language rather
than a fresh structure; seed key 25848279, surface/operate — the same key the
users inspector drew, deliberately reused so the two records share one form
vocabulary instead of diverging. The users surface already settled stat-strip,
identifier, status, and evidence treatments; this page keeps those materials but
uses a persistent record map because all investigation content belongs in one
document.

FINISH: unreviewed and undocumented is unfinished; this build ends with the
finish review, the verdict, DESIGN.md, and every shipping raster carrying its
provenance

## Constraints

- A guess is never written to `ai_form_completions.form_id` and never presented
  as history. Proof is block-id identity; proximity is only ever a lead.
- Authorship and targeting are different claims and never merge. A completion's
  `result` ids prove it wrote these fields; its `context` ids prove only that it
  was shown them. So a failed generation or a no-change chat turn reports as
  "AI was used on this form", never as "built with AI".
- Unlinked completions are scoped by evidence strength: the proof pass searches
  the whole workspace, because a block UUID cannot be matched by coincidence,
  while the time-proximity lead pass is scoped to the form's creator alone,
  because an unproven lead is still somebody's words.
- Proof must not expire: a form extended with AI long after creation is still
  provable, so the shared-id search carries no time bound.
- A backfill that cannot tell which form a completion belongs to writes nothing.
  Blocks shared across several forms leave the link NULL and both forms grade on
  the same evidence, rather than crediting the oldest and guessing.
- Derived figures state only what was measured. An untimed completion shows no
  duration rather than `0ms`.
- The proven AI transcript is complete and oldest-to-newest. It prints the full
  stored prompt and only the operator-safe assistant summary, answer, change, and
  limitation fields; no prompt is clamped in the full record and no omitted
  reply content is invented.
- Proven history and unproven leads remain separate in containment and counts.
  Lead counts may guide investigation but never increase the history total or
  strengthen the verdict.
- Every record section remains in the document at once so browser search and
  print cover the whole investigation. Desktop navigation is a sticky record
  map; mobile uses one compact native disclosure whose controls jump to the same
  headings without collapsing the sections themselves.
- Legacy `?tab=` links remain valid as section jumps. They set location and the
  active record-map item, but they no longer select or remove content.
- The title is the page `h1`, each record section has an `h2`, and cards or
  subregions within a section use `h3`; visual size follows that semantic order.
- Clone, public-link, and secondary actions stay inside the identity header, and
  slug, numeric id, and public URL copy controls retain a 44px minimum target.
- Forms above forty blocks do not mount the read-only preview until the operator
  opts in; the searchable field inventory remains available before that choice.
- Hebrew counts pluralize; mixed RTL/LTR identifiers, dates, and URLs stay
  legible and LTR where they are figures.
- Keyboard section navigation, narrow-screen disclosure, loading, empty, and
  failed states are required, not finishing extras.
- No shipping raster assets are planned.
