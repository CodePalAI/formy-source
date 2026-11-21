---
version: 1
slug: "s-fields-components-autonumberoptions-vue-9bcbe234"
primary_target: "client/components/open/forms/fields/components/AutoNumberOptions.vue"
related_targets: ["client/components/open/forms/fields/components/FieldOptions.vue","client/lib/forms/auto-number.js"]
---

# Running-number panel (מספר רץ אוטומטי)

Scope: the numbering block inside a text field's settings in the form editor
(FieldOptions › מתקדם), shown only while "מספר רץ אוטומטי" is on. Operate mode,
inside Formy's established editor world. Not a new world, no concept round.

## Direction contract

THESIS: The owner, often a house-committee treasurer on a phone, sets where
numbering continues and how each number reads, then trusts that no number ever
repeats. Success is reading one true sentence: "התגובה הבאה תקבל ⟨2027-0044⟩".
Refuse a wall of settings and refuse silent renumbering of a live form.

OWN-WORLD: The incumbent field-settings vocabulary: Rubik, ink text, white panel,
hairline cool borders, Nuxt UI inputs at the panel's density, brand blue only for
the primary action and focus. Numbers and identifiers set LTR-isolated with
tabular figures.

STORY: Preview line first (the outcome), then the three inputs that shape it
(המספר הבא, קידומת, מינימום ספרות), then one save. A shared counter is named.
"התחלת סדרה חדשה" turns the yearly reset into two taps.

COMMIT MODEL: On a saved form the inputs are drafts; "שמירת המספור" applies
prefix, padding and next number together in one server write under the form's
definition lock. It never saves the editor's other pending edits. Unsaved forms
apply locally and the first save carries them.

STATES: loading, resting, editing, checking, invalid, conflict (with one-tap
"להמשיך מ-…"), saving, saved (polite live region), error with retry, form
changed elsewhere (recheck), plan-locked, unsaved form, shared counter,
very long values, and where the number prints: one quiet line says it prints on
each response's PDF, or that "רק בטופס" keeps it off, with a one-tap
"להדפיס ב-PDF".

MOTION: Only to show a state change, with the motion tokens (--dur-fast,
--ease-out); nothing on typing; reduced motion respected.

Constraints: 44px touch targets, labelled inputs with errors tied by
aria-describedby, Hebrew-first copy with English translations, keyboard and
screen-reader complete. Plan gating through the shared feature gates; never
open checkout where the deployment cannot sell it.
