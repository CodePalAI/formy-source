---
name: Formy for Fireberry
description: Fireberry's own record-page chrome with Formy precision in the details, Hebrew and right to left; Formy's palette and Rubik appear only inside the depicted phone.
colors:
  fb-white: "#ffffff"
  fb-gray-1: "#f9f9fb"
  fb-gray-2: "#f1f2f4"
  fb-gray-3: "#e2e3e9"
  fb-gray-4: "#d3d6df"
  fb-gray-5: "#c4c9d4"
  fb-gray-6: "#a7adbe"
  fb-gray-7: "#8a93a8"
  fb-gray-8: "#565f76"
  fb-gray-9: "#414858"
  fb-gray-10: "#16181d"
  fb-navy: "#25255b"
  fb-navy-tint: "#ececf3"
  fb-ocean: "#266fd9"
  fb-ocean-strong: "#1f58ad"
  fb-ocean-tint: "#e9f0fb"
  fb-ocean-edge: "#bed3f3"
  fb-green: "#20795b"
  fb-green-hover: "#1b684e"
  fb-green-press: "#165641"
  fb-green-mark: "#2ba179"
  fb-green-tint: "#ebf9f5"
  fb-green-edge: "#aeead6"
  fb-red: "#c03a3a"
  fb-red-mark: "#f14949"
  fb-red-tint: "#fef5f5"
  fb-red-edge: "#f9b8b8"
  fb-amber: "#915208"
  fb-amber-mark: "#c2720a"
  fb-amber-tint: "#fefaf5"
  fb-amber-edge: "#fbddb6"
  formy-mark: "#039be5"
  depiction-brand: "#2563eb"
  depiction-ink: "#25252f"
  depiction-ink-strong: "#15151c"
  depiction-ink-label: "#3a3a4d"
  depiction-ink-body: "#52526a"
  depiction-ink-muted: "#68687c"
  depiction-stroke: "#c6d4e5"
  depiction-stroke-soft: "#dbe5f1"
  depiction-sunken: "#f2f6fb"
  depiction-ask-fill: "#f7fbff"
  depiction-required: "#dc2626"
typography:
  headline:
    fontFamily: 'Arimo, Arial, "Segoe UI", system-ui, sans-serif'
    fontSize: "20px"
    fontWeight: 700
    lineHeight: "28px"
  title:
    fontFamily: 'Arimo, Arial, "Segoe UI", system-ui, sans-serif'
    fontSize: "16px"
    fontWeight: 700
    lineHeight: "22px"
  title-sm:
    fontFamily: 'Arimo, Arial, "Segoe UI", system-ui, sans-serif'
    fontSize: "15px"
    fontWeight: 700
    lineHeight: "20px"
  strong:
    fontFamily: 'Arimo, Arial, "Segoe UI", system-ui, sans-serif'
    fontSize: "14px"
    fontWeight: 700
    lineHeight: "20px"
  plain:
    fontFamily: 'Arimo, Arial, "Segoe UI", system-ui, sans-serif'
    fontSize: "14px"
    fontWeight: 400
    lineHeight: "20px"
  body:
    fontFamily: 'Arimo, Arial, "Segoe UI", system-ui, sans-serif'
    fontSize: "13px"
    fontWeight: 400
    lineHeight: "19px"
  meta:
    fontFamily: 'Arimo, Arial, "Segoe UI", system-ui, sans-serif'
    fontSize: "12px"
    fontWeight: 400
    lineHeight: "17px"
  label:
    fontFamily: 'Arimo, Arial, "Segoe UI", system-ui, sans-serif'
    fontSize: "12px"
    fontWeight: 400
    lineHeight: "16px"
  label-strong:
    fontFamily: 'Arimo, Arial, "Segoe UI", system-ui, sans-serif'
    fontSize: "12px"
    fontWeight: 700
    lineHeight: "16px"
  button:
    fontFamily: 'Arimo, Arial, "Segoe UI", system-ui, sans-serif'
    fontSize: "13px"
    fontWeight: 700
    lineHeight: 1
  button-lg:
    fontFamily: 'Arimo, Arial, "Segoe UI", system-ui, sans-serif'
    fontSize: "14px"
    fontWeight: 700
    lineHeight: 1
  code-digit:
    fontFamily: 'Arimo, Arial, "Segoe UI", system-ui, sans-serif'
    fontSize: "20px"
    fontWeight: 700
  depiction-heading:
    fontFamily: 'Rubik, "Segoe UI Hebrew", "Arial Hebrew", system-ui, sans-serif'
    fontSize: "21px"
    fontWeight: 700
    lineHeight: 1.25
  depiction-body:
    fontFamily: 'Rubik, "Segoe UI Hebrew", "Arial Hebrew", system-ui, sans-serif'
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.55
  depiction-label:
    fontFamily: 'Rubik, "Segoe UI Hebrew", "Arial Hebrew", system-ui, sans-serif'
    fontSize: "13.5px"
    fontWeight: 500
  depiction-input:
    fontFamily: 'Rubik, "Segoe UI Hebrew", "Arial Hebrew", system-ui, sans-serif'
    fontSize: "15px"
    fontWeight: 400
rounded:
  control: "4px"
  row: "6px"
  card: "8px"
  pill: "999px"
  depiction-device: "34px"
spacing:
  hair: "2px"
  xs: "4px"
  sm: "6px"
  md: "8px"
  lg: "10px"
  xl: "12px"
  gutter: "16px"
  page: "24px"
