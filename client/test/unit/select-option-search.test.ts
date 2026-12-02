import { describe, expect, it } from 'vitest'
import Fuse from 'fuse.js'
import {
  MATCH_TIER,
  buildOptionSearchIndex,
  cleanOptionText,
  findExactOptionIndex,
  foldOptionText,
  isTextMatchTier,
  normalizeOptionText,
  optionMatchTier,
  prepareOptionQuery,
  rankOptionMatches,
} from '../../lib/forms/select-option-search.js'

const options = (...names: string[]) => names.map(name => ({ name, value: name }))
const tierOf = (label: string, term: string) =>
  optionMatchTier(buildOptionSearchIndex(options(label)).entries[0], prepareOptionQuery(term))

// What VSelect does: the fuzzy matcher's order first, then this module's ranking.
function search(names: string[], term: string) {
  const data = options(...names)
  const fuse = new Fuse(data, { keys: ['name'], threshold: 0.3, ignoreLocation: true })
  const fuzzy = fuse.search(term).map(result => result.refIndex)
  const { indices, tiers } = rankOptionMatches(buildOptionSearchIndex(data), term, fuzzy)
  return { names: indices.map(index => names[index]), tiers }
}

describe('normalizeOptionText', () => {
  it('treats gershayim, geresh and typographic quotes as absent', () => {
    for (const written of ['תשפ"ז', 'תשפ״ז', 'תשפ\u201Cז', 'תשפ\u201Dז', 'תשפ\u201Eז', 'תשפז']) {
      expect(normalizeOptionText(written)).toBe('תשפז')
    }
    for (const written of ["צ'יפס", 'צ׳יפס', 'צ\u2018יפס', 'צ\u2019יפס', 'צ\u201Aיפס', 'צ`יפס']) {
      expect(normalizeOptionText(written)).toBe('ציפס')
    }
  })

  it('strips niqqud and cantillation but keeps Hebrew punctuation that is not a mark', () => {
    expect(normalizeOptionText('שָׁלוֹם')).toBe('שלום')
    expect(normalizeOptionText('בְּרֵאשִׁ֖ית')).toBe('בראשית')
    expect(normalizeOptionText('א׀ב')).toBe('א׀ב')
    expect(normalizeOptionText('סוף׃')).toBe('סוף׃')
  })

  it('reads hyphens, dashes and maqaf as spaces', () => {
    expect(normalizeOptionText('בית־ספר')).toBe('בית ספר')
    expect(normalizeOptionText('Tel-Aviv')).toBe('tel aviv')
    expect(normalizeOptionText('2025\u20132026')).toBe('2025 2026')
    expect(normalizeOptionText('a\u2014b\u2010c')).toBe('a b c')
  })

  it('collapses whitespace, trims, lowercases and composes', () => {
    expect(normalizeOptionText('  Alpha \u00A0  Beta\n')).toBe('alpha beta')
    expect(normalizeOptionText('Cafe\u0301')).toBe(normalizeOptionText('Café'))
    expect(normalizeOptionText(null)).toBe('')
    expect(normalizeOptionText(42)).toBe('42')
  })

  it('drops invisible bidi and zero-width characters pasted with text', () => {
    expect(normalizeOptionText('\u200Fתשפ"ז\u200E')).toBe('תשפז')
    expect(normalizeOptionText('al\u200Bpha\uFEFF')).toBe('alpha')
  })

  it('keeps every other symbol, so A+ and A- stay different answers', () => {
    expect(normalizeOptionText('A+')).toBe('a+')
    expect(normalizeOptionText('A-')).toBe('a')
    expect(normalizeOptionText('C#')).toBe('c#')
    expect(normalizeOptionText('50%')).toBe('50%')
    expect(normalizeOptionText('A+')).not.toBe(normalizeOptionText('A-'))
  })
})

describe('foldOptionText and cleanOptionText', () => {
  it('folds only case and surrounding space', () => {
    expect(foldOptionText('  ALPHA ')).toBe('alpha')
    expect(foldOptionText('תשפ"ז')).toBe('תשפ"ז')
  })

  it('cleans typed text the way a created option is stored', () => {
    expect(cleanOptionText('  New   option\t name ')).toBe('New option name')
    expect(cleanOptionText(' \t ')).toBe('')
    expect(cleanOptionText(undefined)).toBe('')
  })
})

describe('optionMatchTier', () => {
  it('ranks exact as written over exact once normalised', () => {
    expect(tierOf('Alpha', ' ALPHA ')).toBe(MATCH_TIER.EXACT_RAW)
    expect(tierOf('תשפ"ז', 'תשפז')).toBe(MATCH_TIER.EXACT)
  })

  it('separates prefix, word start, containment and fuzzy-only', () => {
    expect(tierOf('Gamma', 'ga')).toBe(MATCH_TIER.PREFIX)
    expect(tierOf('Big Gamma', 'ga')).toBe(MATCH_TIER.WORD_PREFIX)
    expect(tierOf('Food (catering)', 'cat')).toBe(MATCH_TIER.WORD_PREFIX)
    expect(tierOf('בית־ספר', 'ספר')).toBe(MATCH_TIER.WORD_PREFIX)
    expect(tierOf('Omega', 'ga')).toBe(MATCH_TIER.CONTAINS)
    expect(tierOf('Alpha', 'alpga')).toBe(MATCH_TIER.FUZZY)
  })

  it('finds a word start after an earlier mid-word occurrence', () => {
    expect(tierOf('Saga Gamma', 'ga')).toBe(MATCH_TIER.WORD_PREFIX)
  })

  it('counts only real text matches as matches', () => {
    expect(isTextMatchTier(MATCH_TIER.CONTAINS)).toBe(true)
    expect(isTextMatchTier(MATCH_TIER.FUZZY)).toBe(false)
  })
})

