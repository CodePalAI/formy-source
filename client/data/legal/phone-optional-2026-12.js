/**
 * The phone number becomes optional at sign-up (privacy §3.6).
 *
 * Until now the policy said sign-up needs a mobile number. From `effectiveIso`
 * the register form labels the field "(לא חובה)", social sign-ups are never
 * held for it, and the share page of a live form asks an account without a
 * number for one, which it can skip. The production switch is
 * FORMY_REGISTRATION_PHONE=optional, and it goes on no earlier than
 * `effectiveIso`: the policy promises 14 days' notice of a material change
 * (privacy §16), which test/unit/phone-optional-2026-12.test.ts holds.
 *
 * If the note goes live later than `publishedIso`, move both dates here; the
 * page and the test read them from this module.
 *
 * Tomer Gal (CTO) approved it on 2026-11-27, without counsel review. The record
 * is §10 of docs/legal/drafts-2026-10/README.md.
 */
export const PHONE_OPTIONAL_2026_12 = Object.freeze({
  publishedIso: '2026-11-28',
  publishedHe: '28 בנובמבר 2026',
  effectiveIso: '2026-12-12',
  effectiveHe: '12 בדצמבר 2026',
})
