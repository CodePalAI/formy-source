---
version: 1
slug: "client-pages-onboarding-phone-vue"
primary_target: "client/pages/onboarding/phone.vue"
related_targets: ["client/components/pages/auth/components/AuthPhoneStep.vue","client/components/pages/auth/components/AuthWhatsAppPreview.vue","client/components/pages/auth/AuthEntryScaffold.vue","client/components/pages/auth/components/QuickRegister.vue"]
---

# Surface brief: Formy phone step (`/onboarding/phone` and the quick modal)

Mode: Operate with a persuasive core. Audience: a person who opened a Formy account a moment ago, usually with Google, Apple or Facebook, usually on a phone, while `auth.registration_phone` is `required`. Job: add one mobile number and continue to where they were going. This is the last step of sign-up, so it inherits the sign-up world (`.impeccable/surfaces/client-pages-register-vue.md`) and its scaffold, in an onboarding mode.

Constraints that bind every edit:
- Hard gate with no OTP. There is no skip and no way back into the app; the only exit is signing out. The brand mark is not a link here and there is no home link.
- The notice directly under the field is the WhatsApp consent (`welcome_v1` or `contact_v1`), always visible and referenced by `aria-describedby`. It is never merged into a terms line and never becomes a checkbox.
- `whatsapp_welcome_preview` decides the variant. Non-null: the welcome copy, the video reason and the message preview. Null: the contact copy and no video promise anywhere. The preview text stays Hebrew in every locale because it is the message Meta delivers; `first_name` and `topic` come from the server, and `poster_url` may be null.
- Stated purposes must be true today: the video (welcome only), support that recognises the number, no spam or sale. No security, recovery or alert claims, and no "update it in settings" until the settings field for the number ships. No error or notice may mention the video unless the welcome will be sent.
- Save with `POST /user/phone` `{ phone, whatsapp_notice }`, set the `['user']` query data from the answer, show the saved state briefly, then go to `phoneStepNext(route.query.next)` with replace. 422 errors show the server's Hebrew under the field; 429 shows the throttle copy.
- Events: `phone_step_viewed { surface }`, `phone_step_submitted`, `phone_step_saved`, `phone_step_failed { reason }`, `phone_step_signed_out`.
- The page autofocuses the field; nothing else does. The quick modal shows the same step compact, cannot be dismissed until the save or a sign-out, and never navigates.
- Light only, RTL page with an LTR number, 44px targets, reduced motion respected.

## Direction contract

THESIS: "Ask for one number by showing exactly what it buys." The page owns the moment the new account holder sees the WhatsApp message, with their own name and topic, that the number will receive, so the field reads as a delivery address rather than a data grab. It refuses the category's generic "verify your phone" form with a lock icon and stock reasons.

OWN-WORLD: The sign-up scaffold unchanged: white form column, Rubik, one 48px LTR phone field with its +972 segment and the notice under it, one brand action. The desk holds the same ink-950 phone as the sign-up stage, open on a WhatsApp chat from Formy on its beige wallpaper: one incoming bubble with the 16:9 video poster and a play glyph, the Hebrew body, the template footer and its URL button. The reasons sit under the phone in ink with heroicon marks. Contact variant: no phone, the reasons carry the desk.

STORY: The visitor understands the account exists and one field remains, believes the reason because the exact message (or the honest support reason) is in front of them, types a mobile number, presses "שמירה והמשך", sees it saved and lands where they were going.

FIRST VIEWPORT:
- Mobile 390: the 56px header with the brand mark, a quiet "צעד אחרון" label (welcome only, since the contact title already says it) and a 44px "התנתקות" button; the title in two lines, the sub, the autofocused field with its notice and the action, all above the fold. Below: the compact message preview (welcome only), the reasons and the privacy link.
- Desktop: the same stack in the start column; the desk holds the complete phone with the message arriving once and a caption under it. On laptop-height desks (1280px wide or more, 1000px tall or less) the reasons sit beside the phone so the whole desk stays in view; taller desks stack them under it. The contact variant puts the reasons alone on a 30rem paper tile under the same glow.
- Quick modal: the same step, compact; the message as one chat-list row, the reasons behind a disclosure, and the sign-out line.

FORM: Pinned by the phone contract and the coordinator ("a faithful WhatsApp message preview in the aside, compact below the button on mobile"); first and only candidate. No concept-seed key: a brief-pinned extension of the sign-up surface, code-led.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

Signature interaction: the message arriving. Desktop only, a 600ms beat after paint, the bubble rises in once over 520ms in CSS (no script needed to finish) and stays; reduced motion shows it in place. The saved state turns the action done green before the page moves on.

## Open
- The privacy policy's `#phone` anchor is added by the phone session.
- The client gate in `middleware/auth.js` (theirs) sends gated accounts here; until it lands, only direct visits reach the page.
