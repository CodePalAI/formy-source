import { describe, it, expect } from 'vitest'
import {
  activeMentionQuery,
  matchMentionCandidates,
  resolveMentions,
  mentionedBlockIds,
  insertMention,
  removeMention,
  withUniqueNames,
} from '~/lib/forms/field-mentions'

const blocks = [
  { id: 'a', name: 'טלפון', typeLabel: 'טלפון' },
  { id: 'b', name: 'טלפון נוסף', typeLabel: 'טקסט' },
  { id: 'c', name: 'Email', typeLabel: 'Email' },
  { id: 'd', name: '', typeLabel: 'חתימה' },
]

describe('activeMentionQuery', () => {
  it('opens on a trigger that starts a word', () => {
    expect(activeMentionQuery('הפוך את @טל', 11)).toEqual({ query: 'טל', start: 8, end: 11 })
  })

  it('treats a tag the author has typed past as settled', () => {
    // Arrowing back into a sentence or clicking after a finished tag must not
    // re-open the list for a block that has already been chosen.
    expect(activeMentionQuery('@Email ', 7, blocks)).toBeNull()
    expect(activeMentionQuery('@טלפון צריך להיות חובה', 22, blocks)).toBeNull()
  })

  it('keeps the list open on the last letter of a name, so Enter still accepts', () => {
    expect(activeMentionQuery('@Email', 6, blocks)).toEqual({ query: 'Email', start: 0, end: 6 })
  })

  it('settles on the longest matching name, not its prefix', () => {
    // "טלפון" is a prefix of "טלפון נוסף"; treating the short one as settled
    // would close the list while the longer name is still being typed.
    expect(activeMentionQuery('@טלפון נ', 8, blocks)).toEqual({ query: 'טלפון נ', start: 0, end: 8 })
    expect(activeMentionQuery('@טלפון נוסף ', 12, blocks)).toBeNull()
  })

  it('keeps the list open where a longer name could still be reached', () => {
    // A bare space after "טלפון" is ambiguous — it settles that tag, or it
    // begins "טלפון נוסף". Offering the longer name costs nothing; refusing it
    // would make the block unreachable from the list.
    expect(activeMentionQuery('@טלפון ', 7, blocks)).toEqual({ query: 'טלפון ', start: 0, end: 7 })
  })

  it('still opens for an unfinished name when blocks are supplied', () => {
    expect(activeMentionQuery('@טל', 3, blocks)).toEqual({ query: 'טל', start: 0, end: 3 })
  })

  it('opens at the very start of the box', () => {
    expect(activeMentionQuery('@', 1)).toEqual({ query: '', start: 0, end: 1 })
  })

  it('keeps the query open across a space, because block names contain them', () => {
    const range = activeMentionQuery('@טלפון נו', 9)
    expect(range?.query).toBe('טלפון נו')
  })

  it('stays shut inside an email address', () => {
    expect(activeMentionQuery('כתבו ל omer@gmail', 17)).toBeNull()
  })

  it('opens after a Hebrew one-letter conjunction, which glues to the next word', () => {
    expect(activeMentionQuery('עדכן טלפון ו@Em', 15)).toEqual({ query: 'Em', start: 12, end: 15 })
  })

  it('stays shut inside a Hebrew email address', () => {
    expect(activeMentionQuery('שלחו לעומר@gmail', 16)).toBeNull()
  })

  it('stays shut once the trigger is a line above the caret', () => {
    expect(activeMentionQuery('@טלפון\nועוד', 11)).toBeNull()
  })

  it('gives up on a paragraph rather than rescanning it', () => {
    const long = `@${'א'.repeat(60)}`
    expect(activeMentionQuery(long, long.length)).toBeNull()
  })

  it('reads the text before the caret, not the whole box', () => {
    expect(activeMentionQuery('@טלפון ועוד טקסט', 3)).toEqual({ query: 'טל', start: 0, end: 3 })
  })
})

