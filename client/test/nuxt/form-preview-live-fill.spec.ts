// @vitest-environment nuxt
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { effectScope, nextTick, ref } from 'vue'
import { useFormPreviewLiveFill } from '~/composables/useFormPreviewLiveFill.js'
import { useWorkingFormStore } from '~/stores/working_form.js'

/**
 * The bridge between the builder's אינטרנט preview and its PDF preview.
 *
 * The composable reads the web preview's form-manager data and decides what the
 * PDF page is allowed to draw. Its rules only show up as behaviour over time
 * (debounce, "has the author touched anything yet?", restart), so they are
 * exercised here with fake timers rather than left to a manual click-through.
 */
const DEBOUNCE_MS = 140

/** Run the composable in its own scope, the way a component would. */
function withLiveFill(source, options) {
  const scope = effectScope()
  const fill = scope.run(() => useFormPreviewLiveFill(source, options))
  return { fill, dispose: () => scope.stop() }
}

/** Let the source watcher fire, then let its debounce elapse. */
async function settle() {
  await nextTick()
  vi.advanceTimersByTime(DEBOUNCE_MS)
  await nextTick()
}

/**
 * Change the preview data the way a person does: an input event on the web
 * preview, then the manager's data moving. Nothing is mirrored without the
 * first half — see `noteUserInput()`.
 */
async function type(fill, source, data) {
  fill.noteUserInput()
  source.value = data
  await settle()
}

