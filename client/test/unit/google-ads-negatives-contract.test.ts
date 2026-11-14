import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path: string) => readFileSync(resolve(root, path), 'utf8')
const readBytes = (path: string) => readFileSync(resolve(root, path))

const adsDir = '../docs/seo/google-ads/2026-09-12-signature-led'

/**
 * The negatives list in the Google Ads package is a trust artifact, not only a
 * budget control.
 *
 * Most of it is ordinary spend hygiene — `להורדה`, `word`, `קורס` are people
 * looking for a document or a class, not a product. But five of the terms are
 * there for a different reason, and docs/seo/decision-log/2026-09-12-signature-led-positioning.md
 * says so outright: `חתימה דיגיטלית מאושרת`, `כרטיס חכם`, `comsign`,
 * `personalid` and `תעודה אלקטרונית` are the certified-signature queries, and
 * "Bidding on these buys a click that cannot convert without overclaiming."
 * `חוק חתימה אלקטרונית` sits in the same class: it is the statutory question,
 * and signing-claim-consistency.test.ts already bans the matching promise in
 * site copy. Buying the click is the same claim made with money.
 *
 * So these six exist to keep the ad account saying what the site says. Drop
 * one and the campaign starts paying for visitors whose need we can only meet
 * by overstating what the product does — which is the failure the whole
 * repositioning was meant to prevent, arriving through the one surface no
 * reviewer reads.
 *
 * Why this needs a test rather than a comment: a negatives list is precisely
 * the thing that gets pruned under pressure. Impressions are low, or CPC is
 * up, someone opens the list, reads it as pure budget protection — which is
 * what a negatives list looks like if you have not read the decision log —
 * and removes the terms that are "blocking traffic". Every one of these six
 * blocks traffic. That is their entire job. Read as a cost control the list
 * is self-evidently too aggressive; read as a trust boundary it is exactly
 * right, and nothing in the file itself tells you which reading applies.
 *
 * What this guard cannot do, stated plainly: it cannot enforce the live Google
 * Ads account. That account is edited through a web UI, outside this repo,
 * and no test of ours runs against it. Someone can delete every negative in
 * the real campaign this afternoon and this file will stay green.
 *
 * What it does is narrower and still worth having. This package is the
 * canonical copy — the thing re-imported on rebuild and read when someone asks
 * what the campaign is supposed to be — and this guard makes removing a
 * trust-critical negative from it a red build with a named term, rather than a
 * quiet cleanup in a CSV nobody diffs. It defends the source of truth, not the
 * deployment of it.
 *
 * ---
 *
 * One thing here looks like a contradiction and is not. Three of these six
 * terms are blocked in paid while being targeted in organic, in
 * client/data/seo/keyword-map.json:
 *
 *   חוק חתימה אלקטרונית     -> /blog/approved-vs-regular-digital-signature
 *   חתימה דיגיטלית מאושרת   -> /blog/approved-vs-regular-digital-signature
 *   כרטיס חכם               -> /blog/digital-signature-for-lawyers
 *
 * All three map to `intent: informational`, and both posts are live. The split
 * is deliberate: an informational search gets an honest answer at zero
 * marginal cost, while the campaign declines to pay for a researcher who
 * cannot convert without us overclaiming. Reconciling the two sides destroys
 * value whichever way you go — delete from organic and free qualified traffic
 * is lost, delete from the negatives and the account starts buying the exact
 * clicks the positioning work exists to refuse.
 *
 * `כרטיס חכם` needs its own note, because the obvious check reports the wrong
 * answer. It is not itself a keyword in keyword-map.json: an exact-match
 * lookup returns zero hits and reads as "no organic overlap". It is a *phrase*
 * negative, so it subsumes the two longer keywords that are mapped —
 * `לשכת עורכי הדין כרטיס חכם` and `כרטיס חכם עורך דין חתימה` — and blocks any
 * query containing it. The overlap is real, and wider than the other two. It
 * simply does not survive a term-for-term comparison, which is the comparison
 * anyone auditing this list will reach for first.
 */

const TRUST_CRITICAL = [
  'חתימה דיגיטלית מאושרת',
  'כרטיס חכם',
  'comsign',
  'personalid',
  'תעודה אלקטרונית',
  'חוק חתימה אלקטרונית',
]

const PHRASE = 'Campaign Negative Phrase'
const BROAD = 'Campaign Negative Broad'

/**
 * Parse the column, not the file. A substring search over the raw text would
 * pass on a term that had drifted into the Campaign column, or been left in a
 * comment — the guard would be green while the import was wrong.
 */
function parseNegativesCsv() {
  const lines = read(`${adsDir}/2-negative-keywords.csv`)
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')

  const header = lines[0].split(',').map((cell) => cell.trim())
  const keywordAt = header.indexOf('Keyword')
  const criterionAt = header.indexOf('Criterion Type')
  expect(keywordAt, `no Keyword column in header: ${lines[0]}`).toBeGreaterThanOrEqual(0)
  expect(criterionAt, `no Criterion Type column in header: ${lines[0]}`).toBeGreaterThanOrEqual(0)

  return lines.slice(1).map((line) => {
    const cells = line.split(',')
    // A keyword containing a comma would shift every column after it and make
    // the parse above silently wrong. Google Ads would need it quoted; fail
    // loudly here instead of reading the wrong cell.
    expect(cells.length, `unexpected column count in row: ${line}`).toBe(header.length)
    return { keyword: cells[keywordAt].trim(), criterionType: cells[criterionAt].trim() }
  })
}