describe('matchMentionCandidates', () => {
  it('offers everything nameable before anything is typed', () => {
    expect(matchMentionCandidates(blocks, '').map(block => block.id)).toEqual(['a', 'b', 'c'])
  })

  it('puts names that start with the query above names that merely contain it', () => {
    const found = matchMentionCandidates(
      [{ id: 'x', name: 'מספר טלפון' }, { id: 'y', name: 'טלפון' }],
      'טלפון',
    )
    expect(found.map(block => block.id)).toEqual(['y', 'x'])
  })

  it('finds an unnamed block by its type', () => {
    const found = matchMentionCandidates([{ id: 'z', name: 'שדה', typeLabel: 'חתימה' }], 'חתימ')
    expect(found.map(block => block.id)).toEqual(['z'])
  })

  it('matches regardless of case', () => {
    expect(matchMentionCandidates(blocks, 'EMAIL').map(block => block.id)).toEqual(['c'])
  })
})

describe('resolveMentions', () => {
  it('reads a tag back out of a sentence', () => {
    expect(resolveMentions('הפוך את @טלפון לחובה', blocks)).toEqual([
      { id: 'a', name: 'טלפון', typeLabel: 'טלפון', start: 8, end: 14 },
    ])
  })

  it('prefers the longer name when one contains the other', () => {
    expect(mentionedBlockIds('מחק את @טלפון נוסף', blocks)).toEqual(['b'])
  })

  it('will not tag a longer word that merely starts with a name', () => {
    // Hebrew hides this: "טלפון" ends in a final nun, so "טלפונים" is not
    // actually an extension of it. Words ending in a letter with no final form
    // are, and so is anything Latin.
    expect(resolveMentions('@כתובתי', [{ id: 'k', name: 'כתובת' }])).toEqual([])
    expect(resolveMentions('@Emailing', blocks)).toEqual([])
  })

  it('still tags a name followed by punctuation', () => {
    expect(mentionedBlockIds('מחק את @Email.', blocks)).toEqual(['c'])
  })

  it('ignores an email address', () => {
    expect(resolveMentions('שלחו ל־omer@Email.com', blocks)).toEqual([])
  })

  it('hands repeated names to distinct blocks', () => {
    const twins = [{ id: 'p', name: 'שם' }, { id: 'q', name: 'שם' }]
    expect(mentionedBlockIds('@שם ו@שם', twins)).toEqual(['p', 'q'])
  })

  it('deduplicates a block tagged twice', () => {
    expect(mentionedBlockIds('@Email ואז @Email', [blocks[2]])).toEqual(['c'])
  })

  it('returns nothing for a form with no named blocks', () => {
    expect(resolveMentions('@טלפון', [])).toEqual([])
  })

  it('drops a tag whose block was deleted from the form', () => {
    expect(mentionedBlockIds('@טלפון ו@Email', [blocks[2]])).toEqual(['c'])
  })
})

describe('insertMention', () => {
  it('writes the block over the half-typed query and leaves room to keep typing', () => {
    const range = activeMentionQuery('הפוך את @טל', 11)
    expect(insertMention('הפוך את @טל', range, blocks[0])).toEqual({
      value: 'הפוך את @טלפון ',
      caret: 15,
    })
  })

  it('does not double a space that is already there', () => {
    const range = activeMentionQuery('@טל לחובה', 3)
    expect(insertMention('@טל לחובה', range, blocks[0])).toEqual({
      value: '@טלפון לחובה',
      caret: 6,
    })
  })

  it('keeps the rest of the sentence intact', () => {
    const text = 'עדכן @ט ואז שמור'
    const range = activeMentionQuery(text, 7)
    expect(insertMention(text, range, blocks[1]).value).toBe('עדכן @טלפון נוסף ואז שמור')
  })
})

describe('removeMention', () => {
  it('takes the tag and the space it brought with it', () => {
    const [mention] = resolveMentions('@טלפון לחובה', blocks)
    expect(removeMention('@טלפון לחובה', mention)).toEqual({ value: 'לחובה', caret: 0 })
  })

  it('leaves surrounding words alone', () => {
    const text = 'עדכן את @Email בבקשה'
    const [mention] = resolveMentions(text, blocks)
    expect(removeMention(text, mention).value).toBe('עדכן את בבקשה')
  })
})

