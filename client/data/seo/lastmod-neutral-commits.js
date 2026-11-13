/**
 * Commits that must not count as a freshness signal, listed by SHA.
 *
 * The forward-looking mechanism is the `Lastmod-Neutral: true` commit trailer
 * (see client/scripts/generate-sitemap-lastmod.mjs): a commit that says "this
 * changed chrome, not content" is skipped when dating a page. A trailer can
 * only be written while the commit is being authored, though, and rewriting
 * published history on `main` to add one is not an option. This list is the
 * retroactive equivalent — a reviewed, committed statement that a specific
 * already-published commit changed presentation rather than content.
 *
 * Why it matters: a site-wide cosmetic sweep touches every page SFC in one
 * commit, so without an exemption every URL in a family inherits that sweep's
 * date and the sitemap claims dozens of pages were rewritten that day. Google
 * verifies that on its next crawl — the page it re-fetches is materially the
 * page it already had — and is documented to respond by ignoring lastmod for
 * the property entirely. That costs the site the only per-URL crawl-priority
 * signal a sitemap carries.
 *
 * Add an entry ONLY when the commit's changes to page/data files are
 * presentational: utility-class tweaks, `tabindex`/ARIA attributes, glyph or
 * whitespace substitutions, formatter runs. A bulk copy tidy counts too when it
 * only rewords — dropping a filler phrase from thousands of characters of body
 * text is not a modification a re-crawl can detect. If a commit changed what a
 * page says, it belongs in the sitemap date — leave it out.
 *
 * SHAs may be abbreviated; they are matched by prefix. Prefer full SHAs.
 */
