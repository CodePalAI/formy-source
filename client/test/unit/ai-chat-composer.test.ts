import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { highlightMentions } from '../../lib/forms/ai-chat-highlight.js'

/**
 * The composer, as an object rather than as four controls that happen to be
 * adjacent.
 *
 * What it was: a two-row textarea with three 52px bordered buttons standing
 * beside it — send, attach, tag — and four hints crowded underneath. On a
 * 390px phone the buttons took most of the row; on a desktop they read as a
 * toolbar belonging to nothing in particular. The feedback was blunt: "small
 * buttons of send, attach and mention next to a big textarea — looks cringe",
 * and "the layout looks a bit off".
 *
 * Source reads for the layout half, because these are geometry and structure
 * contracts whose failure mode is a class being changed back, not behaviour.
 * The highlighting half is real: it decides where a pill is painted, and a
 * pill in the wrong place is worse than no pill.
 */
const MODAL = readFileSync(
  resolve(__dirname, '../../components/open/forms/components/form-components/AiFormChatModal.vue'),
  'utf8',
)

const STYLES = MODAL.slice(MODAL.lastIndexOf('<style scoped>'))

/** The declarations of one class in the component's scoped block. */
function rulesFor(selector: string): string {
  const at = STYLES.indexOf(`\n${selector} {`)
  expect(at, `${selector} is no longer declared`).toBeGreaterThan(-1)

  return STYLES.slice(at, STYLES.indexOf('}', at))
}

function declaration(selector: string, property: string): string {
  const match = rulesFor(selector).match(new RegExp(`\\n\\s*${property}\\s*:\\s*([^;]+);`))

  return match ? match[1].trim() : ''
}

