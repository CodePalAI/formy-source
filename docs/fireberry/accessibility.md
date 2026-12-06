# Formy for Fireberry: accessibility review

Engineering target: WCAG 2.1 A and AA, plus the Israeli additions of
IS 5568 Part 1 (for example section headings, 2.4.10). This is a record of
what was reviewed and how; it is not a certificate of conformity.

## Scope

- `integrations/fireberry`: the side panel, the record component and the
  Formy page, in every state the app draws (signed out, code, ready, sending,
  waiting, the return with conflicts, test preview, soft lock, no contact
  details, not on a card, errors).
- The customer's side is Formy's own public form (`/r/<token>`), reviewed
  under the main application's accessibility work; the consent and signature
  steps are unchanged.

## What was checked, and how

**Source review (2026-10-18), with automated axe checks in the unit tests**
(`tests/unit/ui.test.tsx`: compose station, send dock, the return), and a
**browser run (2026-10-24, headless Chromium, `npm run a11y:states`)** over
every state the gallery draws: the panel's seven states, the record
component and the Formy page's sections. axe (WCAG 2.0/2.1 A and AA) found
one violation, and the reflow and landmark checks found the problems below,
all fixed the same evening. The browser re-run (2026-10-25 02:35) confirmed
them: no WCAG or best-practice violation in any of the 14 states, no sideways
scroll at 225 CSS px (panel) or 320 CSS px (record component, Formy page).
It also found two more, fixed right after it (the next browser run confirms them):
the recipient line was cut off with an ellipsis under WCAG's text spacing
(it now wraps), and the Formy page's sections named themselves by heading ids
that did not exist (each heading now carries its id).

| Criterion | Status | Evidence |
| --- | --- | --- |
| 1.3.1 Info and relationships | Pass (source) | The round trip is an ordered list; returned fields a list; conflicts a description list; the mapping editor a table with column headers; the workspace choice a fieldset with a legend. |
| 1.3.2 / 2.4.3 Order and focus | Fixed | Focus moves to the request after a send, to the send button after signing in, and to the form after "שליחת טופס נוסף"; menus return focus to their button. |
| 1.4.1 Use of color | Pass (source) | Every stop's state is in text for screen readers ("הושלם:", "ממתין:", "דורש החלטה:"); chips say their status in words. |
| 1.4.3 Contrast (text) | Pass (computed) | Fireberry's label gray (#8A93A8, 3.1:1) is replaced by its next stop (#565F76, 6.4:1); the action green uses the AA stop (#20795B, 5.3:1 with white); attention text uses #915208 (6.2:1 on white, 5.9:1 on its tint). axe in a browser could not resolve the background of three text runs on the track (stop titles, stop meta, the form's title) and marked them for review; measured by hand they are ink #16181D (17.8:1) and gray 8 #565F76 (6.4:1) on white. |
| 1.4.10 Reflow | Pass (browser) | At 200% zoom the 450px panel is 225 CSS px. The first browser run (2026-10-24) found the panel scrolling sideways there in five states (ready to send, a deal, no contact details, waiting, the return): the panel's and the dock's grid columns grew to the widest unbreakable line (the recipient line, a long button label). Both columns are now `minmax(0, 1fr)`; under 340px long button labels and the recipient line wrap, the depicted phone steps aside (its facts are in the caption and the "will be asked" line) and channel icons drop. The check now also covers the record component and the Formy page at 320 CSS px. |
| 1.4.11 Non-text contrast | Fixed | Field, code-cell and select edges at #8A93A8 (3.1:1); the selected channel has a navy edge; the switch track is #8A93A8 when off. |
| 2.1.1 Keyboard | Fixed | Every control is a native button, input or select; the channel switch is a radio group with arrow keys (ArrowLeft forward in RTL, Home/End), menus with arrows, Home/End, Escape and Tab out. The browser run found the panel body could not be scrolled by keyboard when nothing inside it takes focus (a deal with one form): the body now takes focus itself (`PanelBody`). |
| 2.4.6 / 2.4.10 Headings and labels | Fixed | Each stop of the round trip is a heading (h2 in the panel, h3 inside the Formy page's sections); repeated buttons name their form ("מיפוי שדות: …"); mapping selects name their field. |
| 2.4.7 Focus visible | Fixed | A 2px blue outline everywhere; fields add a 1px blue edge and a halo; menu items get an inset outline, not only a gray background. |
| 3.1.1 / 3.1.2 Language | Pass (source) | `lang="he" dir="rtl"` on every surface; emails, phone numbers and Latin names are isolated (`<bdi dir="ltr">`). |
| 3.3.1 / 3.3.3 Errors | Pass (source) | Field errors are connected with `aria-describedby` and announced (`role="alert"`); the code step says what to do next. |
| 4.1.2 Name, role, value | Fixed | The decorative phone is `aria-hidden` with a visible caption; status marks are `role="img"` with names; the switch says which form it turns on. Menu buttons pointed `aria-controls` at a menu that was not rendered yet; they now set it only while the menu exists. |
| Landmarks (best practice) | Fixed | The send and sign-in docks sat outside every landmark; each is now a named region ("שליחה", "חיבור ל-Formy"). The Formy page's sections pointed `aria-labelledby` at heading ids that did not exist; each section heading now carries its id. |
| 1.4.12 Text spacing | Fixed | With WCAG's spacing overrides, the recipient line of a long company name was cut off with an ellipsis; it now wraps at every width. Nothing else in the seven panel states is clipped. |
| 4.1.3 Status messages | Pass (source) | One polite live region per surface announces sign-in, sends, cancels and the return ("הטופס של שמרית נרקיס חזר מלא וחתום. 3 פרטים נוספו לכרטיס."). |
| 2.3.3 / reduced motion | Pass (source) | Under `prefers-reduced-motion` every animation and transition collapses to 1ms, presses stop scaling, and the return list, its checks and the spine show finished. |

## Not yet verified

- A browser run confirming the two fixes made after the 2026-10-25 re-run
  (the recipient line, the page sections' names), at the start of the
  2026-10-25 validation window.
- A keyboard-only round trip (sign in, send, decide a conflict) inside the
  real Fireberry frame, in Firefox, scheduled with the founder on
  2026-10-25.
- VoiceOver with Safari on the side panel and the Formy page (it needs the
  founder's consent on his Mac); NVDA with Chrome needs a Windows machine.
- Forced colors (Windows High Contrast).

## Known limitations

- The record's name in the panel header is truncated with an ellipsis when
  long; the full name is in its `title` and on the Fireberry card itself.
- The depicted phone can be scrolled with a pointer only; it is a picture
  (`aria-hidden`), and what it shows is stated in text beside it.