components:
  button-primary:
    backgroundColor: "{colors.fb-green}"
    textColor: "{colors.fb-white}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "32px"
  button-primary-hover:
    backgroundColor: "{colors.fb-green-hover}"
  button-primary-active:
    backgroundColor: "{colors.fb-green-press}"
  button-primary-disabled:
    backgroundColor: "{colors.fb-gray-5}"
    textColor: "{colors.fb-white}"
  button-send:
    backgroundColor: "{colors.fb-green}"
    textColor: "{colors.fb-white}"
    typography: "{typography.button-lg}"
    rounded: "{rounded.control}"
    padding: "0 16px"
    height: "40px"
    width: "100%"
  button-default:
    backgroundColor: "{colors.fb-white}"
    textColor: "{colors.fb-gray-10}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "32px"
  button-default-hover:
    backgroundColor: "{colors.fb-gray-1}"
  button-default-disabled:
    backgroundColor: "{colors.fb-gray-2}"
    textColor: "{colors.fb-gray-7}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.fb-gray-9}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "32px"
  button-ghost-hover:
    backgroundColor: "{colors.fb-gray-2}"
  button-link:
    backgroundColor: "transparent"
    textColor: "{colors.fb-ocean}"
    typography: "{typography.button}"
    padding: "0 2px"
    height: "24px"
  button-link-hover:
    textColor: "{colors.fb-ocean-strong}"
  button-danger-link:
    backgroundColor: "transparent"
    textColor: "{colors.fb-red}"
    typography: "{typography.button}"
    padding: "0 2px"
    height: "24px"
  button-icon:
    backgroundColor: "{colors.fb-white}"
    textColor: "{colors.fb-gray-10}"
    rounded: "{rounded.control}"
    size: "32px"
  channel-switch:
    backgroundColor: "{colors.fb-gray-2}"
    rounded: "{rounded.row}"
    padding: "2px"
  channel-option:
    backgroundColor: "transparent"
    textColor: "{colors.fb-gray-8}"
    typography: "{typography.label-strong}"
    rounded: "{rounded.control}"
    padding: "0 8px"
    height: "30px"
  channel-option-selected:
    backgroundColor: "{colors.fb-white}"
    textColor: "{colors.fb-navy}"
  channel-option-disabled:
    textColor: "{colors.fb-gray-6}"
  field-label:
    textColor: "{colors.fb-gray-9}"
    typography: "{typography.label-strong}"
  input:
    backgroundColor: "{colors.fb-white}"
    textColor: "{colors.fb-gray-10}"
    rounded: "{rounded.control}"
    padding: "6px 10px"
    height: "32px"
  code-cell:
    backgroundColor: "{colors.fb-white}"
    textColor: "{colors.fb-gray-10}"
    typography: "{typography.code-digit}"
    rounded: "{rounded.row}"
    height: "44px"
  chip:
    backgroundColor: "{colors.fb-gray-2}"
    textColor: "{colors.fb-gray-9}"
    typography: "{typography.label-strong}"
    rounded: "{rounded.pill}"
    padding: "0 8px"
    height: "20px"
  chip-sent:
    backgroundColor: "{colors.fb-ocean-tint}"
    textColor: "{colors.fb-ocean-strong}"
  chip-opened:
    backgroundColor: "{colors.fb-navy-tint}"
    textColor: "{colors.fb-navy}"
  chip-done:
    backgroundColor: "{colors.fb-green-tint}"
    textColor: "{colors.fb-green}"
  chip-warn:
    backgroundColor: "{colors.fb-amber-tint}"
    textColor: "{colors.fb-amber}"
  chip-muted:
    backgroundColor: "{colors.fb-gray-2}"
    textColor: "{colors.fb-gray-8}"
  note:
    backgroundColor: "{colors.fb-gray-1}"
    textColor: "{colors.fb-gray-9}"
    typography: "{typography.meta}"
    rounded: "{rounded.card}"
    padding: "10px 12px"
  note-warn:
    backgroundColor: "{colors.fb-amber-tint}"
    textColor: "{colors.fb-amber}"
  note-danger:
    backgroundColor: "{colors.fb-red-tint}"
    textColor: "{colors.fb-red}"
  note-info:
    backgroundColor: "{colors.fb-ocean-tint}"
    textColor: "{colors.fb-ocean-strong}"
  menu:
    backgroundColor: "{colors.fb-white}"
    rounded: "{rounded.card}"
    padding: "4px"
  menu-item:
    textColor: "{colors.fb-gray-10}"
    rounded: "{rounded.row}"
    padding: "6px 10px"
    height: "36px"
  menu-item-active:
    backgroundColor: "{colors.fb-gray-2}"
  panel-header:
    backgroundColor: "{colors.fb-white}"
    textColor: "{colors.fb-gray-10}"
    typography: "{typography.title-sm}"
    padding: "8px 12px 8px 8px"
    height: "56px"
  record-glyph:
    backgroundColor: "{colors.fb-gray-2}"
    textColor: "{colors.fb-gray-9}"
    rounded: "{rounded.card}"
    size: "32px"
  form-pick:
    backgroundColor: "{colors.fb-white}"
    textColor: "{colors.fb-gray-10}"
    typography: "{typography.strong}"
    rounded: "{rounded.card}"
    padding: "10px 10px 10px 12px"
  form-pick-icon:
    backgroundColor: "{colors.fb-ocean-tint}"
    textColor: "{colors.fb-ocean}"
    rounded: "{rounded.card}"
    size: "32px"
  track-stop-title:
    textColor: "{colors.fb-gray-10}"
    typography: "{typography.strong}"
  track-stop-title-ahead:
    textColor: "{colors.fb-gray-8}"
    typography: "{typography.plain}"
  track-stop-meta:
    textColor: "{colors.fb-gray-8}"
    typography: "{typography.meta}"
  track-node-ring:
    backgroundColor: "{colors.fb-white}"
    rounded: "{rounded.pill}"
    size: "12px"
  track-node-done:
    backgroundColor: "{colors.fb-green-mark}"
    textColor: "{colors.fb-white}"
    rounded: "{rounded.pill}"
    size: "16px"
  track-node-attention:
    backgroundColor: "{colors.fb-amber-mark}"
    textColor: "{colors.fb-white}"
    rounded: "{rounded.pill}"
    size: "16px"
  track-node-error:
    backgroundColor: "{colors.fb-red-mark}"
    textColor: "{colors.fb-white}"
    rounded: "{rounded.pill}"
    size: "16px"
  track-spine:
    backgroundColor: "{colors.fb-gray-4}"
    width: "2px"
  track-spine-done:
    backgroundColor: "{colors.fb-green-mark}"
    width: "2px"
  return-row:
    rounded: "{rounded.row}"
    padding: "5px 6px"
  return-row-label:
    textColor: "{colors.fb-gray-8}"
    typography: "{typography.label}"
  return-row-value:
    textColor: "{colors.fb-gray-10}"
    typography: "{typography.strong}"
  return-row-value-same:
    textColor: "{colors.fb-gray-9}"
    typography: "{typography.plain}"
  return-row-mark:
    textColor: "{colors.fb-green-mark}"
    size: "14px"
  conflict-card:
    backgroundColor: "{colors.fb-amber-tint}"
    textColor: "{colors.fb-gray-10}"
    rounded: "{rounded.card}"
    padding: "10px 12px"
  conflict-label:
    textColor: "{colors.fb-amber}"
  pdf-chip:
    backgroundColor: "{colors.fb-white}"
    textColor: "{colors.fb-gray-9}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "2px 10px"
    height: "26px"
  pdf-chip-attached:
    backgroundColor: "{colors.fb-green-tint}"
    textColor: "{colors.fb-green}"
  note-line:
    textColor: "{colors.fb-gray-8}"
    typography: "{typography.label}"
  dock:
    backgroundColor: "{colors.fb-white}"
    padding: "12px 16px 14px"
  dock-recipient:
    textColor: "{colors.fb-gray-8}"
    typography: "{typography.meta}"
  dock-plan:
    textColor: "{colors.fb-gray-8}"
    typography: "{typography.meta}"
  dock-plan-warn:
    textColor: "{colors.fb-amber}"
  history-row:
    rounded: "{rounded.row}"
    padding: "8px"
    height: "48px"
  history-row-hover:
    backgroundColor: "{colors.fb-gray-1}"
  sheet:
    backgroundColor: "{colors.fb-white}"
    rounded: "{rounded.card}"
    padding: "16px"
  page-nav-item:
    textColor: "{colors.fb-gray-9}"
    rounded: "{rounded.row}"
    padding: "8px 12px"
    height: "40px"
  page-nav-item-current:
    backgroundColor: "{colors.fb-navy-tint}"
    textColor: "{colors.fb-navy}"
  page-nav-count:
    backgroundColor: "{colors.fb-amber}"
    textColor: "{colors.fb-white}"
    rounded: "{rounded.pill}"
    padding: "0 6px"
  filter:
    backgroundColor: "{colors.fb-white}"
    textColor: "{colors.fb-gray-9}"
    rounded: "{rounded.pill}"
    padding: "0 12px"
    height: "32px"
  filter-pressed:
    backgroundColor: "{colors.fb-navy}"
    textColor: "{colors.fb-white}"
  toggle-track:
    backgroundColor: "{colors.fb-gray-7}"
    rounded: "{rounded.pill}"
    width: "34px"
    height: "20px"
  toggle-track-on:
    backgroundColor: "{colors.fb-green}"
  meter-bar:
    backgroundColor: "{colors.fb-gray-2}"
    rounded: "{rounded.pill}"
    height: "8px"
  meter-fill:
    backgroundColor: "{colors.fb-green-mark}"
  meter-fill-warn:
    backgroundColor: "{colors.fb-amber-mark}"
  trial-recap:
    backgroundColor: "{colors.fb-navy}"
    textColor: "{colors.fb-white}"
    rounded: "{rounded.card}"
    padding: "12px"
  depicted-phone:
    rounded: "{rounded.depiction-device}"
    padding: "7px 7px 0"
    width: "236px"
    height: "360px"
  depiction-field-ask:
    backgroundColor: "{colors.depiction-ask-fill}"
    textColor: "{colors.depiction-ink}"
    typography: "{typography.depiction-input}"
  depiction-label-ask:
    textColor: "{colors.depiction-brand}"
    typography: "{typography.depiction-label}"
  depiction-submit:
    backgroundColor: "{colors.depiction-brand}"
    textColor: "{colors.fb-white}"
    height: "48px"