describe('the AI chat composer is one surface', () => {
  it('draws its border once, around everything that composes a message', () => {
    // The textarea has none of its own, so the shell is what lights up — and it
    // lights up on `focus-within` rather than `focus`, because the focus may
    // legitimately be on the paperclip inside it.
    expect(MODAL).toMatch(/composerTone[\s\S]{0,400}focus-within:border-brand-500/)
    expect(rulesFor('.ai-chat-textarea')).toMatch(/border:\s*0;/)
  })

  it('grows the box to the message instead of fitting the message to the box', () => {
    // Two fixed rows meant anything longer than a sentence was written through
    // a two-line window — worst exactly when the assistant was being used best,
    // since it rewards long, specific requests.
    expect(MODAL).toContain('rows="1"')
    expect(MODAL).toMatch(/const MAX_COMPOSER_ROWS = \d+/)
    expect(rulesFor('.ai-chat-textarea')).toMatch(/resize:\s*none;/)
  })

  it('never lets the composer grow over the conversation it belongs to', () => {
    // On a phone with the keyboard up there may be 300px of modal left. A
    // composer entitled to eight rows of it would leave the transcript with
    // almost nothing, and the reply the author is waiting for off screen.
    expect(MODAL).toMatch(/const MAX_COMPOSER_VIEWPORT_SHARE = 0\.\d+/)

    const autoGrow = MODAL.slice(MODAL.indexOf('function autoGrow()'))
      .slice(0, MODAL.slice(MODAL.indexOf('function autoGrow()')).indexOf('\n}'))

    expect(autoGrow).toContain('window.innerHeight')
    expect(autoGrow).toContain('MAX_COMPOSER_VIEWPORT_SHARE')
    expect(autoGrow).toContain('MAX_COMPOSER_ROWS')
  })

  it('keeps the tools tool-sized and the send button the one filled control', () => {
    // Three equal 52px squares gave attaching a document the same visual weight
    // as sending the message, which is the decision the whole panel turns on.
    expect(MODAL).not.toContain('h-[52px] w-[52px]')
    expect(declaration('.ai-chat-tool', 'height')).toBe('2rem')
    expect(declaration('.ai-chat-send', 'height')).toBe('2rem')
    expect(declaration('.ai-chat-send', 'border-radius')).toBe('9999px')
    expect(declaration('.ai-chat-send', 'background')).toContain('--color-brand-600')
  })

  it('leaves one thing under the box, not four', () => {
    // The row used to carry a keyboard hint, an "@" hint, an underlined support
    // link and a sentence about the allowance, at 11px in two alignments — the
    // part of the panel that read as unfinished beside any chat product an
    // owner has already used.
    //
    // The allowance moved next to the send button that spends it, the "@" hint
    // went when the trigger became a labelled button, and the last two
    // alternate rather than accumulate: they are in sibling `v-if`/`v-else`
    // branches, so exactly one of them can ever be on screen.
    const below = MODAL.slice(MODAL.indexOf('</form>'), MODAL.indexOf('<script setup>'))

    expect(below).toContain('editor.ai_chat.support_hint')
    expect(below).toContain('editor.ai_chat.shortcut_hint')
    expect(below).toMatch(/v-if="messages\.length \|\| isExhausted"[\s\S]*?v-else/)
    // Never both, and never the counter down here as well.
    expect(below).not.toContain('ai-chat-quota')
    expect(below).not.toContain('mention_hint')
  })

  it('reports the allowance beside the button that spends it', () => {
    const toolRow = MODAL.slice(MODAL.indexOf('data-testid="ai-chat-mention-trigger"'), MODAL.indexOf('</form>'))

    expect(toolRow).toContain('data-testid="ai-chat-quota"')
    // Short enough to sit there, and never the only explanation of what it
    // counts. The sentence goes to assistive technology directly rather than
    // through `title`, which is not a dependable accessible name on a generic
    // span and does not exist at all on a phone — where a bare "3/20" beside a
    // send button is exactly the reader who most needs telling.
    expect(toolRow).toMatch(/<span class="sr-only">\{\{ quotaSentence \}\}<\/span>/)
    expect(toolRow).toContain(':title="quotaSentence"')
    // And when it matters the figure becomes words, so "nearly out" is not
    // carried by amber alone.
    expect(toolRow).toMatch(/isLowQuota \? quotaShort :/)
  })

  it('gives a finger something to hit without moving anything for a pointer', () => {
    const touch = STYLES.slice(STYLES.indexOf('@media (hover: none), (pointer: coarse)', STYLES.indexOf('.ai-chat-send')))

    expect(touch).toContain('.ai-chat-send')
    expect(touch).toMatch(/height:\s*2\.5rem;/)
  })

  it('points the send icon the way the language reads', () => {
    // A paper plane flying right, under a right-to-left sentence, points back
    // at the words that were just written.
    expect(STYLES).toMatch(/\[dir='rtl'\][\s\S]{0,80}ai-chat-send-icon[\s\S]{0,80}scaleX\(-1\)/)
  })

  it('respects a reduced-motion preference', () => {
    expect(STYLES).toContain('@media (prefers-reduced-motion: reduce)')
  })
})