describe('rankOptionMatches', () => {
  it('puts a prefix match ahead of a containing one', () => {
    expect(search(['Omega', 'Gamma'], 'ga').names).toEqual(['Gamma', 'Omega'])
  })

  it('orders exact as written, exact, prefix, word start, contains, then fuzzy-only', () => {
    const index = buildOptionSearchIndex(options('Talpa', 'Big Alp', 'Alpine', 'Alp', 'Xlp', 'Al"p'))
    const { indices, tiers } = rankOptionMatches(index, 'alp', [0, 1, 4, 2, 5, 3])
    expect(indices).toEqual([3, 5, 2, 1, 0, 4])
    expect(tiers).toEqual([
      MATCH_TIER.EXACT_RAW, MATCH_TIER.EXACT, MATCH_TIER.PREFIX,
      MATCH_TIER.WORD_PREFIX, MATCH_TIER.CONTAINS, MATCH_TIER.FUZZY,
    ])
  })

  it('leaves out options that neither matcher found', () => {
    const index = buildOptionSearchIndex(options('Alpha', 'Alphabet', 'Big Alp', 'Talpa', 'Alpga'))
    const { indices, tiers } = rankOptionMatches(index, 'alpha', [4, 1, 0])
    expect(indices).toEqual([0, 1, 4])
    expect(tiers).toEqual([MATCH_TIER.EXACT_RAW, MATCH_TIER.PREFIX, MATCH_TIER.FUZZY])
  })

  it('keeps the fuzzy order within a tier and appends options it missed', () => {
    const index = buildOptionSearchIndex(options('Gamma one', 'Gamma two', 'Gamma three'))
    expect(rankOptionMatches(index, 'gamma', [2, 0]).indices).toEqual([2, 0, 1])
  })

  it('finds a quoted Hebrew abbreviation from the letters alone', () => {
    const fuse = new Fuse(options('ע"י', 'עיריה'), { keys: ['name'], threshold: 0.3, ignoreLocation: true })
    expect(fuse.search('עי').map(result => result.item.name)).not.toContain('ע"י')
    expect(search(['ע"י', 'עיריה'], 'עי').names).toEqual(['ע"י', 'עיריה'])
  })

  it('ranks the exact academic year first whatever the list order', () => {
    const { names, tiers } = search(['תשפ"ו', 'תשפ"ה', 'תשפ"ז'], 'תשפז')
    expect(names[0]).toBe('תשפ"ז')
    expect(tiers[0]).toBe(MATCH_TIER.EXACT)
  })

  it('ignores duplicates and indices outside the list', () => {
    const index = buildOptionSearchIndex(options('Alpha'))
    expect(rankOptionMatches(index, 'zz', [0, 0, 7, -1]).indices).toEqual([0])
  })
})

describe('findExactOptionIndex', () => {
  it('prefers the option written exactly as typed over a normalised twin', () => {
    const index = buildOptionSearchIndex(options('תשפ"ז', 'תשפז'))
    expect(findExactOptionIndex(index, 'תשפז')).toBe(1)
    expect(findExactOptionIndex(index, 'תשפ"ז')).toBe(0)
    expect(findExactOptionIndex(index, 'תשפ״ז')).toBe(0)
  })

  it('matches case and surrounding space, and nothing partial', () => {
    const index = buildOptionSearchIndex(options('Alpha', 'Beta'))
    expect(findExactOptionIndex(index, ' ALPHA ')).toBe(0)
    expect(findExactOptionIndex(index, 'Alph')).toBe(-1)
    expect(findExactOptionIndex(index, '')).toBe(-1)
    expect(findExactOptionIndex(null, 'Alpha')).toBe(-1)
  })

  it('keeps A+ and A- apart', () => {
    const index = buildOptionSearchIndex(options('A+', 'A-'))
    expect(findExactOptionIndex(index, 'A-')).toBe(1)
    expect(findExactOptionIndex(index, 'a+')).toBe(0)
  })
})

describe('buildOptionSearchIndex', () => {
  it('reads every search key, nested paths and lists', () => {
    const index = buildOptionSearchIndex(
      [{ name: 'Israel', code: 'IL', meta: { aliases: ['Eretz Israel'] } }],
      ['name', 'code', 'meta.aliases', { name: 'missing.path' }],
    )
    expect(index.entries[0].normalized).toEqual(['israel', 'il', 'eretz israel'])
    expect(findExactOptionIndex(index, 'il')).toBe(0)
  })

  it('tolerates missing data', () => {
    expect(buildOptionSearchIndex(undefined).entries).toEqual([])
    expect(buildOptionSearchIndex([null, { name: 5 }]).entries[1].raw).toEqual(['5'])
  })
})