---

<!-- impeccable:design-schema 2; generatedAt: 2026-10-24T19:44:49Z; generationId: formy-fireberry-20261024T194449Z; scope: integrations/fireberry -->

# Design System: Formy for Fireberry

## Overview

**Creative North Star: "A Fireberry Feature, Built by Formy"**

The phrase is the build's own: the opening comment of `src/ui/base.css` says the panel should read "as a Fireberry feature built by Formy". The side panel (450×844, opening on the inline end of Fireberry's record page), the record component on Account and Opportunity cards, and the Formy page under Fireberry's top menu all wear Fireberry's record page: white sheets on a pale gray ground, hairline edges, Arimo at 12 to 16px, gray labels over near-black values, 4px controls and 8px cards. The values are the host's, captured from app.fireberry.com and the @fireberry/ds theme. Where a host value misses WCAG AA, the next darker stop of the same ramp stands in ("labels at gray 8, the action at green 10", in the file's words), so the chrome looks native and still reads.

Formy shows in the details, not in the colours. One vertical track draws each card's round trip, from the send (the first stop) to the card itself (the last). The answers come back written under the card's own field names. The send button names the person and the channel. The customer's form is drawn on a phone exactly as Formy renders it, in Formy's own palette and Rubik. That phone is the one place Formy's look appears. The root `DESIGN.md` licenses it: "Do depict a third-party app in its own colours and type, scoped to the depiction", recorded there as "a depicted third-party interface drawn in that interface's own colours and type". Here the roles are reversed: Fireberry is the host, and Formy is the depicted app. The root system stays authoritative for the Nuxt client; none of its tokens apply to this package's chrome.

Density is a working column's. The panel is one 16px-guttered column with 12 to 14px type, a 24px rail on the inline-start (right) edge carrying the track, and one dock pinned at the bottom. Motion is short and serves state: entries take 180 to 240ms on one custom ease-out, `cubic-bezier(0.23, 1, 0.32, 1)`; exits take 140ms; staggers step 40ms for rows and 60ms for track stops; presses settle to `scale(0.97)`; nothing grows from `scale(0)` except the spine's fill, which draws along its length. Under `prefers-reduced-motion` every animation and transition collapses to 1ms with no delay, presses stop scaling, and the return, the checks, and the spine appear finished.

**Key Characteristics:**
- Fireberry's gray ramp and five functional hues; Arimo at 400 and 700 only; 4px controls, 6px rows, 8px cards, pills only for status and filters.
- One green button per decision; navy marks where you are; ocean marks what you can follow or what has focus; amber waits on a person; red marks a failure.
- The round trip as a vertical track: a 2px spine, 12px rings, 16px filled discs whose glyphs draw in.
- The return written as Fireberry field rows, label over value, closed by the PDF chip and one note line.
- Formy's palette and Rubik confined to the depicted phone (`.fp`).
- Hebrew and right to left everywhere; Latin, digits, phones and emails isolated left to right.
- Flat surfaces separated by hairlines; one card lift, one menu pop, one dock shade.

## Colors

Fireberry's cool gray ramp carries everything; five functional hues each have one job, the three status hues (green, amber, red) come as pairs, a mark stop for graphics at 3:1 and a text stop for words at 4.5:1, and Formy's own colours stay inside the depicted phone.

