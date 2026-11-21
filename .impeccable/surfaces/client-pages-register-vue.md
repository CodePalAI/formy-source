---
version: 1
slug: "client-pages-register-vue"
primary_target: "client/pages/register.vue"
related_targets: ["client/pages/login.vue","client/components/pages/auth/AuthEntryScaffold.vue","client/components/pages/auth/components/RegisterForm.vue","client/components/pages/auth/components/SocialAuthButtons.vue"]
---

# Surface brief: Formy sign-up and sign-in (`/register`, `/login`)

Mode: Persuade for `/register`; `/login` is its calm twin on the same scaffold. Audience: non-technical Israeli small-business owners, mostly on phones, many arriving from Meta ads inside the Facebook or Instagram in-app browser. Job: open an account with Google, Apple, Facebook or email in as few taps as possible, already believing that Formy turns their paper forms into forms their customers fill and sign on a phone.

This extends the incumbent Formy world (Rubik, white and cool-ink sheets, brand-blue actions, one indigo/cyan glow, 14px paper tiles). It is not a rebrand. The previous page spent its desktop half on a pale panel with one bullet, stepped the Facebook button down to a smaller secondary, put a Google-only consent line under both providers and asked for consent a second time with a checkbox.

Constraints that bind every edit:
- No invented proof and no pricing reassurance: the "free to start / no credit card" strip was removed from these screens on purpose (2026-09-19) and stays out. Phones get one line of concrete product proof; from lg up the desk's stage shows the product at work, captioned as an illustration with sample details. The `public/img/customers` logos belong to upstream OpnForm and never appear.
- One consent line ("בהרשמה אתם מאשרים את תנאי השימוש ואת מדיניות הפרטיות", both phrases linked) covers every sign-up method and sits once, directly under the action group. The credentials submit sends `agree_terms: true` wherever `RegistrationPolicy::requiresTermsConsent()` applies; a closed self-hosted instance shows no consent. `/login` shows none.
- Every provider has identical geometry, in the order Google, Apple, Facebook, with the vendor's own mark and the vendor's Hebrew verb ("הרשמה באמצעות", "התחברות באמצעות"). Apple appears only when `services.apple.auth` is true.
- Embedded browsers (FB/IG/Messenger, TikTok, LinkedIn, Snapchat, generic webviews): Google cannot sign in there, so the working methods lead, Google opens a clear "open in your browser" panel instead of a dead end, OAuth runs as a full-page redirect rather than a popup, and One Tap stays off.
- Preserve `auth_entry_viewed`, `auth_method_selected`, field names (name, email, password), test ids (`register-page`, `login-page`, `register-intent`), invite, AppSumo, the closed self-hosted message, setup mode, the compact quick modal, 2FA, lazy reCAPTCHA, One Tap (anchored below the header), template intention, `signup_ref`, acquisition, the no-JS guarantee and zero hydration mismatches.
- Phone: `auth.registration_phone` off / optional / required shows `AuthPhoneField` between the name and the password (the password stays last, where password managers and the strength meter expect it); `auth.whatsapp_welcome` picks the notice under the field (`welcome_v1` or `contact_v1`), and both `phone` and `whatsapp_notice` go in the register payload. The field and its phone metadata load only when shown. The page must read right with and without the field.
- Light only. Mobile first viewport at 390x844 with the cookie banner open: H1, a one-line sub, every provider button and the start of the email path.

## Direction contract

THESIS: "Show the outcome beside a sign-up that asks for almost nothing." The page owns the moment a visitor watches a real Formy form get filled, signed and filed while one tap opens their account. It refuses the SaaS split of a pale panel with bullet proof points, and it refuses ranking the providers by size.

OWN-WORLD: A white form column on Formy's sheet, Rubik throughout, three identical white provider buttons with vendor marks, one brand-600 action. The desktop half is a cool "desk" (ink-50 to brand-tint) lit by a single indigo/cyan glow, holding an ink-950 phone with a real Formy public form, a paper-white signed-PDF tile with a brand seal, and a white notification card. Paper tiles at 14px, hairlines from the ink ramp, no pills except chips.

STORY: The visitor understands from one line that Formy gets their forms signed on the phone, believes it by watching their chosen (or a popular) template fill in Hebrew, sign, turn into "נחתם" and land as a signed PDF and a new response, and acts with one tap or an email; the button resolves into success before the next screen.

FIRST VIEWPORT:
- Desktop 1440: two columns, RTL. Start column (about 46%): H1 at the 2.25rem display step in two lines, a one-line sub, the optional intent tile, the three provider buttons at 48px, an "או" rule, the email field with the brand "המשך עם אימייל" action and the consent line. End column (about 54%): the stage at full height, the phone pushed toward the form so the landed group centres in the desk, the PDF tile (with Formy's asterisk struck as a seal) sliding out past its outer edge, the notification card landing at its top corner, and a one-line caption marking it as an illustration.
- Mobile 390: 56px header, H1 in two lines at 1.875rem, sub in one line, three provider buttons, the rule, the email field and action; consent and the one product-proof line under them; the compact cookie sheet below. No stage. Short phones (720px tall or less) step the title and button height down so the action stays above the sheet.

FORM: The coordinator's brief-pinned direction, refined; first and only candidate because the brief pins the world and the composition. The live stage beat the how-to videos (their dark title cards compete with the H1, the editor UI is illegible at aside scale, 1.2 to 1.4MB each). No concept-seed key: a brief-pinned direction on an extension of the incumbent world, code-led because no image generation is available.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

Signature interaction: the paper-to-signed stage. Desktop (lg and up) only, hydrated only when visible, started after the page is idle, played once in under six seconds, settled on its final frame, paused offscreen, aria-hidden; reduced motion shows the final frame.
Motion grammar: one CSS entrance for the form column (short staggered rise, exponential ease-out, no JS needed to finish), the stage, tactile presses on buttons, and the submit button morphing from loading to success. All of it off under `prefers-reduced-motion`.

## Open
- Phase 2: `/onboarding/phone` on the scaffold's onboarding mode and `AuthPhoneStep` inside the quick modal, built against the phone backend once it lands.
- The Apple button stays dark until the Apple backend publishes `services.apple.auth`.