/**
 * In the paste file, match type is carried by the quoting convention the Ads
 * Editor understands: "quoted" is phrase, bare is broad.
 */
function parsePasteNegatives() {
  return read(`${adsDir}/paste-negatives.txt`)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .map((line) => {
      const quoted = line.startsWith('"') && line.endsWith('"') && line.length > 1
      return {
        term: quoted ? line.slice(1, -1) : line,
        criterionType: quoted ? PHRASE : BROAD,
      }
    })
}

describe('the Google Ads negatives list', () => {
  const csvRows = parseNegativesCsv()
  const csvTerms = csvRows.map((row) => row.keyword)

  // Per-term, so a failure names the term that went missing. A set comparison
  // here would report "sets differ" and leave the reader to work out which of
  // twenty-one lines mattered and why.
  describe('keeps the negatives that exist to protect a claim, not a budget', () => {
    for (const term of TRUST_CRITICAL) {
      it(`still blocks "${term}"`, () => {
        expect(
          csvTerms,
          `"${term}" is a trust-critical negative and is missing from 2-negative-keywords.csv. `
          + 'It blocks a certified-signature query the product cannot serve without '
          + 'overclaiming — see docs/seo/decision-log/2026-09-12-signature-led-positioning.md. '
          + 'If it was removed to buy impressions, that is the exact trade the '
          + 'decision log rejects.',
        ).toContain(term)
      })
    }
  })

  // Two files, one list. The CSV is the bulk import; the .txt is what gets
  // pasted into the Editor UI. Whichever one a person happens to open is the
  // one they will edit, and an edit to either alone splits the campaign from
  // its record without either file looking wrong on its own.
  describe('says the same thing through both upload paths', () => {
    const pasteRows = parsePasteNegatives()

    it('lists the same set of terms in the CSV and the paste file', () => {
      const inCsvOnly = csvTerms.filter((term) => !pasteRows.some((row) => row.term === term))
      const inPasteOnly = pasteRows
        .map((row) => row.term)
        .filter((term) => !csvTerms.includes(term))

      expect(inCsvOnly, 'in 2-negative-keywords.csv but not paste-negatives.txt').toEqual([])
      expect(inPasteOnly, 'in paste-negatives.txt but not 2-negative-keywords.csv').toEqual([])
    })

    // Match type is a real difference in what gets blocked: phrase blocks the
    // sequence, broad blocks the words in any order. Agreeing on the term set
    // while disagreeing on match type means the two paths block different
    // traffic, which is the harder version of the bug to notice.
    for (const row of pasteRows) {
      it(`agrees on match type for "${row.term}"`, () => {
        const csvRow = csvRows.find((candidate) => candidate.keyword === row.term)
        expect(csvRow, `"${row.term}" is not in 2-negative-keywords.csv`).toBeDefined()
        expect(
          csvRow!.criterionType,
          `paste-negatives.txt has "${row.term}" as ${row.criterionType === PHRASE ? 'phrase (quoted)' : 'broad (bare)'}, `
          + `but the CSV has it as ${csvRow!.criterionType}`,
        ).toBe(row.criterionType)
      })
    }
  })
})

/**
 * Google Ads Editor reads these CSVs as UTF-8 only when the BOM is present.
 * Without it the Hebrew imports as mojibake, and the failure surfaces in the
 * Ads UI rather than here. Any editor that "helpfully" re-saves the file can
 * strip those three bytes, and nothing else in this repo would notice.
 */
describe('the Google Ads CSVs', () => {
  for (const name of ['1-keywords.csv', '2-negative-keywords.csv', '3-responsive-search-ads.csv']) {
    it(`${name} still starts with a UTF-8 BOM`, () => {
      const bytes = readBytes(`${adsDir}/${name}`)
      expect(
        [bytes[0], bytes[1], bytes[2]],
        `${name} lost its UTF-8 BOM (expected ef bb bf). Google Ads Editor needs it to `
        + 'read the Hebrew keywords correctly; a re-save through an editor that strips '
        + 'it produces a file the import rejects.',
      ).toEqual([0xef, 0xbb, 0xbf])

      expect(read(`${adsDir}/${name}`).startsWith('\uFEFF'), name).toBe(true)
    })
  }
})

