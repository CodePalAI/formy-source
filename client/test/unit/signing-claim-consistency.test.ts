import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  createSignatureDisclosure,
  DISCLOSURE_VERSION,
  DOCUMENT_DISCLOSURE_VERSION,
} from '../../lib/forms/composables/useSignatureCeremony.js'
import { SOCIAL_PROFILE_URLS } from '../../data/social-profiles.js'
import { AUTHOR_IDS, getAuthor } from '../../data/authors.js'
import { FORMY_PARENT_ORGANIZATION } from '../../lib/seo/global-jsonld.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path: string) => readFileSync(resolve(root, path), 'utf8')

const hebrew = JSON.parse(read('i18n/lang/he.json'))
const english = JSON.parse(read('i18n/lang/en.json'))

/**
 * What we tell a buyer — and what we tell a machine — about signing has to
 * match what the backend actually does.
 *
 * Two guards already exist and neither one covers these surfaces:
 *
 *   scripts/check-commercial-claims.sh deliberately skips `client/i18n/lang`,
 *   on the reasoning that gated product strings are not public claims. That
 *   is true of most of the file, but `pricing.plans.features.*` is rendered
 *   straight onto /pricing, so the exclusion left the loudest commercial copy
 *   on the site unguarded — and it drifted.
 *
 *   test/nuxt/signature-trust-copy.spec.ts bans the unsupported legal promises,
 *   but only sweeps the digital-signature and solution pages. /features was
 *   never in its file list.
 *
 * The drift that prompted this file: the Free card claimed identity
 * verification and "a completion certificate per document", while the
 * `includedEverywhere` list further down the very same page said the code
 * checks mailbox access rather than civil identity, and what the certificate
 * defaults to. A page that contradicts itself is a page a
 * buyer stops trusting, and an assistant quoting the card was repeating a
 * claim the renderer disproves.
 */
describe('the signing claims on public marketing copy', () => {
  it('does not advertise an unsubstantiated security audit service on the enterprise card', () => {
    const enterpriseCard = read('components/pages/pricing/CustomPlan.vue')
    expect(enterpriseCard).not.toContain('pricing.enterprise_plan.features.security_audits')
    expect(enterpriseCard).toContain('pricing.enterprise_plan.features.priority_support')
    expect(enterpriseCard).toContain('pricing.enterprise_plan.features.two_factor_auth')
  })

  // SubmissionPdfRenderer::shouldIncludeCertificate() returns
  // `! empty($settings['include_signature_certificate'])`. New forms get the
  // setting on (Form::booted, since 922b5917a; SigningSafetyDefaultsTest), but
  // owners can turn it off and forms created earlier keep their own setting.
  // So "a certificate for every document" is false, not merely loud.
  it('does not promise a completion certificate on every document', () => {
    const claims = [
      ['he', hebrew.pricing.plans.features.evidence_trail],
      ['en', english.pricing.plans.features.evidence_trail],
    ] as const

    for (const [name, copy] of claims) {
      expect(copy, `evidence_trail missing from ${name}.json`).toBeTypeOf('string')
      expect(copy, name).not.toMatch(/לכל מסמך|per document|every document/i)
    }

    // The honest framing is the one pricing.vue already renders: on by default
    // for new forms, and something the owner can turn off.
    expect(hebrew.pricing.plans.features.evidence_trail).toMatch(/כברירת מחדל בטפסים חדשים/)
    expect(english.pricing.plans.features.evidence_trail).toMatch(/on by default for new forms/i)
  })

  // SignerIdentityService mails a code to an address. Possession of a mailbox
  // is not civil identity and is not authority to sign for an organization —
  // which is exactly the inference a regulated buyer would draw from the word
  // "identity", and exactly the claim they would rely on.
  it('does not sell the one-time code as civil identity verification', () => {
    expect(hebrew.pricing.plans.features.signer_otp).not.toMatch(/אימות זהות/)
    expect(english.pricing.plans.features.signer_otp).not.toMatch(/identity verification/i)

    // Say what it does check, so the bullet is still informative.
    expect(hebrew.pricing.plans.features.signer_otp).toMatch(/גישה לתיבה/)
    expect(english.pricing.plans.features.signer_otp).toMatch(/mailbox access/i)
  })

  it('keeps the free-plan FAQ consistent with the card above it', () => {
    expect(hebrew.pricing.faq.items.free.answer).not.toMatch(/אימות זהות/)
    expect(english.pricing.faq.items.free.answer).not.toMatch(/identity verification/i)
  })

  // signature-trust-copy.spec.ts bans the explicit statutory claim, and the
  // /features tree was not in the set of files it reads, so it survived on
  // index.vue and embed-forms.vue. Admissibility is decided by a court against
  // a specific document, and the law has three tiers of which we are only the
  // base one.
  //
  // Scope note, learned the hard way: this bans the *statutory* claim, not the
  // adjective. "חתימה דיגיטלית קבילה" on its own is established site
  // vocabulary across roughly eight feature pages and appears in the
  // digital-signature keyword list because it is a term Israelis actually
  // search. Widening this assertion to the bare phrase turns a trust guard
  // into a sitewide copy sweep, which is a different and much worse change.
  it('never claims admissibility under the electronic signature law under /features', () => {
    const dir = resolve(root, 'pages/features')
    for (const name of readdirSync(dir).filter((f) => f.endsWith('.vue'))) {
      const page = readFileSync(resolve(dir, name), 'utf8')
      expect(page, name).not.toMatch(/קביל לפי חוק חתימה אלקטרונית/)
    }
  })

  // WhatsApp is built but not provisioned for customers, and SMS reaches only
  // numbers with recorded permission; scripts/check-commercial-claims.sh draws
  // the line between *us* sending on a channel and *a user* forwarding a link
  // on one. The /features bullet sat on the wrong side of that line.
  it('does not imply Formy sends signing links over WhatsApp or SMS', () => {
    const page = read('pages/features/index.vue')
    expect(page).not.toMatch(/שליחת קישור לחתימה במייל, בוואטסאפ או ב-SMS/)
  })
})