export const LASTMOD_NEUTRAL_COMMITS = [
  {
    sha: '1e75bfd475f0420ae930ba901122635d1278c539',
    subject: 'fix: hydrate public marketing CTA destinations consistently',
    reason: 'Presentation-only authentication readiness across 55 pages and two shared '
      + 'consumers. Anonymous markup and destination intent are unchanged; only the '
      + 'timing of personalized links changes. No editorial content changed.',
  },
  {
    sha: '593435c0d02d0c3c6a1ef2f7a6dbc1acda404fa7',
    subject: 'Merge hydration-safe marketing links across the public site',
    reason: 'Integrates the same mounted CTA presentation gate, including the newer '
      + 'Sheets, Monday and automation pages. Page changes are limited to authentication '
      + 'predicates and helper calls; metadata and body copy are unchanged.',
  },
  {
    sha: '6abf05c15a81f9ed863ce5133a04c6bc39cc067b',
    subject: 'QA: fix font over-fetch, horizontal overflow and mobile h1 scale',
    reason: 'Presentational sweep across 32 marketing page SFCs: mobile h1 type scale '
      + '(text-4xl -> text-3xl) and glyph substitutions that keep the preloaded font '
      + 'subset intact. No page changed what it says.',
  },
  {
    sha: 'f5028537192ac2f427ee9dadbcde77fad9767700',
    subject: 'fix(a11y): clear every axe violation across the public site',
    reason: 'Accessibility sweep: scrollable-region tabindex/role/aria-label on code and '
      + 'table blocks plus contrast-only colour steps (text-ink-400 -> text-ink-500). '
      + 'Markup and palette only.',
  },
  {
    sha: 'b0d36032d0b7e15657f50d0249ae8f721b645274',
    subject: 'fix(a11y): clear state- and viewport-dependent axe violations',
    reason: 'Follow-up accessibility sweep adding tabindex="0" to scrollable table '
      + 'wrappers across 23 page SFCs. Attributes only.',
  },
  {
    sha: 'd0ac39a965bbc967352c2ac96ead8e19bdb8f744',
    subject: 'Remove redundant Hebrew self-references from UI and template copy',
    reason: 'Wording tidy across the Hebrew catalogue: filler self-references such as '
      + '"טופס עברי" were dropped from copy that is already Hebrew. It rewrote 191 of the '
      + '211 template entries — collapsing /templates/{slug} onto one date — while removing '
      + 'an average of 29 characters from bodies averaging ~10,000 (0.3%). Nothing a '
      + 're-crawl would recognise as a changed page.',
  },
  {
    sha: '37b79e9c615d74856b2d075648d2dbad9c2ca868',
    subject: 'fix(rtl): stop numeric ranges rendering backwards in Hebrew copy',
    reason: 'Glyph substitution only: the en dash inside numeric ranges was replaced with '
      + 'a plain hyphen so bidirectional text stops reordering the two numbers. 42 lines '
      + 'across the blog catalogue, every one of them the same character swap. No '
      + 'sentence, claim or figure changed.',
  },
  {
    sha: 'a4a9b3f0f6c3bf3c9e8c95694f69b34ad94a9956',
    subject: 'perf(seo): stop 62 decorative glyphs defeating the preloaded font subset',
    reason: 'Decorative glyphs outside the preloaded font subset were replaced with the '
      + 'Hebrew words they already meant: the not-equal sign became the word for "is '
      + 'not". Same statement, one less webfont fetch. Presentation only.',
  },
  {
    sha: '877da5717cb5d4c43b0647cc980803e8031f3d91',
    subject: 'Standardize Hebrew account member terminology',
    reason: 'Terminology standardisation: "משתמש"/"משתמשים" became "חבר בחשבון"/"חברים '
      + 'בחשבון" so one noun is used for a seat across the site. Seven lines in the blog '
      + 'catalogue, each the same substitution. The billing units, limits and figures '
      + 'described are identical — nothing a re-crawl could detect as a changed page.',
  },
  {
    sha: 'd77a816db079f3537096b93e233bc7320b267d43',
    subject: 'Replace dashboard label with my forms',
    reason: 'A single UI label rename carried into prose ("לוח הבקרה" -> "הטפסים שלי") so '
      + 'the guide names the screen as the product now labels it. One line, no change to '
      + 'what the step does or says.',
  },
  {
    sha: '4d6c409e465df8a669435f6c728efbe731bba3b1',
    subject: 'Templates: move three field ids off their page\'s content anchors',
    reason: 'Renames three form-field ids, four lines across three content files '
      + '(form-1345-tax-year -> form-1345-report-tax-year, form-135-tax-year -> '
      + 'form-135-refund-tax-year, form-5329-attachments -> form-5329-attachment-files), '
      + 'so the form preview stops reusing the ids of the guide sections its jump links '
      + 'target. Every label, help text, option and section is unchanged; only `id` '
      + 'attributes differ — nothing a re-crawl could detect.',
  },
  {
    sha: '39ba67339a0c9f8bbb58e39ebbe52306ce6a9bca',
    subject: 'fix(templates): move employment-agreement and termination-letter field ids off their anchors',
    reason: 'Renames three form-field ids, four lines across two content files '
      + '(employment-agreement-salary -> employment-agreement-gross-salary, '
      + 'termination-letter-hearing -> -hearing-held, termination-letter-severance -> '
      + '-severance-entitlement), so the form preview stops reusing the ids of the guide '
      + 'sections its jump links target. Every label, help text, option and section is '
      + 'unchanged; only `id` attributes differ — nothing a re-crawl could detect.',
  },
]

export const LASTMOD_NEUTRAL_SHAS = LASTMOD_NEUTRAL_COMMITS.map((commit) => commit.sha.toLowerCase())

/**
 * True when `sha` (a full `%H` from git log) is covered by the list above.
 * Prefix matching so an abbreviated SHA in the list still resolves.
 */
export const isLastmodNeutralCommit = (sha) => {
  const full = String(sha || '').toLowerCase()
  if (!full) return false
  return LASTMOD_NEUTRAL_SHAS.some((neutral) => full.startsWith(neutral))
}