describe('names that are awkward on purpose', () => {
  // Real forms carry legal headings, currency symbols and percentages as block
  // names. None of these go anywhere near a regular expression in this module,
  // and these cases are here to keep it that way.
  const awkward = [
    { id: 'long', name: 'תנאי תשלום, תקופת ההתקשרות וסיום השירות המלאים', typeLabel: 'טקסט' },
    { id: 'at', name: 'דוא"ל @ עבודה', typeLabel: 'אימייל' },
    { id: 'money', name: 'מחיר (₪) 12.5%', typeLabel: 'מספר' },
  ]

  it('tags a name longer than the query ceiling', () => {
    // The ceiling only limits how far back a half-typed query is scanned. The
    // author never types the whole thing — they pick it from the list — and the
    // result has to resolve however long it is.
    const range = activeMentionQuery('@תנאי', 5, awkward)
    const { value, caret } = insertMention('@תנאי', range, awkward[0])

    expect(value).toBe(`@${awkward[0].name} `)
    expect(mentionedBlockIds(value, awkward)).toEqual(['long'])
    // Closed once it is written, though here that is the length ceiling rather
    // than the settled-tag rule: 46 characters is past the ceiling, so the scan
    // gives up before it ever compares the query to a name.
    expect(activeMentionQuery(value, caret, awkward)).toBeNull()
  })

  it('tags a block whose own name contains an "@"', () => {
    expect(mentionedBlockIds('הפכו את @דוא"ל @ עבודה לשדה חובה', awkward)).toEqual(['at'])
  })

  it('tags a name full of punctuation', () => {
    expect(mentionedBlockIds('עדכנו את @מחיר (₪) 12.5% בבקשה', awkward)).toEqual(['money'])
  })

  it('finds a block by its type when the name gives nothing away', () => {
    expect(matchMentionCandidates(awkward, 'אימייל').map(block => block.id)).toEqual(['at'])
  })
})

describe('withUniqueNames', () => {
  // A tag is only the name written into the sentence, so two blocks sharing a
  // name cannot be told apart once typed. Before this, choosing the second one
  // resolved to the first and the assistant was told about a block the author
  // never pointed at — the exact failure the whole feature exists to prevent.
  const duplicated = [
    { id: 'a', name: 'טלפון', typeLabel: 'טלפון' },
    { id: 'b', name: 'טלפון', typeLabel: 'טקסט' },
    { id: 'c', name: 'טלפון 2', typeLabel: 'טקסט' },
    { id: 'd', name: 'בלוק ללא שם', typeLabel: 'טקסט' },
    { id: 'e', name: 'בלוק ללא שם', typeLabel: 'מפריד' },
  ]

  it('leaves a form without duplicates completely alone', () => {
    expect(withUniqueNames(blocks)).toEqual(blocks)
  })

  it('numbers repeats but never the first one', () => {
    // The common form has no duplicates, and "@Phone" has to stay "@Phone".
    expect(withUniqueNames(duplicated).map(block => block.name)).toEqual([
      'טלפון', 'טלפון 3', 'טלפון 2', 'בלוק ללא שם', 'בלוק ללא שם 2',
    ])
  })

  it('counts past a number a real label already took', () => {
    // "טלפון 2" is somebody's actual label, so the second "טלפון" cannot have
    // it — that would recreate the ambiguity one name along.
    const names = withUniqueNames(duplicated).map(block => block.name)
    expect(new Set(names).size).toBe(names.length)
  })

  it('sends the assistant the block that was chosen, whichever it was', () => {
    const unique = withUniqueNames(duplicated)

    unique.forEach((block) => {
      const range = activeMentionQuery('@x', 2, unique)
      const { value } = insertMention('@x', range, block)
      expect(mentionedBlockIds(value, unique)).toEqual([block.id])
    })
  })

  it('keeps a block that has no name at all', () => {
    // Naming is the caller's job; an empty name is dropped later by the
    // matchers, and silently discarding the block here would hide that.
    expect(withUniqueNames([{ id: 'x', name: '' }])).toEqual([{ id: 'x', name: '' }])
  })
})