describe('native manual signing reminder acknowledgements', () => {
  it.each([
    ['en', english, 'Reminder queued'],
    ['he', hebrew, 'התזכורת הוכנה לשליחה'],
  ])('describes preparation rather than delivery in %s', (_locale, messages, expected) => {
    expect(messages.signing.timeline.reminded).toBe(expected)
  })
})

/**
 * client/public/llms.txt is served verbatim at formy.co.il/llms.txt.
 *
 * Upstream's copy described the upstream product, linked that product's site
 * for help, docs and pricing, and listed its competitor comparison pages.
 * Inheriting it unchanged meant any automated reader that fetched it was told
 * Formy is a different company's product and was sent to that company's
 * support. The file now describes Formy alone and names no other form builder.
 *
 * This is a brand-accuracy contract on a file we already publish. It is not
 * an AI-visibility tactic: docs/seo/backlink-digital-pr-plan.md §10 records
 * the standing decision not to treat llms.txt as an optimization play, and
 * that decision stands.
 */
describe('the llms.txt we publish to automated readers', () => {
  const llms = read('public/llms.txt')

  it('describes Formy and never routes readers to the upstream product', () => {
    expect(llms).toMatch(/^# Formy/)
    expect(llms).toMatch(/formy\.co\.il/)
    expect(llms).not.toMatch(/opn\s?form/i)
  })

  it('tells assistants that Formy is not another product\'s hosted service', () => {
    expect(llms).toMatch(/not another form builder's hosted service/)
    expect(llms).toMatch(/does not carry the Formy name connects to another product's account/)
  })

  it('carries the capability boundaries an assistant would otherwise guess at', () => {
    expect(llms).toMatch(/not a registered certification authority/)
    expect(llms).toMatch(/does not verify civil identity/)
    expect(llms).toMatch(/include a completion certificate in the generated PDF by default/)
    expect(llms).toMatch(/not a guarantee that data cannot be altered/)
  })

  // Assistants guessed prices when this file withheld them. It now states them,
  // and test/unit/formy-facts.test.ts fails the moment one drifts from
  // api/config/plans.php, so the copy cannot go stale silently.
  it('dates its prices and points at the pages that render them live', () => {
    expect(llms).toMatch(/Checked on \d{4}-\d{2}-\d{2} against the live plan configuration/)
    expect(llms).toMatch(/https:\/\/formy\.co\.il\/pricing/)
    expect(llms).toMatch(/https:\/\/formy\.co\.il\/about/)
  })

  // Every link here is a promise that a crawler will follow. A 404 in this
  // file is a worse signal than an omission, and a link to another product's
  // site is how the upstream copy sent readers away. So the file links
  // formy.co.il and nothing else, with one deliberate exception (SEO + GEO plan
  // item #41, docs/seo/entity-facts.md): the links the site itself declares on
  // its Organization node, which tie the name to one entity. Those are the
  // official profiles (data/social-profiles.js) and the author's Person
  // profiles (data/authors.js), declared as `sameAs`, and the operator's own
  // site, declared as the `parentOrganization` url (CodePal at codepal.ai).
  // llms.txt names exactly those, no more and no fewer. Any other host still
  // fails here.
  it('links only to formy.co.il and to the entity links the site declares', () => {
    const entityProfiles = new Set([
      ...SOCIAL_PROFILE_URLS,
      ...AUTHOR_IDS.flatMap((id) => getAuthor(id).sameAs),
      FORMY_PARENT_ORGANIZATION.url,
    ])
    const links = (llms.match(/https?:\/\/[^\s)]+/g) ?? []).map((l) => l.replace(/[.,;]+$/, ''))
    expect(links.length).toBeGreaterThan(20)
    const external = links.filter((link) => !/^https:\/\/formy\.co\.il(\/|$)/.test(link))
    for (const link of external) {
      expect(entityProfiles.has(link), `${link} is neither formy.co.il nor a declared sameAs profile`).toBe(true)
    }
    expect(new Set(external)).toEqual(entityProfiles)
  })
})

/**
 * The consent text is the one piece of copy in the product that a signer is
 * asked to accept, and the only one whose exact wording is hashed into the
 * evidence record. It is therefore held to a stricter standard than marketing
 * copy: a loud claim on /pricing is a trust problem, but a loud claim here is
 * a claim we made *on the signer's behalf*, at the moment they were bound.
 *
 * The drift this file was extended to prevent (all three shipped, all three
 * removed together):
 *
 *   consentDisclosure called the record "secure" and "tamper-evident ... under
 *   the Electronic Signature Law, 5761-2001". "Secure" is not a loose
 *   adjective here — `חתימה אלקטרונית מאובטחת` is the statute's own middle
 *   tier, with four §1 criteria we have not been assessed against, so the word
 *   asserted a classification rather than describing a property. Citing the
 *   statute at the moment of consent compounded it.
 *
 *   The Hebrew drifted further than the English, promising the record was
 *   `בלתי ניתן לשינוי` — unalterable — where the English claimed only
 *   tamper-evident. Those are different promises: we detect a change, we do
 *   not prevent one. A reader of one locale was getting a stronger guarantee
 *   than a reader of the other, which is the failure mode a parity guard
 *   exists to catch.
 *
 *   consentLabel had the signer assert the signature was "as binding on me as
 *   a handwritten one" — a legal conclusion, scripted into their mouth, about
 *   the precise question a court would decide.
 *
 * Scope note, inherited from the /features guard above: these assertions are
 * pinned to the consent strings by key. They are deliberately not a sitewide
 * search for these words, because the words are legitimate elsewhere — the
 * product says "not a certified signature" and "does not prove legal validity"
 * in several places, and those disclaimers must stay sayable.
 */
describe('the consent wording an everyday signer accepts', () => {
  const disclosure = { he: hebrew.forms.signatureInput, en: english.forms.signatureInput }

  it('does not claim a status under the electronic signature law', () => {
    expect(disclosure.he.consentDisclosure).not.toMatch(/חוק חתימה אלקטרונית/)
    expect(disclosure.en.consentDisclosure).not.toMatch(/Electronic Signature Law/i)
  })

  // `מאובטחת` is the statutory tier. Reaching for it to mean "we encrypt
  // things" reads to a regulated buyer as the classification claim.
  it('does not describe the signature or its record as secure', () => {
    expect(disclosure.he.consentDisclosure).not.toMatch(/מאובטח/)
    expect(disclosure.en.consentDisclosure).not.toMatch(/secure/i)
  })

  // We hash what was approved. That detects a later edit; it does not stop one.
  it('promises detection of change, never prevention of it', () => {
    expect(disclosure.he.consentDisclosure).not.toMatch(/בלתי ניתן לשינוי|לא ניתן לשנות/)
    expect(disclosure.en.consentDisclosure).not.toMatch(/unalterable|cannot be (altered|changed)|immutable/i)

    expect(disclosure.he.consentDisclosure).toMatch(/לזהות שינוי/)
    expect(disclosure.en.consentDisclosure).toMatch(/change .* can be detected/i)
  })

  it('leaves the handwritten-equivalence conclusion to a court', () => {
    expect(disclosure.he.consentLabel).not.toMatch(/כמו חתימה בכתב יד/)
    expect(disclosure.en.consentLabel).not.toMatch(/handwritten/i)

    // Intent to be bound is the part that carries evidential weight, and it is
    // a statement of the signer's own state of mind rather than of the law's
    // effect, so it stays.
    expect(disclosure.he.consentLabel).toMatch(/תחייב אותי/)
    expect(disclosure.en.consentLabel).toMatch(/bind me/i)
  })

  it('does not sell the editor action as a full legal signature', () => {
    expect(hebrew.editor.signing.action_sign_help).not.toMatch(/משפטית/)
    expect(english.editor.signing.action_sign_help).not.toMatch(/legal signature/i)
  })

  // The document-backed ceremony appends "I agree to apply this ordinary
  // electronic signature ..." to the base paragraph. That sentence needs the
  // base to have established the antecedent; while the base claimed to be
  // secure and statutory, the composed disclosure contradicted itself inside
  // a single screen.
  it('names the tier once, and agrees with itself when a document is attached', () => {
    expect(disclosure.he.consentDisclosure).toMatch(/חתימה אלקטרונית רגילה/)
    expect(disclosure.en.consentDisclosure).toMatch(/ordinary electronic signature/i)

    expect(hebrew.document_template.consent_disclosure).toMatch(/רגילה/)
    expect(english.document_template.consent_disclosure).toMatch(/ordinary/i)
  })
})

/**
 * SignatureEvidenceBuilder stores `disclosure_hash` and `disclosure_version`
 * rather than the disclosure text itself, so the stored version string is the
 * only thing that says *which* wording a signer accepted. Edit the copy
 * without bumping the constant and every record made under the old wording
 * becomes indistinguishable from the new one — the evidence stops being able
 * to answer "what did they actually agree to?", which is the single question
 * it exists to answer, and the damage is retroactive and unrepairable.
 *
 * These fixtures pin the composed text to the version that shipped with it.
 * They run the real `createSignatureDisclosure`, so a change to how the
 * paragraphs are assembled trips the same wire as a change to the words.
 *
 * If this test fails and the copy change was intentional: bump
 * DISCLOSURE_VERSION / DOCUMENT_DISCLOSURE_VERSION in
 * lib/forms/composables/useSignatureCeremony.js, then update the hashes here.
 */
describe('the disclosure version pinned to the wording it describes', () => {
  const get = (bundle: unknown, path: string): string =>
    path.split('.').reduce<unknown>(
      (acc, key) => (acc as Record<string, unknown> | undefined)?.[key],
      bundle,
    ) as string

  const compose = (locale: 'he' | 'en', documentBacked: boolean) => {
    const bundle = locale === 'he' ? hebrew : english
    return createSignatureDisclosure((key: string) => get(bundle, key), { documentBacked })
  }

  const expected = {
    'he:base': ['he-v2', '6594a4f3355577ea79ca9b32debe4a8ef4102fa958c8333c5b5f429d303d97ae'],
    'he:doc': ['pdf-v2', 'f42d5163fcb3f09fe8c1d3bd3e38f8b5a51616d065304516bbe3a1bbb11f1cba'],
    'en:base': ['he-v2', 'e9137c2c99753dc5b5499dfa0f58e349f8fd810b1c0a251a850ef4c5b34ddf4d'],
    'en:doc': ['pdf-v2', '561173ef8c98274f5520b03d1c70ad5e6a5532b9e506dca2ec594cef8b34f095'],
  } as const

  for (const [label, [version, hash]] of Object.entries(expected)) {
    const [locale, kind] = label.split(':') as ['he' | 'en', 'base' | 'doc']

    it(`still matches the wording ${version} was minted for (${label})`, () => {
      const composed = compose(locale, kind === 'doc')
      const actual = createHash('sha256').update(composed.text, 'utf8').digest('hex')

      expect(composed.version).toBe(version)
      expect(
        actual,
        `The ${locale} ${kind} disclosure changed while ${version} stayed put. Bump the version constant in lib/forms/composables/useSignatureCeremony.js and re-pin this hash, or past evidence records will be indistinguishable from new ones.`,
      ).toBe(hash)
    })
  }

  // Guards the direction of the bump: the constants and the fixtures above
  // have to move together, so a half-applied rename is caught here rather than
  // in production evidence.
  it('exports the versions these fixtures were pinned against', () => {
    expect(DISCLOSURE_VERSION).toBe('he-v2')
    expect(DOCUMENT_DISCLOSURE_VERSION).toBe('pdf-v2')
  })
})

/**
 * Two further claims found by sweeping the Hebrew bundle rather than the
 * English one. That direction matters: the consentDisclosure drift above was
 * a case of the Hebrew promising more than the English, so a sweep that reads
 * only en.json cannot see the whole product.
 *
 *   The retention setting told form owners that signed submissions are kept
 *   because "the signature evidence is required under the Electronic Signature
 *   Law 5761-2001". That statute governs certification authorities, the
 *   signature tiers and their legal effect; it imposes no retention duty on a
 *   form vendor holding ordinary e-signature evidence. The sentence also
 *   covers Morning invoices, whose retention duty comes from tax bookkeeping
 *   rules rather than the signature law — so the citation was wrong even for
 *   the half of the sentence with a real obligation behind it. The behaviour
 *   is right and worth keeping; it just needed its actual reason, which is
 *   that deleting the row destroys the evidence.
 *
 *   The evidence certificate labelled its OTP events "Identity verification
 *   sent" and "Identity verified", while the settings screen two clicks away
 *   said "Mailbox access, not identity proof" and the pricing guard above
 *   already forced that same wording off the pricing card. The certificate is
 *   the surface where it matters most: it is read standalone by someone
 *   assessing the record, with none of the surrounding copy that qualifies it.
 *
 * The live code-entry screen uses the same access-only terminology as the
 * artifact: a one-time code is not an identity check in either context.
 */
describe('the signing claims on in-product copy', () => {
  it('does not cite the signature law as the reason signed rows are retained', () => {
    const retention = {
      he: hebrew.editor.form_settings.submission.retention_exempt_description,
      en: english.editor.form_settings.submission.retention_exempt_description,
    }

    expect(retention.he).not.toMatch(/חוק חתימה אלקטרונית/)
    expect(retention.en).not.toMatch(/Electronic Signature Law/i)

    // The real reason still has to be given, or the setting looks arbitrary.
    expect(retention.he).toMatch(/ראיות החתימה/)
    expect(retention.en).toMatch(/signature evidence/i)
  })

  // The keys are server-whitelisted in SignatureEvidenceBuilder's
  // ALLOWED_EVENT_TYPES and must not move; only the labels are ours to write.
  it('does not print a mailbox code as identity on the evidence certificate', () => {
    const events = {
      he: hebrew.editor.preview.pdf.certificate.events,
      en: english.editor.preview.pdf.certificate.events,
    }

    for (const key of ['identity_verification_sent', 'identity_verified'] as const) {
      expect(events.he[key], `he ${key}`).not.toMatch(/זהות/)
      expect(events.en[key], `en ${key}`).not.toMatch(/identity/i)

      // Still has to say what happened, or the certificate loses an event.
      expect(events.he[key], `he ${key}`).toMatch(/קוד אימות|קוד האימות/)
      expect(events.en[key], `en ${key}`).toMatch(/verification code/i)
    }
  })
})
