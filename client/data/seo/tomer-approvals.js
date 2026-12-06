/**
 * @fileoverview Pages whose text Tomer Gal approved himself, with the day.
 *
 * A page listed here says so in its provenance note: "תומר גל, שותף מייסד ו-CTO
 * ב-Formy, אישר את פרסום העמוד ב-<date>." (lib/seo/content-provenance-note.js,
 * the A line). No other record can make a page say he approved it: the
 * standing-approval records in data/editorial/ stay internal bookkeeping, and
 * no page renders them (docs/seo/decision-log/2026-11-27-authorship-narrow.md).
 *
 * The rules:
 *   - Add a page only after Tomer approved it himself, in his own words or by
 *     his own choice in his chat, with the day he did ('YYYY-MM-DD').
 *   - `digest` fingerprints the authored text he approved
 *     (scripts/seo/approval-digest.mjs). test/unit/tomer-approvals.test.ts
 *     fails when the page's authored text no longer matches it. A commit that
 *     changes approved text removes the page's entry in the same commit; it
 *     comes back only with his OK of the new text, under the new digest. An
 *     agent never refreshes a digest.
 *   - `commit` is the commit on main whose text he approved, as a record. The
 *     test reads only the digest.
 *   - `kind` is 'approved': he approved publication. 'edited' is for a page a
 *     record shows he edited himself; no page has one yet.
 *   - `scope` is 'page': the whole page's authored text. A partial approval is
 *     not recorded here and renders nothing.
 *
 * This file is not a lastmod source: the line it adds says who approved the
 * page, not what the page says.
 */
export const TOMER_APPROVALS = Object.freeze({
  // Approved 2026-11-27 07:18 IL (05:18:55Z) in his chat 1ec7b833
  // (docs/seo/decision-log/2026-11-25-gap-templates.md). Two of the six gap
  // templates: three changed after his approval, and he approved their current
  // text on 2026-12-01; the two-party agreement changed on 2026-12-02, and he
  // approved its new text that day (both below).
  '/templates/contract-addendum-form-template': Object.freeze({
    kind: 'approved',
    on: '2026-11-27',
    scope: 'page',
    commit: 'a6849d01dd90',
    digest: 'sha256:9ce2d1b88978e459ce664aab16c350ec942ba23844434630dadca4483baa3123',
  }),
  '/templates/simple-contact-form-template': Object.freeze({
    kind: 'approved',
    on: '2026-11-27',
    scope: 'page',
    commit: 'a6849d01dd90',
    digest: 'sha256:18a98c679c297cacc3c690ded097aca2b867931e7031ccb1c35a903c23785481',
  }),
  // Re-approved 2026-12-01 16:55 IL (14:55:15Z) in his chat 1b87ed7a, for their text at
  // main caa030377a61 (docs/seo/decision-log/2026-11-25-gap-templates.md).
  '/templates/annual-activity-registration-form-template': Object.freeze({
    kind: 'approved',
    on: '2026-12-01',
    scope: 'page',
    commit: 'caa030377a61',
    digest: 'sha256:92ffa30dfc85944e2f1dd326769fdabf1877715cd8fdd22a3dc625a1f00c6d49',
  }),
  '/templates/cosmetic-treatment-health-declaration-form-template': Object.freeze({
    kind: 'approved',
    on: '2026-12-01',
    scope: 'page',
    commit: 'caa030377a61',
    digest: 'sha256:5c002d45d671c9483ec836eed3cb217b51f8dccd67b8256745ea8e525382709e',
  }),
  '/templates/event-rsvp-form-template': Object.freeze({
    kind: 'approved',
    on: '2026-12-01',
    scope: 'page',
    commit: 'caa030377a61',
    digest: 'sha256:af537822f62c12432da8376aa350ea29603a526e4b7b856fe1eacb2afdf22c74',
  }),
  // Re-approved 2026-12-02 10:48 IL (08:48:46Z) in his chat 1b87ed7a, for its text
  // at 727268859bf7, after its paragraph on the NDA details form changed
  // (docs/seo/decision-log/2026-12-02-nda-template-lines.md). The digest is
  // computed from that text.
  '/templates/two-party-agreement-form-template': Object.freeze({
    kind: 'approved',
    on: '2026-12-02',
    scope: 'page',
    commit: '727268859bf7',
    digest: 'sha256:49353dacdd413d76e91edf7006d0edd3770bf591a59b1250c8a8d57d87fc8cad',
  }),
})

/** The approval of a page, or null. */
export function tomerApprovalFor(path) {
  const key = String(path ?? '').split(/[?#]/)[0].replace(/\/+$/, '') || '/'
  return Object.hasOwn(TOMER_APPROVALS, key) ? TOMER_APPROVALS[key] : null
}