### Primary
- **Action Green** (#20795B): the fill of the one primary button in view. In the panel that is the send button, whose label is built as `שליחה ${toName(firstName)} ${CHANNEL_WORD[channel]}` ("שליחה לשמרית בוואטסאפ"), or, signed out, "התחלה עם Formy", "שליחת קוד" and "חיבור". On the page it is "שמירת המיפוי", the background-sync key's "חיבור", "אישור" for a member waiting for approval, and the plan's upgrade. White on it reads 5.3:1. It is also the toggle's on track, the `accent-color` of native controls, and the text of the done chip and the attached PDF chip.
- **Action Green Hover** (#1B684E) and **Action Green Press** (#165641): the primary button's hover and pressed fills.
- **Done Green** (#2BA179): a mark, not a text colour (3.2:1). It fills the done stop's disc and the spine's reached segments, draws the check beside each written field, and fills the meters.
- **Done Tint** (#EBF9F5) and **Done Edge** (#AEEAD6): the done chip's ground, the attached PDF chip, and the brief wash behind a field row as it lands.

### Secondary
- **Stage Navy** (#25255B): Fireberry's stage-bar navy, meaning "where you are". It rings the current stop, rings the stop waiting on the customer, edges and inks the selected channel, edges a selected workspace, inks the current section of the Formy page, fills the pressed activity filter, and inks the "נפתח" chip. Its one filled surface is the trial recap card.
- **Stage Tint** (#ECECF3): the current stop's 4px halo, the current page section's ground, the "נפתח" chip's ground.

### Tertiary
- **Link Ocean** (#266FD9, 4.8:1): links and link buttons ("טופס אחר", "שינוי", "המסמך החתום", "ניסיון נוסף") and every focus indication: the 2px outline, a focused field's edge, the active code cell and its caret.
- **Link Ocean Strong** (#1F58AD): link hover, and text on ocean tint (the "נשלח" chip, information notes).
- **Ocean Tint** (#E9F0FB) and **Ocean Edge** (#BED3F3): the form icon tile, the sent chip, the focus halo, information notes; the edge is also the text-selection colour.

### Status
- **Decision Amber** (#915208 text, 6.2:1; #C2720A mark, 3.7:1): something waits on a person. The mark fills the stop that needs a decision and a meter at 90% of its limit; the text names the field in the conflict card, inks the "מחכה להחלטה", "ממתין לאישור" and "שליחה מושהית" chips, fills the page's count pill (its `aria-label` ends "דורשים טיפול"), and colours the dock's plan line when a trial has three days or fewer left, when the signed-document limit is reached, or when sending is locked. Amber notes also carry trouble where nothing is lost: the soft lock, a partial write to the card, a request list that did not load, a code that could not be sent, a key Fireberry rejected.
- **Decision Tint** (#FEFAF5) and **Decision Edge** (#FBDDB6): the conflict card, warning notes and the warning chip's edge.
- **Failure Red** (#C03A3A text, 5.4:1; #F14949 mark, 3.6:1): the mark is for failures only: the failed stop, an invalid field's edge, a wrong code's cells, a field that could not be written, a danger note's icon. The text stop carries error messages, the danger links ("ביטול הבקשה", "ניתוק…", "דחייה", "הסרת גישה"), the danger zone on the Formy page, and the PDF glyph in the PDF chip.
- **Failure Tint** (#FEF5F5) and **Failure Edge** (#F9B8B8): danger notes, the invalid field's halo, the danger zone's edge.

### Neutral
- **White** (#FFFFFF): sheets, the panel, the dock, cards, inputs.
- **Gray 1** (#F9F9FB): row and button hover, neutral notes, table heads.
- **Gray 2** (#F1F2F4): the Formy page's ground, the channel switch's track, the record glyph's tile, ghost and menu hover, neutral chips, meters.
- **Gray 3** (#E2E3E9): every hairline: header and dock edges, cards, menus, separators.
- **Gray 4** (#D3D6DF): the track's spine and default button edges.
- **Gray 5** (#C4C9D4): hover edges, the disabled primary fill, the test chip's dashed edge, scrollbars.
- **Gray 6** (#A7ADBE): the header's separating dot and a disabled channel's label.
- **Gray 7** (#8A93A8, 3.1:1): edges that must hold 3:1 (fields, code cells, selects, the toggle when off) and the ring of a stop still ahead. Never readable text; it inks only a disabled button's label.
- **Gray 8** (#565F76, 6.4:1): every label, meta line, time and caption; Fireberry's own label gray (#8A93A8) raised one stop for AA.
- **Gray 9** (#414858): secondary body text, field labels, ghost buttons, the "missing" line.
- **Gray 10** (#16181D): values, titles, body ink.

### Depicted Formy (inside `.fp` only)
- **Formy Action Blue** (#2563EB): the 1.5px dashed outline and the label of every field the customer will be asked, the checked box, and the submit button.
- **Formy inks** (#15151C strong, #25252F ink, #3A3A4D label, #52526A body, #68687C muted), **strokes** (#C6D4E5, #DBE5F1 for locked fields), **sunken** (#F2F6FB, locked fields), **ask fill** (#F7FBFF behind an asked field) and **required red** (#DC2626, the asterisk): Formy's own values from the root system, used only to draw the customer's form.
- **Formy Mark** (#039BE5): the asterisk logo, the maker's signature, at 16 to 28px: the header tile off a card, the account row of the header menu, the connect dock, the signed-out connect card, and the Formy page's brand tile. It is the only Formy colour outside the phone and never a UI colour.

### Named Rules
**The One Green Rule.** Action green fills one button per decision. The panel never shows two: the dock is either the send button or one step of connecting. "שליחת טופס נוסף מהכרטיס" and both conflict choices stay white.

**The Mark and Text Rule.** Each status hue, and the gray ramp, has a mark stop for discs, checks, edges and fills (green #2BA179, amber #C2720A, red #F14949, gray #8A93A8) and a darker text stop for words (#20795B, #915208, #C03A3A, #565F76). A mark is never set as readable text; gray 7 inks only a disabled button's label.

**The Depiction Rule.** Formy blue, Formy's inks and Rubik exist only inside `.fp`, the depicted phone; nothing there leaks into the Fireberry chrome around it.

## Typography

**Display Font:** none; the largest step is the Formy page's 20px headline.
**Body Font:** Arimo, self-hosted as Hebrew and Latin subsets of a 400–700 variable font with `font-display: swap`, falling back to Arial, Segoe UI and system-ui.
**Label/Mono Font:** the `ui-monospace` stack, only for the personal link field.
**Depicted Font:** Rubik (300–800), only inside the depicted phone.

**Character:** Arimo is the face of Fireberry's record page and is metric-compatible with Arial; it sets Hebrew and Latin evenly at small sizes, and the panel's hierarchy comes from five size steps (12 to 16px) and two weights. Figures are tabular everywhere (`font-variant-numeric: tabular-nums` on the root), so times, counts and phone numbers align.

### Hierarchy
- **Headline** (700, 20px, 28px): the Formy page's section heads and the signed-out connect card.
- **Title** (700, 16px, 22px): quiet states ("פתחו כרטיס לקוח או עסקה") and the `t-title` class.
- **Title small** (700, 15px, 20px): the panel header's record name, one line with an ellipsis and the full name in its `title`; sheet heads on the page.
- **Strong** (700, 14px, 20px): stop titles, the recommended form's name, written values in the return and the conflict, the trip head, and the panel's section heads ("בקשות קודמות בכרטיס", "פעילות אחרונה").
- **Plain** (400, 14px, 20px): a stop still ahead; a value that was already right in the card.
- **Body** (400, 13px, 19px): the "missing" line, quiet-state text, the dock's connect sentence.
- **Meta** (400, 12px, 17px): stop meta, the reason under the form, the phone's caption, the recipient line, the plan line, notes.
- **Label** (400, 12px, 16px): field labels in the return, the conflict's column heads, times, the header's object and status, the PDF chip and the note line.
- **Label strong** (700, 12px, 16px): chips, channel options, form field labels.
- **Buttons** are 13px bold on a line height of 1 (14px at the 40px size); the code digits are 20px bold. On the Formy page the brand name is 18px/24px bold and the count pill 11px/18px bold.

### Named Rules
**The Two Weights Rule.** Arimo is set at 400 and 700 only; no stylesheet in `src/ui` uses 500 or 600. Emphasis is the step from gray 8 to gray 10 and from 400 to 700, never a third weight.

**The Isolated Latin Rule.** Phone numbers, emails, codes, Latin names and countdowns inside Hebrew sit in `<bdi dir="ltr">` (the `Ltr` primitive), so they never reorder the sentence; a returned value that starts with a digit, a sign or a Latin letter and holds no Hebrew is isolated the same way. Fields that take Latin run left to right: phone and email fields are `dir="ltr"` with their text aligned to the end (the right, the panel's reading edge), and the code entry and the personal link field are laid out left to right. A Hebrew prefix stays glued to its Latin word inside a `nowrap` span ("ל-" before an email), and a Latin name takes "ל-" while a Hebrew one takes "ל" (`toName`).

## Layout

The panel is a three-row grid: a header of at least 56px, a body that scrolls, and the dock; one column, declared `minmax(0, 1fr)` so it may be narrower than any line inside it. The dock's own column is declared the same way. Content keeps one 16px gutter. The body is the `main` landmark and takes focus itself (`tabIndex` 0), so a keyboard can scroll it even when nothing inside it does; the dock is a named region (`section` labelled "שליחה" or "חיבור ל-Formy"), pinned by the grid rather than by fixed positioning.

The track is padded 16px 16px 4px. Each stop is a two-column grid, a 24px rail and the content 10px apart, with 18px between stops (10px after a compact stop, 6px after the last). The spine runs down the rail's center, from 22px below a stop's top to 2px past its bottom, so it meets the next node. A stop's open content starts 10px under its head in the second column, which is why the compose station, the follow-ups and the return all hang off the rail. In the compose station the "missing" line sits 8px under the form row, the phone 14px under it, and the caption 10px under the phone, at most 300px wide and centered. The return's groups stand 8px apart and its rows 2px apart.

The record component is the same app, fixed to its card. Its header becomes "Formy" over "טפסים חתומים ל" plus the card's name ("כרטיס הלקוח", "כרטיס העסקה"), and every child of the body and of the dock is capped at 640px on the inline-start side, leaving the rest of a wide card empty.

The Formy page is a full-height grid on gray 2: a 64px white header (24px inline padding) over a 232px white section list and one working column padded 24px 28px 48px. Sections are at most 920px wide; sheets stack 16px apart with 16px bodies and 14px by 16px heads; rows inside them are at least 56px. Under 760px the section list moves above the column as wrapping items and key-value pairs stack.

### Named Rules
**The Shrinkable Column Rule.** At 200% zoom the 450px panel is 225 CSS px, and nothing may push it sideways. Under 340px the depicted phone steps aside (the caption and the "missing" line already say what it shows), the channel icons drop so the names fit, the rail narrows to 18px with an 8px gap, the track and dock gutters narrow to 10px, and long button labels wrap instead of widening the column. The recipient line wraps at every width; it is never cut off.

## Elevation & Depth

The system is flat and layered by hairlines: gray 3 edges separate the header, the cards, the menus and the dock, and gray 2 sets the page ground under white sheets. Shadows are few and named. One lifts a card off the sheet by a pixel, one floats menus, and one shades the dock upward so the body visibly scrolls under it. Every other "shadow" in the code is an edge or a focus ring drawn with `box-shadow`, not a lift.

### Shadow Vocabulary
- **Card lift** (`box-shadow: 0 1px 2px rgb(22 24 29 / 6%), 0 0 0 1px rgb(22 24 29 / 2%)`): the recommended form's row and the Formy page's sheets.
- **Menu pop** (`box-shadow: 0 12px 28px -8px rgb(22 24 29 / 22%), 0 2px 6px rgb(22 24 29 / 8%)`): menus only.
- **Dock shade** (`box-shadow: 0 -1px 0 var(--fb-gray-3), 0 -10px 24px -18px rgb(22 24 29 / 30%)`): the bottom dock, a hairline with a faint upward shade.
- **Primary seat** (`box-shadow: 0 1px 1px rgb(22 86 65 / 24%)`): under green buttons; removed when disabled.
- **Edges and rings, not lifts:** the selected channel (`0 1px 2px rgb(22 24 29 / 10%), 0 0 0 1.5px var(--fb-navy)`), the current stop's halo (`0 0 0 4px var(--fb-navy-tint)`), a focused field (`0 0 0 1px var(--fb-ocean), 0 0 0 4px var(--fb-ocean-tint)`), the active code cell (`0 0 0 3px var(--fb-ocean-tint)`), an invalid field (`0 0 0 3px var(--fb-red-tint)`), and the toggle's knob (`0 1px 2px rgb(22 24 29 / 25%)`).
- **Depicted device** (depiction only): the phone casts its own device shadow (`0 0 0 1px rgb(22 24 29 / 40%), 0 1px 0 1px rgb(255 255 255 / 6%) inset, 0 22px 40px -22px rgb(22 24 29 / 55%), 0 8px 14px -10px rgb(22 24 29 / 30%)`) and its form card Formy's own (`0 10px 24px -18px rgb(21 21 28 / 35%)`). These belong to the depicted object.

### Named Rules
**The Hairline First Rule.** A new surface separates with a gray 3 hairline before it reaches for a shadow, and it may use only the card lift, the menu pop or the dock shade. Focus and selection are drawn as edges, never as lift.

## Shapes

Corners come in three sizes and say what a thing is. 4px is for what you press or type into: buttons, inputs, selects, channel options, icon buttons. 6px is for rows inside a container: the channel switch's track, menu items, return rows, earlier-request rows, the page's section items, code cells. 8px is for things: the form row and its icon tile, the record glyph, notes, the conflict card, menus, page sheets, the QR frame, workspace options, the page's brand tile. Pills are for status and filters: chips, the PDF chip, filters, the toggle, meters, the count pill, scrollbar thumbs. Circles are for the track's nodes, the header's 3px separating dot, and the quiet state's small three-ring track. Borders are 1px; heavier strokes carry meaning: the 2px node rings and spine, the 2px focus outline, the selected channel's 1.5px navy edge, and the depicted phone's 1.5px dashed outlines. The depicted device has 34px top corners over a 27px screen, cropped flat at the bottom and masked out over its last 48px; inside it Formy's own shapes hold, 10px fields, a 16px card and a 12px submit, on a page drawn at 0.66 zoom.

### Named Rules
**The Three Corners Rule.** 4px for controls, 6px for rows, 8px for things; pills only for status and filters; circles only for track nodes. The phone's 34px device corners belong to the depiction and are not a radius for the chrome.

## Components

### Buttons
- **Shape:** gently squared (4px), 32px minimum height, 12px inline padding, 13px bold on a line height of 1, an optional 16px icon before the label (on the inline-start side) with a 6px gap. The large size is 40px with 16px padding and 14px type; full width (`btn--block`) for the dock's actions.
- **Primary:** action green with white text and the primary seat shadow; hover #1B684E, press #165641; disabled gray 5 with white text and no shadow. The send button is the large, full-width primary with the channel's icon, and while it works it says "שולחים…".
- **Default (secondary):** white with a gray 4 edge and gray 10 ink; hover gray 1 with a gray 5 edge; disabled gray 2, gray 7 ink, gray 3 edge. It carries "שליחת טופס נוסף מהכרטיס" (large, full width, with a plus), both conflict choices, "פתיחת Formy" and "ניהול המסלול ב-Formy".
- **Ghost:** transparent with gray 9 ink, gray 2 on hover: the header's 32px "תפריט Formy" icon button, "אחר כך", "חזרה", "ביטול". On the navy recap it turns white with a 12% white hover.
- **Link:** ocean, bold, 24px tall with 2px padding; hover ocean strong and underlined. The danger link is red (#C03A3A, hover #992E2E).
- **States:** every button presses to `scale(0.97)` over 120ms and changes colour over 160ms on the ease-out; busy swaps the icon for a 14px spinner (a 2px ring turning every 700ms) and dims the label to 85%; focus is a 2px ocean outline offset 2px. Under 340px a label longer than the line wraps at a 1.25 line height with 6px vertical padding.
- **The one filled red:** the owner's disconnect confirmation, "כן, לנתק", appears only after the "ניתוק…" link asks first.

### Channel switch
- **Style:** a radio group (`aria-label` "איך לשלוח") on a gray 2 track with a gray 3 edge, 2px padding and 6px corners; equal options, 30px tall, 12px bold gray 8 with the channel's icon: "וואטסאפ", "SMS", "מייל". "SMS" is there only where Formy can deliver one (`sms_available`); otherwise the track holds two options, and no plan line or meter mentions SMS.
- **State:** the selected option turns white with a 1.5px navy edge and navy ink; the selected channel is told by that edge, not by a shade of gray. A disabled option is gray 6 and explains itself in its title ("צריך מספר נייד", "צריך כתובת מייל"). Arrow keys move through enabled options with ArrowLeft going forward in RTL; Home and End jump to the ends.
- **More:** a 36px icon button beside the track opens a menu above it: "העתקת קישור", "קוד QR", "שליחה אליי לבדיקה". When one of those is the channel, the button takes a navy edge instead.

### Chips
- **Style:** 20px pills, 12px bold, 8px padding: gray 2 with gray 9 ink by default; "נשלח" and "הקישור מוכן" on ocean tint in ocean strong; "נפתח" on stage tint in navy; "בכרטיס" and "מולא ונחתם" on done tint in green; "מחכה להחלטה" on decision tint in amber with a decision edge; "בוטל" and "פג תוקף" muted (gray 2, gray 8, regular); "בדיקה" white with a dashed gray 5 edge, regular.
- **State:** a chip always states its status in words; colour only confirms it.

### Cards / Containers
- **Corner Style:** 8px.
- **Background:** white on white panels and on the gray 2 page; tinted only when the card is a state (the conflict card, notes).
- **Shadow Strategy:** the card lift for the form row and page sheets; none for notes and the conflict card.
- **Border:** a 1px gray 3 hairline; notes and the conflict card take their hue's edge.
- **Internal Padding:** 10px by 12px for notes and the conflict card; 10px for the form row (12px on its left, the inline end); 16px for sheet bodies.
- **Notes** set an icon beside 12px text: neutral (gray 1, gray 9), warn (decision tint and edge, amber text, amber mark icon), danger (failure tint and edge, red text, red mark icon), info (ocean tint and edge, ocean strong text). Their actions sit below as link buttons ("ניסיון נוסף").

### Inputs / Fields
- **Style:** a 12px bold gray 9 label above a 32px field with a 1px gray 7 edge at 4px corners, 6px by 10px padding, 13px text on an 18px line; hover darkens the edge to gray 8. Phone and email fields are `dir="ltr"` and aligned to the inline end.
- **Focus:** the edge turns ocean with a 1px ocean ring and a 4px ocean tint halo.
- **Error / Disabled:** an invalid field takes a red mark edge and a 3px failure tint halo, and its 12px red message is linked by `aria-describedby` and announced (`role="alert"`); hints are 12px gray 8.
- **Code entry:** six 44px cells at 6px corners with gray 7 edges and 20px bold digits, laid out left to right with an 8px gap after the third. The active cell takes an ocean edge, a 3px ocean tint halo and a blinking 2px ocean caret; a wrong code shakes the row by 3px over 300ms with red mark edges. One transparent input covers the cells (`autoComplete="one-time-code"`, numeric, six digits). Over it: "שלחנו קוד בן 6 ספרות ל-" and the email; under it: "הקוד תקף ל-" and the minutes, with the resend countdown isolated left to right.
- **Personal link:** a read-only field, left to right in the monospace stack at 12px, beside an "העתקה" button that becomes "הועתק".

### Navigation
- **Panel header:** 56px, white, a gray 3 hairline below. A 32px gray 2 tile at 8px corners holds the record's glyph (a person for an account, a briefcase for a deal, the Formy mark off a card); then the record's name, and under it the object and the card's status in gray 8 split by a 3px gray 6 dot ("לקוח", "חדש"); then the Formy menu, a ghost "…" icon button, once connected.
- **Menus:** at least 220px wide, 4px padding, 8px corners, a gray 3 edge, the menu pop; items are 36px rows at 6px corners, gray 2 on hover and when active, with an inset 2px ocean outline on keyboard focus; a checked item is bold; a second line is 12px gray 8; separators are gray 3. A menu opens over 180ms from `translateY(-4px) scale(0.97)` toward its trigger and closes over 140ms; it points `aria-controls` at itself only while it exists.
- **Formy page:** a 232px white section list with 40px items at 6px corners, gray 9 ink with an icon, gray 1 on hover; the current section is navy on stage tint and bold. An amber count pill marks a section with something waiting on a person.

### The round-trip track (signature)
- **Structure:** an ordered list (`ol.track`, labelled) of stops on a 2px gray 4 spine. Each stop is a heading (`h2` in the panel, `h3` inside the Formy page's start section) whose hidden prefix says its state: "הושלם:", "עכשיו:", "ממתין:", "דורש החלטה:", "נכשל:", "בהמשך:".
- **Nodes:** ahead is a hollow 12px ring, 2px gray 7, on white; current is a navy ring with a 4px stage-tint halo; waiting (on the customer) is the navy ring without the halo; done is a 16px green mark disc with a white check; attention is a 16px amber mark disc with a white "!"; error is a 16px red mark disc with a white "×". The glyphs are 10px with a 2.4 stroke and draw in over 200ms.
- **Text:** the title is 14px bold gray 10 (regular gray 8 when ahead), the time sits at the inline end in 12px gray 8, and the meta line sits under it in 12px gray 8. Actions follow as link buttons ("קישור חדש לתזכורת", "ביטול הבקשה", "המסמך החתום"). A compact stop puts title and meta on one line, "נפתח · יופיע כאן כשהקישור נפתח".
- **The round trip:** while composing, stop one, "שליחה", is current and open as the compose station; then "נפתח", "מולא ונחתם" and "בכרטיס" follow as compact stops, the last naming the card fields the answers will fill (`aheadCardLine`: the card's own labels, three at most, then "ייכנסו לכרטיס, עם PDF חתום והערה"). After sending the same four stops become "נשלח", "נפתח", "מולא ונחתם", and the card stop, whose title reports the outcome: "פרט אחד נוסף לכרטיס", "פרט אחד שונה ממה שבכרטיס", "הכרטיס כבר היה מעודכן", "העדכון לא הצליח".
- **Motion:** a reached segment fills green from the top over 220ms; node colours change over 180ms; both are delayed 60ms per stop.
- The Formy page's start checklist uses the same track for its five steps.

### The compose station
- **Form row:** the recommended form as a white card: a 32px ocean-tint tile with the document icon, the form's name (14px bold) over its one-line reason (12px gray 8, for example "לקוח חדש: קליטה עם כל הפרטים"), and, when the object has more than one form, a "טופס אחר" link button with a chevron that opens the form menu.
- **The missing line:** one sentence in the words a person says (`shortLabel` turns "טלפון נייד" into "טלפון"): "חסרים בכרטיס: …" or "חסר בכרטיס: …", or, when nothing is missing, "כל הפרטים כבר בכרטיס, אז נשאר רק לאשר ולחתום."
- **The phone and its caption:** the depicted phone (below), then a centered caption: "כך הטופס ייראה בטלפון של" and the customer's name, with "בקו מקווקו: מה שחסר בכרטיס." when fields will be asked.

### The send dock
- **Style:** white, the dock shade, padding 12px 16px 14px, 10px between rows. In the side panel the bottom padding is 54px: Fireberry floats its own round 36px button over the panel's bottom-left corner, and the dock's last row stays above it (the record component keeps 14px).
- **Rows:** the channel switch with "more"; the recipient line in 12px gray 8 (it wraps rather than cutting a long name off), "אל" with the name in bold gray 10, a middle dot and the number or email isolated left to right, with "שינוי" at the inline end; the large green send button; and one quiet line under it with the trial and the price, centered in 12px gray 8 and built from the plan matrix, never from this code: `${days} ימי ניסיון של ${planName} מתחילים בשליחה הראשונה ללקוח. בלי כרטיס אשראי, ואחר כך ${monthly} לחודש.` (amber when it warns).
- **Editing the recipient:** "שינוי" opens name, mobile and email fields, with "השינוי חל רק על השליחה הזו. הכרטיס בפיירברי לא משתנה." under them and "סיום" to close.
- **Signed out:** the same dock connects by code in one click: the Formy mark beside "חברו את Formy כדי לשלוח את הטופס הזה." (bold) and "התשובות והחתימה יחזרו לכרטיס.", the large primary "התחלה עם Formy", and quiet lines with link buttons ("מייל אחר", "אישור בחלון של Formy").
- **After a send:** the dock becomes one large default button, "שליחת טופס נוסף מהכרטיס".

### The return
- **Field rows:** Fireberry's own field row, a 16px mark column beside the card's label (12px gray 8) over its new value (14px bold gray 10), which wraps anywhere rather than truncating; 5px by 6px padding at 6px corners. The mark is a green check for a written field, a gray 7 check for one already right (its value regular gray 9), and a red mark "×" for a field that failed. Fields already right in the card fold behind one link, "ועוד N פרטים שכבר היו נכונים בכרטיס" ("ועוד פרט אחד שכבר היה נכון בכרטיס" for one).
- **Landing:** when the answers land, each row arrives over 220ms from 4px above, out of transparency, on a done-tint wash that clears by 60% of the move; rows step 40ms apart, eight at most, then the rest together; each check draws in 100ms after its row.
- **Ending:** the signed PDF as a chip, then the note as one line. The PDF chip is a 26px pill with a gray 3 edge, the red PDF glyph and 12px gray 9 text, "PDF חתום שמור ב-Formy", or, attached on the record component, a done-tint chip in green, "PDF חתום בקבצים של הכרטיס". The note line is 12px gray 8 with the note glyph: "נוספה הערה לכרטיס". Both arrive after the last row.
- **Conflict card:** a field that differs from the card stays open as a decision-tint card with a decision edge at 8px corners: the field's name in 13px bold amber, then both values plain, side by side, "בכרטיס עכשיו" and "בתשובה בטופס" (12px gray 8 over 14px bold gray 10), then two equal default buttons, "להשאיר כמו בכרטיס" and "לעדכן לתשובה". The stop's meta says why: "ערך שכבר בכרטיס לא נדרס בלי אישור. בחרו מה להשאיר:". Without permission to edit, the buttons give way to "מי שיש לו הרשאה לעדכן" plus the object's name, "יוכל להחליט."

### The depicted phone
- **What it is:** the customer's form drawn the way Formy's public form opens on a phone: 236px wide and 360px tall, a dark bezel with 7px padding, a notch, a clock, signal and battery marks, and a "formy.co.il" address bar, then a scrolling page drawn with `zoom: 0.66` (not a transform, so the scroll area is as tall as what is drawn). It is cropped at the bottom and masked out over its last 48px, never squashed.
- **What it shows:** what the card already knows, filled in; hidden fields left out; locked fields read-only on the sunken fill with a lock; every field the customer will be asked outlined with a 1.5px dashed Formy blue line on the ask fill, its label in Formy blue. It opens scrolled so the first asked field sits 40% down the screen, with the last known field above it. Inside: Rubik, Formy's inks and strokes, the red asterisk, the blue submit, and the phone field's "+972" picker with the national number left to right.
- **Access:** it is a picture: `aria-hidden`, unfocusable, with its facts in the caption and the missing line beside it. It enters over 240ms from 8px below at `scale(0.985)`, shimmers while the card loads, and steps aside under 340px.

### Earlier requests, quiet states and the page
- **History rows:** 48px buttons at 6px corners that bleed 8px past the gutter: the form's name (13px bold) over a 12px gray 8 meta line, the status chip at the inline end; gray 1 on hover; entering 40ms apart. Above them, "נשלחו מהכרטיס" or "בקשות קודמות בכרטיס" in 14px bold ink, under a gray 3 hairline.
- **Quiet states:** centered, with a small mark of the track itself (three 12px rings on a 2px gray 4 spine, the first navy with its halo), a 16px bold title and 13px gray 8 text no wider than 320px. Off a card: "פתחו כרטיס לקוח או עסקה", then "פעילות אחרונה".
- **Trial recap:** on days 10 and 13 of the trial, one navy card with white text: the days left in bold, what Formy already did in 12px white at 85%, "שדרוג עכשיו" and a ghost "אחר כך".
- **Page parts:** the toggle (a 34×20px track, gray 7 off, green on, a 16px white knob moving 14px over 180ms); activity filters (32px pills with a gray 4 edge; pressed is filled navy with white bold text); meters (8px gray 2 bars filled done green, amber at 90% of the limit, the width moving over 240ms); the mapping table (gray 1 head, gray 8 12px bold column names, 32px selects); key-value lists (160px term column in gray 8); and the owner's danger zone (a red-edged white card with a red head).

### Named Rules
**The Reached Segment Rule.** A segment of the spine turns green only when the stop after it has been reached; the last one fills only when the card is fully updated, so a decision still waiting leaves it gray.

**The Equal Choice Rule.** A conflict shows both values in the same plain weight and offers two equal default buttons; neither is green, neither is preselected, and the panel never leans toward overwriting the card.

**The Card's Own Words Rule.** The return names every field by the card's own label, and the ahead stop names the card fields the answers will fill; the panel never invents a field name.

## Do's and Don'ts

### Do:
- **Do** take every colour from the `--fb-*` palette in `src/ui/base.css`, and, where a Fireberry value misses AA, use the next darker stop of the same ramp, as gray 8 (#565F76) stands in for Fireberry's #8A93A8 labels.
- **Do** keep readable text at gray 8 or darker (only disabled controls go lighter) and keep gray 7 (#8A93A8) for edges and rings that need 3:1.
- **Do** give each decision one green button, and let the send button name the person and the channel ("שליחה לשמרית בוואטסאפ").
- **Do** draw a request as the four-stop track (2px gray 4 spine, 12px rings, 16px discs), fill a segment green only when the next stop is reached, and give every stop a hidden state word.
- **Do** write the return as label-over-value rows in the card's own labels, end it with the PDF chip and one note line, and keep a conflict open with both values plain and two equal default buttons.
- **Do** show every time in Israel time (`Asia/Jerusalem`): Formy's API sends instants, while Fireberry sends Israel local time (the SDK with no zone, and the v3 query's `createdon` with a `Z` it does not mean), so a Fireberry date is read by its date part only (`fireberryDate`).
- **Do** isolate phone numbers, emails, codes and Latin names in `<bdi dir="ltr">`, and keep a Hebrew prefix in the same `nowrap` run as its Latin word.
- **Do** declare the panel's and the dock's columns `minmax(0, 1fr)`, let the recipient line wrap at every width, and under 340px let long button labels wrap while the depicted phone and the channel icons step aside.
- **Do** keep a person's name, a price phrase ("ואחר כך 89 ₪ לחודש") and a closing instruction ("בחרו מה להשאיר:") whole on one line with no-break spaces, so a line never ends on half a name or leaves one word alone.
- **Do** make the panel body focusable and the dock a named region, and set `aria-controls` on a menu button only while its menu exists.
- **Do** move on `cubic-bezier(0.23, 1, 0.32, 1)`: entries in 180 to 240ms, exits in 140ms, staggers of 40ms for rows and 60ms for stops, presses at `scale(0.97)`; under reduced motion show the finished state at once.
- **Do** draw the customer's form inside `.fp` only, in Formy's palette and Rubik, 236px wide, cropped at the bottom, `aria-hidden`, with a caption that says what it shows.
- **Do** cap the record component's content at 640px.

### Don't:
- **Don't** set a heading or a title in ocean blue; section heads such as "בקשות קודמות בכרטיס" are ink, and ocean is for links and focus.
- **Don't** use Formy blue (#2563EB), Formy's inks or Rubik anywhere outside the depicted phone.
- **Don't** set readable text in gray 7 (#8A93A8) or in a mark stop (#2BA179, #C2720A, #F14949).
- **Don't** use amber for anything that is not waiting on a person or a recoverable trouble, and don't use red marks for anything but a failure.
- **Don't** fill a second button green beside the primary, and don't make either conflict choice green.
- **Don't** add a shadow beyond the card lift, the menu pop and the dock shade, and don't lift focus or selection; draw them as edges.
- **Don't** add a third Arimo weight or a display face.
- **Don't** pop anything in from `scale(0)` (the spine's fill grows from `scaleY(0)` because it draws a line along its length, not because an element appears), and don't keep any movement under `prefers-reduced-motion`.
- **Don't** truncate a returned value; it wraps.
- **Don't** carry the depicted device's 34px corners, bezel or shadows onto controls; they belong to the depiction.
