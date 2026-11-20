import { describe, expect, it } from 'vitest'
import {
  previewFolderPath,
  previewMentionTemplate,
  sampleValueForField,
} from '../../lib/forms/mention-preview'

/**
 * A mention input shows which fields were picked and nothing about the result,
 * so the shape of what is being built has to be imagined. That is how a path
 * meaning "a folder per day" reads exactly like one meaning "a folder per
 * month", and how an author with a perfectly good three-level path still ends
 * up asking whether it is a tree.
 */
const mention = (id, name, extra = '') =>
  `<span mention="true" mention-field-id="${id}" mention-field-name="${name}" mention-fallback=""${extra} contenteditable="false" class="mention-item">${name}</span>`

const FIELDS = [
  { id: 'date', name: 'תאריך חשבונית', type: 'date' },
  { id: 'hours', name: 'שעה', type: 'date', time_only: true },
  { id: 'pay', name: 'אופן התשלום', type: 'select', select: { options: [{ name: 'אשראי' }, { name: 'מזומן' }] } },
  { id: 'supplier', name: 'שם הספק', type: 'text' },
  { id: 'qty', name: 'כמות', type: 'number' },
]

const NOW = new Date(2026, 6, 5) // 5 July 2026

describe('sample values', () => {
  it('shortens a date to the part the author chose', () => {
    expect(sampleValueForField(FIELDS[0], 'year', NOW)).toBe('2026')
    expect(sampleValueForField(FIELDS[0], 'month', NOW)).toBe('07')
  })

  it('shows a whole date when no part was chosen, which is the folder-a-day case', () => {
    // Spaces, because the server renders DD/MM/YYYY and then swaps the slashes
    // for spaces — a slash cannot appear in a folder name. Pinned against
    // `FolderPathTest::'leaves a full date exactly as it rendered before'`.
    expect(sampleValueForField(FIELDS[0], null, NOW)).toBe('05 07 2026')
  })

  it('leaves an hours-only field alone, because it has no date to offer', () => {
    // The server refuses to take a year or a month from one of these; a preview
    // promising `2026` would describe something that never happens.
    expect(sampleValueForField(FIELDS[1], 'year', NOW)).toBe('[שעה]')
  })

  it('uses a real option for a select, so the level reads like a folder name', () => {
    expect(sampleValueForField(FIELDS[2], null, NOW)).toBe('אשראי')
  })

  it('names a field whose answers nothing can predict', () => {
    expect(sampleValueForField(FIELDS[3], null, NOW)).toBe('[שם הספק]')
  })
})

describe('previewMentionTemplate', () => {
  it('renders mentions and keeps what the author typed around them', () => {
    const template = `חשבונית ${mention('supplier', 'שם הספק')} מספר ${mention('qty', 'כמות')}`

    expect(previewMentionTemplate(template, FIELDS, NOW)).toBe('חשבונית [שם הספק] מספר 1')
  })

  it('falls back the way every other mention consumer does when a field is gone', () => {
    const template = '<span mention="true" mention-field-id="deleted" mention-fallback="ללא">x</span>'

    expect(previewMentionTemplate(template, FIELDS, NOW)).toBe('ללא')
  })

  it('decodes entities once, so an ampersand stays an ampersand', () => {
    // `&amp;` has to be decoded last: the other way round, `&amp;lt;` becomes
    // `&lt;` and then `<`, and a level written `&lt;` stops saying so.
    expect(previewMentionTemplate('R&amp;D', FIELDS, NOW)).toBe('R&D')
    expect(previewMentionTemplate('&amp;lt;', FIELDS, NOW)).toBe('&lt;')
  })

  it('says nothing about an empty template', () => {
    expect(previewMentionTemplate('', FIELDS, NOW)).toBe('')
    expect(previewMentionTemplate(null, FIELDS, NOW)).toBe('')
  })
})

describe('previewFolderPath', () => {
  it('shows the tree an author built, one level per separator', () => {
    const template = [
      mention('date', 'תאריך חשבונית', ' mention-date-part="year"'),
      mention('date', 'תאריך חשבונית', ' mention-date-part="month"'),
      mention('pay', 'אופן התשלום'),
    ].join('/')

    expect(previewFolderPath(template, FIELDS, NOW)).toEqual(['2026', '07', 'אשראי'])
  })

  /**
   * The one that makes a naive implementation wrong: a mention is an HTML span,
   * so every one of them carries a `/` inside its own closing tag. Splitting the
   * raw string turns a single mention into two folders.
   */
  it('does not mistake a closing tag for a level', () => {
    expect(previewFolderPath(mention('pay', 'אופן התשלום'), FIELDS, NOW)).toEqual(['אשראי'])
  })

  it('shows a single level as a single level', () => {
    const template = `${mention('date', 'תאריך חשבונית', ' mention-date-part="year"')}`

    expect(previewFolderPath(template, FIELDS, NOW)).toEqual(['2026'])
  })

  it('drops a level the author left empty', () => {
    const template = `${mention('pay', 'אופן התשלום')}//${mention('supplier', 'שם הספק')}`

    expect(previewFolderPath(template, FIELDS, NOW)).toEqual(['אשראי', '[שם הספק]'])
  })

  it('keeps plain text levels, which is how a fixed folder is written', () => {
    const template = `הנהלת חשבונות/${mention('date', 'תאריך חשבונית', ' mention-date-part="year"')}`

    expect(previewFolderPath(template, FIELDS, NOW)).toEqual(['הנהלת חשבונות', '2026'])
  })

  it('has nothing to show for an empty path', () => {
    expect(previewFolderPath('', FIELDS, NOW)).toEqual([])
    expect(previewFolderPath(undefined, FIELDS, NOW)).toEqual([])
  })

  it('stops at the depth the server stops at', () => {
    // An author can write more levels than the run will create, and a preview
    // promising folders that never appear is worse than none.
    expect(previewFolderPath('a/b/c/d/e/f/g', FIELDS, NOW)).toEqual(['a', 'b', 'c', 'd', 'e'])
  })
})
