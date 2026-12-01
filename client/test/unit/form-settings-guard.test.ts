import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useFormSettingsGuard } from '../../composables/forms/useFormSettingsGuard.js'

/**
 * Minimal stand-in for the `vForm` error bag the real form carries. The guard
 * only ever calls set/get/clear, and using a real one would drag the whole
 * Form class (and Nuxt auto-imports) into a plain unit test.
 */
function makeErrors() {
  const bag = {}
  return {
    bag,
    set: (field, message) => { bag[field] = message },
    get: field => bag[field],
    clear: (field) => { delete bag[field] },
    has: field => Object.prototype.hasOwnProperty.call(bag, field),
  }
}

function makeForm(overrides = {}) {
  return {
    title: 'Contact us',
    visibility: 'public',
    submit_button_text: 'Send',
    errors: makeErrors(),
    ...overrides,
  }
}

describe('useFormSettingsGuard — clean tab', () => {
  it('lets the user leave without saving when nothing changed', () => {
    const save = vi.fn().mockResolvedValue({})
    const form = makeForm()
    const guard = useFormSettingsGuard({ getForm: () => form, save })

    guard.captureBaseline('general')

    return guard.requestLeave('general').then((allowed) => {
      expect(allowed).toBe(true)
      expect(save).not.toHaveBeenCalled()
    })
  })
})

describe('useFormSettingsGuard — dirty tab', () => {
  let form
  let save
  let guard

  beforeEach(() => {
    form = makeForm()
    save = vi.fn().mockResolvedValue({})
    guard = useFormSettingsGuard({ getForm: () => form, save })
    guard.captureBaseline('general')
  })

  it('saves before allowing the move', () => {
    form.title = 'Renamed'

    return guard.requestLeave('general').then((allowed) => {
      expect(save).toHaveBeenCalledTimes(1)
      expect(allowed).toBe(true)
    })
  })

  it('waits for the save to settle rather than firing and forgetting', () => {
    let release
    save.mockImplementation(() => new Promise((resolve) => { release = resolve }))
    form.title = 'Renamed'

    let settled = false
    const pending = guard.requestLeave('general').then(() => { settled = true })

    return Promise.resolve().then(() => {
      expect(settled).toBe(false)
      expect(guard.isSaving.value).toBe(true)
      release({})
      return pending
    }).then(() => {
      expect(settled).toBe(true)
      expect(guard.isSaving.value).toBe(false)
    })
  })

  // The editor already shows a failed save in the navbar pill and its own error
  // modal. Holding the user in the tab on top of that gives them a second
  // problem with no second way out.
  it('still allows the move when the save fails', () => {
    save.mockRejectedValue(new Error('network'))
    form.title = 'Renamed'

    return guard.requestLeave('general').then((allowed) => {
      expect(allowed).toBe(true)
      expect(guard.isSaving.value).toBe(false)
    })
  })

  it('ignores edits made in a different tab', () => {
    form.custom_css = 'body{}'

    return guard.requestLeave('general').then(() => {
      expect(save).not.toHaveBeenCalled()
    })
  })
})