describe('useFormPreviewLiveFill', () => {
  let scope

  beforeEach(() => {
    setActivePinia(createPinia())
    vi.useFakeTimers()
    scope = null
  })

  afterEach(() => {
    scope?.dispose()
    vi.useRealTimers()
  })

  const start = (source, options) => {
    scope = withLiveFill(source, options)
    return scope.fill
  }

  it('does not mirror the form a manager reports at rest', async () => {
    // Prefills, default values and URL params are already in the data before
    // the author does anything. A blank printable form must stay blank.
    const source = ref({ when: '2026-08-03', city: 'חיפה' })
    const fill = start(source)

    await settle()

    expect(fill.hasAnswers.value).toBe(false)
    expect(fill.submission.value).toBe(null)
    expect(useWorkingFormStore().previewAnswers).toEqual({})
  })

  it('mirrors the first real edit, prefills included', async () => {
    const source = ref({ when: '2026-08-03', name: '' })
    const fill = start(source)
    await settle()

    await type(fill, source, { when: '2026-08-03', name: 'ישראל ישראלי' })

    // Once the author is filling the form in, the prefilled value is part of
    // the fill too — the PDF shows the document as it stands, not a diff.
    expect(fill.answers.value).toEqual({ when: '2026-08-03', name: 'ישראל ישראלי' })
    expect(fill.answerCount.value).toBe(2)
    expect(fill.submission.value).toEqual({ data: { when: '2026-08-03', name: 'ישראל ישראלי' } })
  })

  it('picks up an in-place mutation of a nested answer', async () => {
    // Matrix inputs write into the existing answer object rather than replacing
    // it, so a shallow watch would never see the change.
    const source = ref({ grid: { 'שורה א': '' } })
    const fill = start(source)
    await settle()

    fill.noteUserInput()
    source.value.grid['שורה א'] = 'כן'
    await settle()

    expect(fill.answers.value).toEqual({ grid: { 'שורה א': 'כן' } })
  })

  it('repaginates once for a burst of keystrokes', async () => {
    const source = ref({ name: '' })
    const fill = start(source)
    await settle()

    const spy = vi.spyOn(useWorkingFormStore(), 'setPreviewAnswers')
    for (const value of ['י', 'יש', 'ישר', 'ישרא', 'ישראל']) {
      fill.noteUserInput()
      source.value = { name: value }
      await nextTick()
      vi.advanceTimersByTime(DEBOUNCE_MS - 20)
    }
    vi.advanceTimersByTime(DEBOUNCE_MS)
    await nextTick()

    expect(spy).toHaveBeenCalledTimes(1)
    expect(fill.answers.value).toEqual({ name: 'ישראל' })
  })

  it('flushes on demand so switching tabs is never a tick behind', async () => {
    const source = ref({ name: '' })
    const fill = start(source)
    await settle()

    fill.noteUserInput()
    source.value = { name: 'ישראל' }
    await nextTick()
    // Mid-debounce: the author has just hit the PDF tab.
    fill.flush()

    expect(fill.answers.value).toEqual({ name: 'ישראל' })
  })

  it('keeps the fill when the preview unmounts for a tick', async () => {
    // The web preview is kept alive with `v-show`, but HMR and form swaps can
    // still drop the manager briefly. That must not wipe the PDF page.
    const source = ref({ name: '' })
    const fill = start(source)
    await settle()
    await type(fill, source, { name: 'ישראל' })

    source.value = null
    await settle()

    expect(fill.answers.value).toEqual({ name: 'ישראל' })
  })

  it('drops the fill and re-baselines after a restart', async () => {
    const source = ref({ when: '2026-08-03', name: '' })
    const fill = start(source)
    await settle()
    await type(fill, source, { when: '2026-08-03', name: 'ישראל' })
    expect(fill.hasAnswers.value).toBe(true)

    // "התחלה מחדש" resets the web form back to its prefilled state.
    fill.discard()
    source.value = { when: '2026-08-03', name: '' }
    await nextTick()
    fill.rebaseline()
    await settle()

    expect(fill.hasAnswers.value).toBe(false)
    expect(fill.submission.value).toBe(null)

    // ...and the next real edit is mirrored again.
    await type(fill, source, { when: '2026-08-03', name: 'שרה' })
    expect(fill.answers.value).toEqual({ when: '2026-08-03', name: 'שרה' })
  })

  it('stops syncing once its scope is disposed', async () => {
    const source = ref({ name: '' })
    const fill = start(source)
    await settle()

    fill.noteUserInput()
    source.value = { name: 'ישראל' }
    await nextTick()
    scope.dispose()
    vi.advanceTimersByTime(DEBOUNCE_MS * 4)
    await nextTick()

    expect(fill.hasAnswers.value).toBe(false)
  })

  it('still mirrors a payload it cannot fingerprint', async () => {
    // File uploads and cyclic values can't be serialized, so the "is this still
    // the pristine form?" check can't answer. It errs towards "something
    // changed" rather than silently freezing the PDF page forever.
    const pristine = { name: 'ישראל' }
    pristine.self = pristine
    const source = ref(pristine)
    const fill = start(source)
    await settle()
    expect(fill.hasAnswers.value).toBe(false)

    const edited = { name: 'שרה' }
    edited.self = edited
    await type(fill, source, edited)

    expect(fill.answers.value.name).toBe('שרה')
  })

  // The preview's form manager is not a passive mirror: it re-stamps prefills
  // the author edits in the field sidebar, re-derives computed fields when their
  // formula changes and rebuilds its structure when the presentation style
  // changes. Every one of those looks, from here, exactly like a keystroke.
  describe('writes that came from the editor, not from a person', () => {
    it('does not treat a prefill the author just configured as a fill', async () => {
      const source = ref({ name: '' })
      const fill = start(source)
      await settle()

      source.value = { name: '', when: '2026-08-03' }
      await settle()

      expect(fill.hasAnswers.value).toBe(false)
      expect(fill.submission.value).toBe(null)
    })

    it('does not treat a re-derived computed field as a fill', async () => {
      // Swapping a time-difference field's endpoints rewrites its formula, so
      // `displayData` changes without `properties` prefill config changing at
      // all — the case a prefill-only signal misses.
      const source = ref({ a: '09:00', b: '12:30', diff: '3.5 שעות' })
      const fill = start(source)
      await settle()

      source.value = { a: '09:00', b: '12:30', diff: '-3.5 שעות' }
      await settle()

      expect(fill.hasAnswers.value).toBe(false)
    })

    it('keeps mirroring what a person types afterwards', async () => {
      const source = ref({ name: '' })
      const fill = start(source)
      await settle()

      source.value = { name: '', when: '2026-08-03' }
      await settle()
      expect(fill.hasAnswers.value).toBe(false)

      await type(fill, source, { name: 'דנה', when: '2026-08-03' })

      expect(fill.hasAnswers.value).toBe(true)
      // The absorbed prefill rides along, so a filled page has no holes.
      expect(fill.answers.value).toEqual({ name: 'דנה', when: '2026-08-03' })
    })

    it('keeps a fill made moments before the author clicked the PDF tab', async () => {
      // The tab sits outside the preview, so clicking it counts as authoring
      // and drops the engagement. If the arming decision were taken when the
      // debounce elapses rather than when the change was seen, a quick switch
      // would silently swallow what the author just typed — the exact flow this
      // whole feature exists for.
      const source = ref({ name: '' })
      const fill = start(source)
      await settle()

      fill.noteUserInput()
      source.value = { name: 'רות' }
      await nextTick()

      fill.noteForeignInput()
      fill.flush()
      await nextTick()

      expect(fill.answers.value).toEqual({ name: 'רות' })
    })

    it('arms a batch in which any one change was the author typing', async () => {
      // A prefill re-stamp landing in the same debounce window as a keystroke
      // must not disarm it: what is on screen is what should print.
      const source = ref({ name: '' })
      const fill = start(source)
      await settle()

      fill.noteUserInput()
      source.value = { name: 'רות' }
      await nextTick()

      fill.noteForeignInput()
      source.value = { name: 'רות', city: 'חיפה' }
      await settle()

      expect(fill.answers.value).toEqual({ name: 'רות', city: 'חיפה' })
    })

    it('stops trusting the preview once the author goes back to the editor', async () => {
      // Clicked in the preview without changing anything, then went to the field
      // sidebar. What the editor writes next is not a fill.
      const source = ref({ name: '' })
      const fill = start(source)
      await settle()

      fill.noteUserInput()
      fill.noteForeignInput()
      source.value = { name: '', when: '2026-08-03' }
      await settle()

      expect(fill.hasAnswers.value).toBe(false)
    })

    it('does not let a stale interaction arm a much later write', async () => {
      const source = ref({ name: '' })
      const fill = start(source)
      await settle()

      fill.noteUserInput()
      vi.advanceTimersByTime(120_000)
      source.value = { name: '', when: '2026-08-03' }
      await settle()

      expect(fill.hasAnswers.value).toBe(false)
    })

    it('still credits a control that reports its value long afterwards', async () => {
      // A barcode scanned through the camera or a file chosen in an OS dialog
      // can take many seconds to come back, and it may be the only thing the
      // author filled in. The interaction stays attributable until the editor
      // is touched.
      const source = ref({ code: '' })
      const fill = start(source)
      await settle()

      fill.noteUserInput()
      vi.advanceTimersByTime(20_000)
      source.value = { code: '7290011234567' }
      await settle()

      expect(fill.answers.value).toEqual({ code: '7290011234567' })
    })

    it('keeps an engagement alive while a teleported picker is open', async () => {
      // A select popover renders outside the preview subtree, so picking an
      // option is a "related" interaction — it must not expire the engagement
      // that opened it, however long the author browses the list.
      const source = ref({ topic: '' })
      const fill = start(source)
      await settle()

      fill.noteUserInput()
      vi.advanceTimersByTime(25_000)
      fill.noteRelatedInput()
      vi.advanceTimersByTime(25_000)
      fill.noteRelatedInput()
      source.value = { topic: 'דיור' }
      await settle()

      expect(fill.answers.value).toEqual({ topic: 'דיור' })
    })

    it('never lets a teleported layer create an engagement on its own', async () => {
      // The editor's own dropdowns teleport too. The click that opened one
      // landed on the editor, so it must not count as working in the preview.
      const source = ref({ name: '' })
      const fill = start(source)
      await settle()

      fill.noteForeignInput()
      fill.noteRelatedInput()
      source.value = { name: '', when: '2026-08-03' }
      await settle()

      expect(fill.hasAnswers.value).toBe(false)
    })

    it('leaves an already-filled preview alone', async () => {
      // Once a person is filling the form the mirror carries prefills too, so
      // there is nothing left to protect.
      const source = ref({ name: '' })
      const fill = start(source)
      await settle()
      await type(fill, source, { name: 'דנה' })
      expect(fill.hasAnswers.value).toBe(true)

      source.value = { name: 'דנה', when: '2026-08-03' }
      await settle()

      expect(fill.answers.value).toEqual({ name: 'דנה', when: '2026-08-03' })
    })
  })

  // Checkboxes, toggles, ratings and sliders write into the manager from their
  // own mounted() hook with no user action: `false`, `false`, `0`, `0`. On
  // screen those read as unanswered, but the PDF renderers draw `false` as a
  // ticked "לא" and `0` as a lit first pill — so mirroring them would make a
  // blank printable form assert answers nobody gave.
  describe('mount-time sentinels', () => {
    it('does not mirror defaults the author never chose', async () => {
      const source = ref({ consent: false, stars: 0, level: 0 })
      const fill = start(source)
      await settle()

      await type(fill, source, { consent: false, stars: 0, level: 0, name: 'ישראל' })

      expect(fill.answers.value).toEqual({ name: 'ישראל' })
      expect(fill.answerCount.value).toBe(1)
    })

    it('mirrors a sentinel the author actually chose', async () => {
      const source = ref({ consent: false, name: '' })
      const fill = start(source)
      await settle()

      await type(fill, source, { consent: true, name: '' })

      expect(fill.answers.value).toEqual({ consent: true })
    })

    it('keeps a prefilled value the author cleared', async () => {
      const source = ref({ city: 'ירושלים', consent: false })
      const fill = start(source)
      await settle()

      await type(fill, source, { city: '', consent: false })

      // The erasure is a real edit; the untouched checkbox still is not.
      expect(fill.answers.value).toEqual({ city: '' })
    })

    it('still mirrors prefills alongside what was typed', async () => {
      const source = ref({ city: 'ירושלים', consent: false })
      const fill = start(source)
      await settle()

      await type(fill, source, { city: 'ירושלים', consent: false, name: 'ישראל' })

      expect(fill.answers.value).toEqual({ city: 'ירושלים', name: 'ישראל' })
    })

    it('ignores a control that mounts after the fill started', async () => {
      const source = ref({ name: '' })
      const fill = start(source)
      await settle()
      await type(fill, source, { name: 'ישראל' })

      source.value = { name: 'ישראל', lateConsent: false }
      await settle()

      expect(fill.answers.value).toEqual({ name: 'ישראל' })
    })
  })


  // A computed field is *derived*: nothing stamps it from a mounted() hook, and
  // it is absent from the map until it first resolves — so it can never be in
  // the baseline-answered set. A computed zero is a read-out the web pane shows
  // ("00:00", 'סה"כ 0 ₪'), not an untouched control, so the sentinel rule must
  // not reach it.
  describe('derived (computed) fields', () => {
    const derivedKeys = ref(new Set(['total']))

    it('mirrors a computed field that resolves to zero', async () => {
      const source = ref({ qty: '', total: undefined })
      const fill = start(source, { derivedKeys })
      await settle()

      await type(fill, source, { qty: '0', total: 0 })

      expect(fill.answers.value).toEqual({ qty: '0', total: 0 })
    })

    it('still drops an untouched control alongside it', async () => {
      const source = ref({ consent: false })
      const fill = start(source, { derivedKeys })
      await settle()

      await type(fill, source, { consent: false, total: 0, name: 'ישראל' })

      expect(fill.answers.value).toEqual({ total: 0, name: 'ישראל' })
    })

    it('tracks a formula the author adds mid-session', async () => {
      const keys = ref(new Set())
      const source = ref({ name: '' })
      const fill = start(source, { derivedKeys: keys })
      await settle()

      await type(fill, source, { name: 'ישראל', total: 0 })
      expect(fill.answers.value).toEqual({ name: 'ישראל' })

      keys.value = new Set(['total'])
      await type(fill, source, { name: 'ישראלי', total: 0 })
      expect(fill.answers.value).toEqual({ name: 'ישראלי', total: 0 })
    })
  })

})
