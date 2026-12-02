import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createSignedVisibilityGuard } from '../../lib/forms/signed-visibility-guard.js'

/**
 * The settings menu and "copy settings from another form" change a form's
 * visibility directly, without the publish button. For a form that collects
 * signatures that is still a publish, and it asks first like every other.
 */
function setup({ answer = 'publish', applies = true } = {}) {
  const form = { id: 7, visibility: 'draft' }
  let current: object | null = form
  let session = 1
  let settle!: (value: string) => void
  const ask = vi.fn(() => (answer === 'deferred'
    ? new Promise<string>((resolve) => { settle = resolve })
    : Promise.resolve(answer)))
  const guard = createSignedVisibilityGuard({
    applies: () => applies,
    ask,
    currentForm: () => current,
    session: () => session,
  })
  // What the editor's watch does with each change.
  const change = (next: string) => {
    const previous = form.visibility
    form.visibility = next
    return guard.onChange(form, previous, next)
  }

  return {
    form,
    ask,
    guard,
    change,
    settle: (value: string) => settle(value),
    leave: () => { current = null },
    newSession: () => { session += 1 },
  }
}

const settled = () => new Promise(resolve => setTimeout(resolve, 0))

describe('publishing a signature form from the settings menu', () => {
  it('takes the change back and asks first', async () => {
    const editor = setup({ answer: 'deferred' })

    expect(editor.change('public')).toBe(true)
    expect(editor.form.visibility).toBe('draft')
    await settled()
    expect(editor.ask).toHaveBeenCalledWith(editor.form)
    expect(editor.guard.isAsking()).toBe(true)
  })

  it('publishes when the author publishes anyway, without asking twice', async () => {
    const editor = setup()

    editor.change('public')
    await settled()

    expect(editor.form.visibility).toBe('public')
    // The watch sees the confirmed change and lets it through.
    expect(editor.guard.onChange(editor.form, 'draft', 'public')).toBe(false)
    expect(editor.ask).toHaveBeenCalledOnce()
  })

  it('keeps the draft on any other answer', async () => {
    for (const answer of ['cancel', 'upgrade']) {
      const editor = setup({ answer })
      editor.change('public')
      await settled()
      expect(editor.form.visibility).toBe('draft')
    }
  })

  it('asks when a closed form reopens too', async () => {
    const editor = setup({ answer: 'cancel' })
    editor.form.visibility = 'closed'

    expect(editor.change('public')).toBe(true)
    await settled()
    expect(editor.form.visibility).toBe('closed')
  })

  it('asks once while a question is open', async () => {
    const editor = setup({ answer: 'deferred' })

    editor.change('public')
    expect(editor.change('public')).toBe(true)
    await settled()
    expect(editor.ask).toHaveBeenCalledOnce()

    editor.settle('publish')
    await settled()
    expect(editor.form.visibility).toBe('public')
  })

  it('drops an answer that comes back to another form, session or choice', async () => {
    const away = setup({ answer: 'deferred' })
    away.change('public')
    await settled()
    away.leave()
    away.settle('publish')
    await settled()
    expect(away.form.visibility).toBe('draft')

    const reloaded = setup({ answer: 'deferred' })
    reloaded.change('public')
    await settled()
    reloaded.newSession()
    reloaded.settle('publish')
    await settled()
    expect(reloaded.form.visibility).toBe('draft')

    const changedMind = setup({ answer: 'deferred' })
    changedMind.change('public')
    await settled()
    changedMind.form.visibility = 'closed'
    changedMind.settle('publish')
    await settled()
    expect(changedMind.form.visibility).toBe('closed')
  })

  it('publishes as asked when the question itself fails', async () => {
    const editor = setup()
    editor.ask.mockImplementationOnce(() => Promise.reject(new Error('dialog failed')))

    editor.change('public')
    await settled()
    expect(editor.form.visibility).toBe('public')
  })

  it('leaves forms nobody signs, and every other change, alone', async () => {
    const plain = setup({ applies: false })
    expect(plain.change('public')).toBe(false)
    expect(plain.form.visibility).toBe('public')

    const editor = setup()
    expect(editor.change('closed')).toBe(false)
    editor.form.visibility = 'public'
    expect(editor.change('draft')).toBe(false)
    await settled()
    expect(editor.ask).not.toHaveBeenCalled()
  })
})

describe('the editor wiring', () => {
  const source = readFileSync(new URL('../../components/open/forms/components/FormEditor.vue', import.meta.url), 'utf8')

  it('runs every visibility change through the guard, after the question cap', () => {
    const watcher = source.slice(source.indexOf('const signedVisibilityGuard = createSignedVisibilityGuard('))
    const body = watcher.slice(0, watcher.indexOf('\n})\n', watcher.indexOf('watch(() => [form.value, form.value?.visibility]')))

    expect(body).toContain("surface: 'editor_settings'")
    expect(body).toContain('collectsSignedDocuments(target)')
    expect(body).toContain('publishingDraft')
    expect(body.indexOf('showFieldCapDialog.value = true')).toBeLessThan(body.indexOf('signedVisibilityGuard.onChange(current, previous, next)'))
  })
})
