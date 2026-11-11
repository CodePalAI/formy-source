---
version: 1
slug: "src-surfaces-side-main-ts"
primary_target: "src/surfaces/side/main.ts"
related_targets: ["src/surfaces/side/app.tsx","src/surfaces/record/main.tsx","src/app/PanelApp.tsx","src/features/Track.tsx","src/features/Trip.tsx","src/features/Compose.tsx","src/features/SendDock.tsx","src/features/Connect.tsx","src/features/PanelHeader.tsx","src/features/Plan.tsx","src/ui/primitives.tsx","src/ui/base.css","src/ui/panel.css","src/preview/PhonePreview.tsx","src/preview/preview.css","src/features","src/ui","src/preview"]
---

# Formy for Fireberry — side panel (and record component)

Mode: Operate. Surface: the Fireberry side-menu component (450×844, full height, opens on the inline end in RTL; entry `src/surfaces/side/main.ts` with the app in `side/app.tsx`) and the record component that shares its core (Account + Opportunity cards). The package's design system is `integrations/fireberry/DESIGN.md`.

## Audience, job, proof
- A salesperson or office manager on a Fireberry card, mid-task. They send a form; they do not build one. Secondary: the owner who sets it up (global page). Third: the customer, who only ever sees Formy on a phone.
- Job: send the right form for this card in three clicks or fewer, then see it come back into the card.
- Proof the surface must show: what the card is missing, the form with the customer's own details already in it, and the round trip נשלח → נפתח → מולא ונחתם → בכרטיס, ending with answers in the card's own field names, the signed PDF and a timeline note.

## Constraints
- Hebrew/RTL only, IS 5568 / WCAG 2.1 AA, keyboard complete.
- Fireberry-native chrome; Formy's palette and Rubik only inside the depicted phone (DESIGN.md depiction rule).
- Never toast or write on load; the panel mounts on every Fireberry page at 0×0; minimal API calls.
- Clipboard API blocked (execCommand copy); popups allowed; no Google sign-in in the frame.
- Direction locked by the founder on 2026-10-24 on the decision page: A, the round-trip track (as built), chosen over B, a mirror of the card's fields, and C, a situation-first briefing, compared on the same six states and data at 450×844 (.impeccable/review/fireberry/alternatives/). The track was first taken unattended on 2026-10-18, when the founder had delegated design decisions.

## Direction contract
THESIS: The panel is this card's round trip, drawn as one vertical track: the send is the first stop and the card itself is the last. It refuses the category default of a form list, a send button and a history table.

OWN-WORLD: Fireberry's record page, recognisable with the words removed: white sheets on a #F1F2F4 ground, 4px controls and 8px cards, #E2E3E9 hairlines, Arimo at 12 to 16px in the panel (the Formy page adds 18 and 20) in two weights, #565F76 labels over #16181D values (Fireberry's #8A93A8 raised one stop for AA), #266FD9 for links and focus and never for a heading, the stage bar's navy for the current stop, the design system's success green at its AA stop (#20795B) for the single primary action, Fireberry's orange (its design system's warning; mark #C2720A, text #915208) for whatever waits on a person (a decision, a recoverable problem, a trial about to end), and red (mark #F14949, text #C03A3A) only for an error. The track is a 2px #D3D6DF spine: done is a 16px filled green disc with a drawn check, current (and waiting on the customer) a 12px navy ring, a decision a 16px filled orange disc, ahead a hollow 12px #8A93A8 ring. Formy blue and Rubik live only inside the depicted phone; Formy's asterisk (#039BE5) is the one identity mark in the chrome.

STORY: The rep opens the panel on שמרית's card and reads what is missing; the recommended form is already showing her details on a phone; one click sends it on WhatsApp; the track then moves by itself, and when she signs, the last stop opens and her answers land in the card's own field names, one by one, ending with the PDF chip and the note line.

FIRST VIEWPORT: 450×844. A 56px header: the record's name (isolated), its object and status in gray, and a quiet menu. Then the track: stop one, "שליחה", open as the compose station — the recommended form as a row with its one-line reason and a "טופס אחר" switch, one line of what the card is missing (the words a person says), then the depicted phone at 236px wide, prefilled and scrollable, the fields it will ask outlined in Formy blue. The phone owns the viewport; stops two to four follow it on the spine, one line each, the last naming the card fields the answers will fill. The send dock is pinned to the bottom: a three-way channel switch with "more" beside it, the recipient line, one full-width green button that names the person and the channel, and one quiet line under it with the trial and the price (the first real send starts the trial); signed out, the same dock connects by code in one click.

FORM: Round-trip track, number 3 on the ordered list of seven structures (1 situation-first ledger, 2 card-field mirror, 3 round-trip track, 4 phone-first stage, 5 conversation thread, 6 cross-card inbox, 7 three-step wizard). Seed key 05d2eee4.

SIGNATURE INTERACTION: the return. When a request completes, the spine fills green stop by stop (the fill draws along its length from scaleY(0), the one thing that grows from zero) and the last segment fills only once the card is fully updated; the stop opens, and the answers arrive as Fireberry's own field rows (the card's label in gray over the new value, which wraps), each with a check that draws in, 40ms apart (eight at most, then the rest together); values that were already right fold into one line. A conflict stays open as a card: both values plain and equal ("בכרטיס עכשיו" / "בתשובה בטופס"), with two equal-weight buttons, "להשאיר כמו בכרטיס" and "לעדכן לתשובה". The stop ends with the PDF chip and one note line ("נוספה הערה לכרטיס"). Motion grammar: entries 180–240ms on cubic-bezier(0.23, 1, 0.32, 1), staggers 40ms for rows and 60ms for stops, exits 140ms, presses scale(0.97), nothing pops in from scale(0); under reduced motion every animation and transition collapses to 1ms and the finished list shows at once.

FINISH: finish review 2026-10-24 (disposition fix, 8 material fixes, all closed); the founder waived a third verdict pass after the two verdict regressions were fixed; DESIGN.md and its sidecar for this package live in integrations/fireberry/. Review captures (git-ignored) in .impeccable/review/fireberry/states/. The app ships no raster assets; every icon is inline SVG.