/**
 * The BOM check above is necessary and not sufficient, and the gap between
 * those two words is the whole reason this block exists.
 *
 * Google Ads Editor needs two independent byte-level properties from these
 * CSVs: the UTF-8 BOM, and CRLF line endings. A BOM assertion looks like it
 * covers the file's encoding integrity. It does not — it samples the one
 * property that cannot break the way this repo would break it. The root
 * .gitattributes sets `* text=auto`, so absent the scoped `* -text` beside
 * these files, git rewrites CRLF to LF on the way into the index. The BOM is
 * not a line ending and survives that rewrite untouched.
 *
 * Demonstrated rather than assumed: flattening 2-negative-keywords.csv from
 * CRLF to LF left all 31 assertions green, BOM intact, on a file Ads Editor
 * would reject. `split(/\r?\n/)` in the parser above is deliberately tolerant
 * of both endings, so nothing else here notices either.
 *
 * The protection is the scoped .gitattributes, and until now nothing asserted
 * that the protection was working. Deleting that file is a one-line change
 * that silently re-encodes all three CSVs on the next write, with every
 * existing check still passing.
 *
 * So: assert the property that can actually break, not the reassuring one
 * next to it.
 */
describe('the Google Ads upload files keep the line endings their importers expect', () => {
  const countByte = (name: string, byte: number) =>
    readBytes(`${adsDir}/${name}`).reduce((n, b) => (b === byte ? n + 1 : n), 0)

  const CR = 0x0d
  const LF = 0x0a

  for (const name of ['1-keywords.csv', '2-negative-keywords.csv', '3-responsive-search-ads.csv']) {
    it(`${name} is still CRLF-terminated on every line`, () => {
      const cr = countByte(name, CR)
      const lf = countByte(name, LF)

      expect(
        lf,
        `${name} has no line feeds at all, which means it is not the exported artifact.`,
      ).toBeGreaterThan(0)

      expect(
        cr,
        `${name} has ${lf} line feed(s) but ${cr} carriage return(s). Google Ads Editor `
        + 'expects CRLF; this file has been re-encoded to LF. The usual cause is the '
        + `scoped .gitattributes (\`* -text\`) in ${adsDir} being removed or narrowed, `
        + "which lets the root `* text=auto` rewrite line endings on the way into git. "
        + 'Note the UTF-8 BOM survives this unchanged, so the BOM assertions above stay '
        + 'green on a file the import rejects.',
      ).toBe(lf)
    })
  }

  for (const name of [
    'paste-keywords-digital-forms.txt',
    'paste-keywords-signature-forms.txt',
    'paste-negatives.txt',
    'paste-rsa-descriptions.txt',
    'paste-rsa-headlines.txt',
  ]) {
    it(`${name} stays LF-only for pasting into the Ads UI`, () => {
      expect(
        countByte(name, CR),
        `${name} picked up carriage returns. These files are pasted straight into the `
        + 'Google Ads web UI text areas, where a stray CR can be taken as part of the '
        + 'keyword text. Unlike the CSVs, these must not be CRLF.',
      ).toBe(0)
    })
  }
})

/**
 * And one level further up, the same shape again.
 *
 * The block above asserts the artifact; the scoped .gitattributes is what
 * keeps the artifact intact, and nothing asserts that. Deleting it is silent:
 * the bytes on disk do not change, so every check here stays green. The CRLF
 * assertions only notice later, when some unrelated edit causes git to
 * rewrite the file — by which point the change that caused it is merged and
 * the diff that re-encodes three CSVs belongs to someone who did not touch
 * the encoding.
 *
 * Verified rather than reasoned: removing docs/seo/.../.gitattributes and
 * running this file gives 39 passed, 0 failed.
 *
 * So ask git what it will actually do. `git check-attr text` reports the
 * effective attribute after the root `* text=auto` and every override have
 * been resolved:
 *
 *   with the scoped override    text: unset   (no conversion — correct)
 *   with it removed             text: auto    (CRLF will be flattened)
 *
 * That tests the protection's effect rather than its spelling, so it keeps
 * passing if the override is legitimately rewritten — narrowed to `*.csv
 * -text`, moved to the root file — and fails the moment the CSVs actually
 * lose their exemption, at the commit that removes it rather than at the
 * unrelated one that later trips over it.
 */
describe('the Google Ads CSVs stay exempt from git end-of-line normalization', () => {
  const repoRoot = resolve(root, '..')

  const effectiveTextAttr = (relPath: string) =>
    execFileSync('git', ['check-attr', 'text', '--', relPath], {
      cwd: repoRoot,
      encoding: 'utf8',
    })
      .trim()
      .split(': ')
      .pop()

  for (const name of ['1-keywords.csv', '2-negative-keywords.csv', '3-responsive-search-ads.csv']) {
    it(`git will not convert line endings for ${name}`, () => {
      expect(
        effectiveTextAttr(`docs/seo/google-ads/2026-09-12-signature-led/${name}`),
        `git reports \`text\` as something other than "unset" for ${name}, which means the `
        + 'root `* text=auto` is now winning and CRLF will be flattened on the next write. '
        + `The scoped .gitattributes in ${adsDir} has been removed, narrowed so it no longer `
        + 'covers this file, or overridden. Note that the file on disk is still correct at '
        + 'this moment — the CRLF and BOM assertions above are all still green — so this is '
        + 'the only check that fails, and it fails before any bytes have changed.',
      ).toBe('unset')
    })
  }
})