describe('useFormSettingsGuard — invalid tab', () => {
  let form
  let save
  let onFocusIssue
  let guard

  beforeEach(() => {
    form = makeForm()
    save = vi.fn().mockResolvedValue({})
    onFocusIssue = vi.fn()
    guard = useFormSettingsGuard({ getForm: () => form, save, onFocusIssue })
    guard.captureBaseline('general')
    form.title = ''
  })

  it('blocks instead of saving, and surfaces the error on the field', () => {
    let settled = null
    guard.requestLeave('general').then((allowed) => { settled = allowed })

    return Promise.resolve().then(() => {
      expect(guard.isBlocking.value).toBe(true)
      expect(guard.blockedTabId.value).toBe('general')
      expect(guard.blockedIssues.value[0].key).toBe('title')
      expect(form.errors.has('title')).toBe(true)
      expect(save).not.toHaveBeenCalled()
      expect(settled).toBe(null)
    })
  })

  it('keeps the user in the tab when they choose to fix it', () => {
    const pending = guard.requestLeave('general')
    guard.resolveBlock('fix')

    return pending.then((allowed) => {
      expect(allowed).toBe(false)
      expect(guard.isBlocking.value).toBe(false)
      expect(onFocusIssue).toHaveBeenCalledWith(expect.objectContaining({ key: 'title' }))
      // The bad value is still there — "fix" means "let me keep editing".
      expect(form.title).toBe('')
    })
  })

  it('reverts to the tab baseline when they choose to undo', () => {
    const pending = guard.requestLeave('general')
    guard.resolveBlock('discard')

    return pending.then((allowed) => {
      expect(allowed).toBe(true)
      expect(form.title).toBe('Contact us')
      expect(form.errors.has('title')).toBe(false)
      expect(guard.isBlocking.value).toBe(false)
    })
  })

  it('undoes every change in the tab, not just the invalid one', () => {
    form.visibility = 'draft'
    const pending = guard.requestLeave('general')
    guard.resolveBlock('discard')

    return pending.then(() => {
      expect(form.visibility).toBe('public')
    })
  })

  it('does not touch fields owned by other tabs when undoing', () => {
    form.custom_css = 'body{color:red}'
    const pending = guard.requestLeave('general')
    guard.resolveBlock('discard')

    return pending.then(() => {
      expect(form.custom_css).toBe('body{color:red}')
    })
  })

  it('refuses a second navigation while the dialog is up', () => {
    guard.requestLeave('general')

    return guard.requestLeave('general').then((allowed) => {
      expect(allowed).toBe(false)
    })
  })
})

describe('useFormSettingsGuard — baseline', () => {
  it('treats the newly entered tab as the next undo point', () => {
    const form = makeForm({ custom_css: 'body{}' })
    const guard = useFormSettingsGuard({ getForm: () => form, save: vi.fn().mockResolvedValue({}) })

    guard.captureBaseline('custom-code')
    form.custom_css = 'body{color:red}'
    guard.captureBaseline('custom-code')

    expect(guard.isDirty('custom-code')).toBe(false)
  })

  it('reports nothing dirty for a tab it has no baseline for', () => {
    const form = makeForm()
    const guard = useFormSettingsGuard({ getForm: () => form })

    guard.captureBaseline('general')

    expect(guard.isDirty('seo')).toBe(false)
  })

  it('survives being used without a save function', () => {
    const form = makeForm()
    const guard = useFormSettingsGuard({ getForm: () => form })

    guard.captureBaseline('general')
    form.title = 'Renamed'

    return guard.requestLeave('general').then((allowed) => {
      expect(allowed).toBe(true)
    })
  })
})

