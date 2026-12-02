import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

/**
 * Whether an owner mid-conversation can still tell that this assistant answers
 * questions about Formy, and not only edits forms.
 *
 * The incident this whole body of work came from was a paying customer asking
 * the same discovery question four times in nine minutes. The answer did not
 * exist in writing, which is fixed. But the second half of that failure is
 * quieter and survives the fix: he had no reason to believe the assistant was
 * the right place to ask, because by his third message every signal on screen
 * described a form editor.
 *
 * Those signals are countable. The capability is stated in exactly two places —
 * the empty-state sentence and the `how_to` chip beside it — and both are
 * `v-if="messages.length === 0"`. The transcript is persisted per form and
 * restored on mount, so an owner sees the empty state once in the lifetime of a
 * form's conversation. Reload the page and it is gone for good.
 *
 * The follow-up row is the only surface that recurs. So `how_to` has to be in
 * it, and these tests are what stop it being tidied back out by someone who
 * reads the row as a list of suggested edits — which, minus this chip, is
 * exactly what it looks like.
 *
 * Source reads rather than a mount: `followUpsFor` is component-local and the
 * failure being guarded is a deletion during an unrelated refactor, not a
 * behaviour worth simulating.
 */

const here = dirname(fileURLToPath(import.meta.url))
const client = resolve(here, '../..')
const read = (path: string) => readFileSync(resolve(client, path), 'utf8')

const MODAL = 'components/open/forms/components/form-components/AiFormChatModal.vue'

const source = read(MODAL)
const he = JSON.parse(read('i18n/lang/he.json'))
const en = JSON.parse(read('i18n/lang/en.json'))

/**
 * The declared fallback set, as keys.
 *
 * Matched on the named constant rather than on whatever `followUpsFor` returns,
 * because the point of naming it was that the set stops being a side effect of
 * how the empty-state chips happen to be ordered.
 */
function fallbackKeys(): string[] {
  const declaration = source.match(/const FALLBACK_FOLLOW_UPS = \[([^\]]*)\]/)
  if (!declaration) return []
  return [...declaration[1].matchAll(/'([^']+)'/g)].map(match => match[1])
}

/** The keys the empty-state chips are built from. */
function ideaKeys(): string[] {
  const declaration = source.match(/const ideas = computed\(\(\) => \[([^\]]*)\]/)
  if (!declaration) return []
  return [...declaration[1].matchAll(/'([^']+)'/g)].map(match => match[1])
}

describe('the assistant keeps saying it answers questions', () => {
  it('offers the product-question chip after a settled turn', () => {
    // The one assertion that matters. Everything else here protects it.
    expect(fallbackKeys()).toContain('how_to')
  })

  it('offers edit ideas alongside it, not instead of a conversation', () => {
    // A row of nothing but "ask a question" would be a worse editor. The owner
    // has usually just watched a change land and wants another one.
    const edits = fallbackKeys().filter(key => key !== 'how_to')
    expect(edits.length).toBeGreaterThanOrEqual(2)
  })

  it('keeps the row to three, so it does not push the composer down a phone', () => {
    // Not because four would overflow — the row wraps, so every chip stays
    // reachable at any width. Because each one costs a line. Measured in the
    // browser at a 290px bubble: chips one and two fill it on their own, three
    // take two lines, four take three. This row sits above the composer, and
    // being pushed down the screen is a complaint this panel has already had.
    expect(fallbackKeys()).toHaveLength(3)
  })

  it('names the set rather than slicing the display order', () => {
    // `ideas.value.slice(0, 3)` is what this replaced. It read as deliberate and
    // was not: reordering the empty-state chips would silently change what a
    // finished turn offers, and `how_to` sits last precisely because it is the
    // odd one out — the position a slice drops first.
    expect(source).not.toMatch(/ideas\.value\.slice\(/)
  })

  it('resolves every fallback key against a real idea', () => {
    // The lookup filters out misses, so a typo here would not throw — it would
    // quietly shrink the row.
    const ideas = ideaKeys()
    expect(ideas.length).toBeGreaterThan(0)
    for (const key of fallbackKeys()) expect(ideas).toContain(key)
  })

  it('has a label and a prompt in both languages for every fallback key', () => {
    for (const key of fallbackKeys()) {
      for (const [name, bundle] of [['he', he], ['en', en]] as const) {
        const idea = bundle.editor?.ai_chat?.ideas?.[key]
        expect(idea, `${name}: editor.ai_chat.ideas.${key}`).toBeTruthy()
        expect(String(idea.label ?? '').trim(), `${name}: ${key}.label`).not.toBe('')
        expect(String(idea.prompt ?? '').trim(), `${name}: ${key}.prompt`).not.toBe('')
      }
    }
  })

  it('asks the incident\'s own question when the chip is clicked', () => {
    // Prefill through a link is the thing that was asked four times. Clicking
    // the chip fills the composer, so this string is what a stuck owner sends —
    // and it has to be the question the documentation now answers, not a
    // decorative example of one.
    expect(he.editor.ai_chat.ideas.how_to.prompt).toMatch(/מראש|קישור/)
    expect(en.editor.ai_chat.ideas.how_to.prompt.toLowerCase()).toMatch(/prefill|link/)
  })

  it('still says so in the empty state, for the first conversation', () => {
    // The recurring chip is a floor, not a replacement. Someone opening the
    // panel for the first time should read it in a sentence before they read it
    // in a chip.
    expect(he.editor.ai_chat.empty_state).toContain('Formy')
    expect(en.editor.ai_chat.empty_state.toLowerCase()).toContain('question about formy')
  })

  it('only offers the row on a turn that settled', () => {
    // A failure needs a retry and an open confirmation needs a decision. Both
    // were deliberate, and both are easy to lose when this function is edited.
    //
    // Sliced to the closing brace, not to end-of-file. `message.failed` is
    // tested in several places in this component, so a scan that ran past the
    // function passed against a copy with the guard deliberately removed.
    const start = source.indexOf('function followUpsFor')
    expect(start).toBeGreaterThan(-1)
    const end = source.indexOf('\n}', start)
    const body = source.slice(start, end)

    expect(body).toMatch(/!message\.failed/)
    expect(body).toMatch(/!message\.confirmation/)
  })

  it('reaches every returning owner, because follow-ups are not persisted', () => {
    // This is what makes the fallback a guarantee rather than a tendency.
    //
    // `followUpsFor` prefers the model's own suggestions, and the model supplies
    // them some of the time — so on a live turn the capability chip is offered
    // only when it did not. But `serializeMessage` drops `followUps` on purpose,
    // for a good reason of its own: a suggestion describes the form as it stood
    // when the turn ran, and a restored one would offer a change that has since
    // been made or no longer makes sense.
    //
    // The effect is that a restored transcript can never carry model follow-ups,
    // so the newest settled turn always falls through to this set. Returning
    // owners are exactly the population that has lost the empty state, and they
    // are the population that always sees the chip.
    //
    // Persisting `followUps` later would be a reasonable-looking change that
    // silently removes the only recurring statement of the capability. Hence the
    // assertion, and hence this paragraph.
    const storage = read('lib/forms/ai-chat-transcript.js')
    const serializer = storage.slice(storage.indexOf('function serializeMessage'))
    const body = serializer.slice(0, serializer.indexOf('\n}'))

    expect(body).not.toMatch(/entry\.followUps/)
  })
})