describe('the mirror that paints tags behind the words', () => {
  /**
   * Every property that decides where a glyph lands has to be identical on both
   * elements, or the pills drift out from under the words they belong to.
   * `font-family` is on the list because a textarea does not inherit one on its
   * own — Tailwind's preflight is the only reason it ever did, and a mirror
   * should not depend on a reset staying in place.
   */
  const SHARED = [
    'font-family', 'font-size', 'font-weight', 'letter-spacing',
    'line-height', 'white-space', 'overflow-wrap', 'padding',
  ]

  it.each(SHARED)('sets the same %s on the textarea and the mirror', (property) => {
    const onTextarea = declaration('.ai-chat-textarea', property)
    const onMirror = declaration('.ai-chat-mirror', property)

    expect(onTextarea, `.ai-chat-textarea is missing ${property}`).not.toBe('')
    expect(onMirror).toBe(onTextarea)
  })

  it('paints boxes and leaves every glyph to the textarea', () => {
    // Rendering the text twice would double it; rendering it only in the mirror
    // would cost the caret, the selection, the spellchecker, IME composition
    // and RTL behaviour, all of which the textarea already gets right.
    expect(declaration('.ai-chat-mirror', 'color')).toBe('transparent')
    expect(declaration('.ai-chat-mirror', 'pointer-events')).toBe('none')
    expect(declaration('.ai-chat-mirror', 'user-select')).toBe('none')
  })

  it('scrolls the two together, because neither may scroll alone', () => {
    // The textarea used to clip and scroll itself, with the mirror's scrollTop
    // copied across to follow. That holds on macOS and breaks on Windows and
    // Linux, where a classic scrollbar takes ~15px out of the textarea's own
    // content width and none out of the mirror's: from the first line that
    // wraps differently, every pill below sits under the wrong words. One
    // scroll container around both cannot disagree with itself.
    expect(declaration('.ai-chat-field', 'overflow-y')).toBe('auto')
    expect(declaration('.ai-chat-textarea', 'overflow')).toBe('hidden')
    expect(MODAL).not.toContain('syncMirrorScroll')

    // Top and sides only: pinned to the bottom as well, the mirror would size
    // to the visible box and be left behind the moment the box scrolled.
    expect(declaration('.ai-chat-mirror', 'top')).toBe('0')
    expect(declaration('.ai-chat-mirror', 'inset-inline')).toBe('0')
    expect(rulesFor('.ai-chat-mirror')).not.toMatch(/\n\s*inset\s*:/)
  })

  it('keeps the line being typed off the bottom edge', () => {
    // The browser scrolls a caret into view but stops at the caret's own box,
    // leaving the composer's bottom padding outside the view and clipping the
    // last line by a few pixels — measured at 4px, and enough to read as text
    // being cut off.
    expect(MODAL).toContain('function keepCaretVisible()')
  })

  it('grows the pill without taking any width', () => {
    // Padding alone would push everything after the tag along, and the words
    // above it would no longer sit over their own backgrounds.
    const padding = declaration('.ai-chat-mirror-tag', 'padding-inline')
    const margin = declaration('.ai-chat-mirror-tag', 'margin-inline')

    expect(padding).not.toBe('')
    expect(margin).toBe(`-${padding}`)
  })
})

describe('splitting a draft into words and tags', () => {
  const BLOCKS = [
    { id: 'field-1', name: 'שם מלא' },
    { id: 'field-2', name: 'טלפון' },
  ]

  it('marks a tag and leaves the rest of the sentence alone', () => {
    expect(highlightMentions('הפכו את @טלפון לחובה', BLOCKS)).toEqual([
      { text: 'הפכו את ', mention: false },
      { text: '@טלפון', mention: true, id: 'field-2' },
      { text: ' לחובה', mention: false },
    ])
  })

  it('reproduces the draft exactly, character for character', () => {
    // The mirror is a layout twin. A run that dropped or added so much as a
    // space would wrap differently and take every pill below it with it.
    const draft = 'הוסיפו טקסט עזרה ל@שם מלא, והפכו את @טלפון לחובה.\n\nתודה!'
    const runs = highlightMentions(draft, BLOCKS)

    expect(runs.map(run => run.text).join('')).toBe(draft)
    expect(runs.filter(run => run.mention).map(run => run.text)).toEqual(['@שם מלא', '@טלפון'])
  })

  it('paints nothing over an email address', () => {
    // Authors paste addresses into instructions constantly, and a pill drawn
    // over half of one would claim the assistant had understood something it
    // had not.
    expect(highlightMentions('שלחו לomer@טלפון', BLOCKS))
      .toEqual([{ text: 'שלחו לomer@טלפון', mention: false }])
  })

  it('stops marking a block the form no longer has', () => {
    expect(highlightMentions('עדכנו את @טלפון', [BLOCKS[0]]))
      .toEqual([{ text: 'עדכנו את @טלפון', mention: false }])
  })

  it('has nothing to say about an empty draft', () => {
    expect(highlightMentions('', BLOCKS)).toEqual([])
  })
})
