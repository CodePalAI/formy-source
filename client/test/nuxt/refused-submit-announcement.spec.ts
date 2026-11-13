import { describe, it, expect, beforeEach } from 'vitest'
import { translateHe, translateEn } from '../support/i18n'
import { announceRefusal, refusalAnnouncement, clearRefusalAnnouncement } from '~/lib/forms/refusalAnnouncement.js'
import { nextTick } from 'vue'

/**
 * A refused submit has to say something.
 *
 * The messages themselves are covered here rather than through a full
 * OpenForm mount: what went wrong in production was never the wiring, it was
 * the two properties below -- a live region that did not exist until it had
 * something to say, and a count that read "1 שדות" in Hebrew.
 */
describe('the message shown when a submit is refused', () => {
  it('counts one field in grammatical Hebrew', () => {
    const one = translateHe('forms.fields_need_attention', { count: 1 }, 1)

    expect(one).toContain('שדה אחד')
    // "1 שדות" is what a non-pluralised string produces, and it is wrong.
    expect(one).not.toMatch(/1\s+שדות/)
  })

  it('counts several fields in grammatical Hebrew', () => {
    const many = translateHe('forms.fields_need_attention', { count: 4 }, 4)

    expect(many).toContain('4')
    expect(many).toContain('שדות')
  })

  it('says the same thing in English', () => {
    expect(translateEn('forms.fields_need_attention', { count: 1 }, 1)).toMatch(/one answer/i)
    expect(translateEn('forms.fields_need_attention', { count: 3 }, 3)).toMatch(/3 answers/i)
  })

  it('tells the respondent they have been moved, not just that something is wrong', () => {
    // Being told "4 fields need attention" and left where you are is worse
    // than useless on a long form; the message has to account for the jump.
    expect(translateHe('forms.fields_need_attention', { count: 2 }, 2)).toContain('הועברת')
    expect(translateEn('forms.fields_need_attention', { count: 2 }, 2)).toMatch(/taken to/i)
  })
})

describe('the live region that carries it', () => {
  let source: string

  beforeEach(async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    source = readFileSync(resolve(__dirname, '../../components/open/forms/OpenForm.vue'), 'utf8')
  })

  it('is rendered from the start rather than created with its message', () => {
    // A live region only announces changes it was already watching. Guarding
    // it with `v-if` would insert it already-populated, and most screen
    // readers say nothing at all -- which is a silent failed submit.
    const region = source.match(/<p\b[^>]*aria-live[^>]*>/s)

    expect(region).not.toBeNull()
    expect(region![0]).not.toMatch(/v-if|v-show/)
  })

  it('is polite, so it waits rather than cutting across what is being read', () => {
    expect(source).toMatch(/aria-live="polite"/)
  })

  it('stays invisible, so it cannot push the form down the screen', () => {
    const region = source.match(/<p\b[^>]*aria-live[^>]*>/s)

    expect(region![0]).toMatch(/sr-only/)
  })

  it('is bound to the shared message, so both refusal paths reach it', async () => {
    // The page-change refusal lives in OpenForm and the final-submit refusal
    // lives in OpenCompleteForm; a region owned by one of them would leave
    // the other silent.
    expect(source).toMatch(/refusalAnnouncement/)
    expect(source).toMatch(/from '~\/lib\/forms\/refusalAnnouncement\.js'/)
  })
})

/**
 * The number itself has to be believable. Telling someone "17 fields need
 * attention" on a form showing 15 problems makes the rest of the message
 * untrustworthy, and they have no way to find the two that do not exist.
 */
describe('how many problems it reports', () => {
  const render = (html: string) => {
    const host = document.createElement('div')
    host.innerHTML = `<div class="form-group">${html}</div>`
    document.body.appendChild(host)
    return host
  }

  beforeEach(() => {
    document.body.innerHTML = ''
    clearRefusalAnnouncement()
  })

  const counted = async (html: string) => {
    const host = render(html)
    const n = announceRefusal(translateHe, host as unknown as Document)
    await nextTick()
    await nextTick()
    host.remove()
    return n
  }

  it('counts a plain field once', async () => {
    expect(await counted('<label for="a">שם</label><input id="a" aria-invalid="true">')).toBe(1)
  })

  it('counts a matrix once, not once per row', async () => {
    // Every row of a matrix carries its own invalid state.
    const matrix = `<label for="m">העדפות</label><div id="m" role="group">
      <div role="radiogroup" aria-invalid="true"></div>
      <div role="radiogroup" aria-invalid="true"></div>
    </div>`

    expect(await counted(matrix)).toBe(1)
  })

  it('counts a phone number once, not once per control', async () => {
    // The country picker and the number box are both marked.
    const phone = `<label for="p">טלפון</label><div id="p">
      <button aria-invalid="true"></button><input aria-invalid="true">
    </div>`

    expect(await counted(phone)).toBe(1)
  })

  it('ignores answers that are fine', async () => {
    const mixed = `<label for="a">שם</label><input id="a" aria-invalid="true">
      <label for="b">גיל</label><input id="b">`

    expect(await counted(mixed)).toBe(1)
  })

  it('says nothing at all when everything is fine', async () => {
    const host = render('<label for="a">שם</label><input id="a">')

    expect(announceRefusal(translateHe, host as unknown as Document)).toBe(0)
    await nextTick()
    expect(refusalAnnouncement.value).toBe('')

    host.remove()
  })

  it('puts the number it counted into the message', async () => {
    const host = render(`<label for="a">שם</label><input id="a" aria-invalid="true">
      <label for="b">גיל</label><input id="b" aria-invalid="true">`)

    announceRefusal(translateHe, host as unknown as Document)
    await nextTick()
    await nextTick()

    expect(refusalAnnouncement.value).toContain('2')

    host.remove()
  })
})