describe('useFormSettingsGuard — problems the user did not create', () => {
  it('lets an untouched tab through even when it does not validate', () => {
    // A form saved before these rules existed can sit with a blank submit
    // label; it renders a translated default, so it is not the user's problem
    // and must not trap them the moment they open the tab.
    const save = vi.fn().mockResolvedValue({})
    const form = makeForm({ submit_button_text: '' })
    const guard = useFormSettingsGuard({ getForm: () => form, save })

    guard.captureBaseline('submission')

    return guard.requestLeave('submission').then((allowed) => {
      expect(allowed).toBe(true)
      expect(guard.isBlocking.value).toBe(false)
      expect(save).not.toHaveBeenCalled()
    })
  })

  it('still saves an edit made elsewhere on a tab that arrived broken', () => {
    const save = vi.fn().mockResolvedValue({})
    const form = makeForm({ submit_button_text: '', re_fillable: false })
    const guard = useFormSettingsGuard({ getForm: () => form, save })

    guard.captureBaseline('submission')
    form.redirect_url = 'https://example.com/thanks'

    return guard.requestLeave('submission').then((allowed) => {
      expect(allowed).toBe(true)
      expect(guard.isBlocking.value).toBe(false)
      expect(save).toHaveBeenCalledTimes(1)
    })
  })

  it('blocks a problem the edit introduced, even on a field left blank', () => {
    // Turning on re-fill makes its (untouched, blank) button label suddenly
    // required. The user caused that, so it blocks.
    const save = vi.fn().mockResolvedValue({})
    const form = makeForm({ re_fillable: false, re_fill_button_text: '' })
    const guard = useFormSettingsGuard({ getForm: () => form, save })

    guard.captureBaseline('submission')
    form.re_fillable = true

    const pending = guard.requestLeave('submission')
    expect(guard.isBlocking.value).toBe(true)
    expect(guard.blockedIssues.value.map(i => i.key)).toContain('re_fill_button_text')

    guard.resolveBlock('discard')
    return pending.then((allowed) => {
      expect(allowed).toBe(true)
      expect(form.re_fillable).toBe(false)
    })
  })

  it('blocks when an already-invalid field is edited into a different fault', () => {
    const save = vi.fn().mockResolvedValue({})
    const form = makeForm({ title: '' })
    const guard = useFormSettingsGuard({ getForm: () => form, save })

    guard.captureBaseline('general')
    form.title = 'x'.repeat(256)

    const pending = guard.requestLeave('general')
    expect(guard.isBlocking.value).toBe(true)
    expect(guard.blockedIssues.value[0].messageKey).toContain('title_too_long')

    guard.resolveBlock('discard')
    return pending.then(() => expect(form.title).toBe(''))
  })
})

describe('useFormSettingsGuard — reporting the outcome of a leave', () => {
  it('reports a save so the caller can confirm it', () => {
    const save = vi.fn().mockResolvedValue({})
    const form = makeForm()
    const guard = useFormSettingsGuard({ getForm: () => form, save })

    guard.captureBaseline('general')
    form.title = 'Renamed'

    return guard.requestLeave('general', { closing: true }).then(() => {
      expect(guard.savedOnLeave.value).toBe(true)
    })
  })

  it('reports nothing when there was nothing to save', () => {
    const save = vi.fn().mockResolvedValue({})
    const form = makeForm()
    const guard = useFormSettingsGuard({ getForm: () => form, save })

    guard.captureBaseline('general')

    return guard.requestLeave('general', { closing: true }).then(() => {
      expect(save).not.toHaveBeenCalled()
      expect(guard.savedOnLeave.value).toBe(false)
    })
  })

  it('never claims a save that failed', () => {
    // Navigation is still allowed on a failed save, but telling the user their
    // settings were saved when they were not is worse than saying nothing.
    const save = vi.fn().mockRejectedValue(new Error('offline'))
    const form = makeForm()
    const guard = useFormSettingsGuard({ getForm: () => form, save })

    guard.captureBaseline('general')
    form.title = 'Renamed'

    return guard.requestLeave('general', { closing: true }).then((allowed) => {
      expect(allowed).toBe(true)
      expect(guard.savedOnLeave.value).toBe(false)
    })
  })

  it('remembers whether the refused action was a close or a tab switch', () => {
    const save = vi.fn().mockResolvedValue({})
    const form = makeForm()
    const guard = useFormSettingsGuard({ getForm: () => form, save })

    guard.captureBaseline('general')
    form.title = ''

    const pending = guard.requestLeave('general', { closing: true })
    expect(guard.isBlocking.value).toBe(true)
    expect(guard.blockedByClose.value).toBe(true)

    guard.resolveBlock('discard')
    return pending.then(() => {
      // Same tab, same fault, but reached by switching tabs this time.
      form.title = ''
      const next = guard.requestLeave('general')
      expect(guard.isBlocking.value).toBe(true)
      expect(guard.blockedByClose.value).toBe(false)

      guard.resolveBlock('discard')
      return next
    })
  })
})
