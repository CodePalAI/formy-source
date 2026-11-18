import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAlert } from '~/composables/useAlert'

const addToast = vi.fn()
const removeToast = vi.fn()
const createOverlay = vi.fn()
const openOverlay = vi.fn()
const closest = vi.fn()
const querySelector = vi.fn()
let decide: (value?: boolean) => void

beforeEach(() => {
  for (const mock of [addToast, removeToast, createOverlay, openOverlay, closest, querySelector]) mock.mockReset()
  closest.mockReturnValue(null)
  querySelector.mockReturnValue({ closest })
  addToast.mockImplementation(options => ({ id: 'toast-id', ...options }))
  openOverlay.mockImplementation(() => new Promise<boolean | undefined>(resolve => { decide = resolve }))
  createOverlay.mockReturnValue({ open: openOverlay })
  vi.stubGlobal('document', { querySelector })
  vi.stubGlobal('useToast', () => ({ add: addToast, remove: removeToast }))
  vi.stubGlobal('useOverlay', () => ({ create: createOverlay }))
  vi.stubGlobal('useNuxtApp', () => ({
    $i18n: { t: (key: string) => key },
  }))
})

afterEach(() => vi.unstubAllGlobals())

describe('confirmations inside a modal', () => {
  beforeEach(() => {
    closest.mockReturnValue({ 'aria-hidden': 'true' })
  })

  it('opens a disposable dialog instead of an inaccessible toast', () => {
    useAlert().confirm('Delete this workspace?', vi.fn())

    expect(createOverlay).toHaveBeenCalledWith(expect.anything(), { destroyOnClose: true })
    expect(openOverlay).toHaveBeenCalledWith({
      title: 'common.are_you_sure',
      message: 'Delete this workspace?',
      successLabel: 'common.yes',
      failureLabel: 'common.no',
      color: 'primary',
    })
    expect(addToast).not.toHaveBeenCalled()
    expect(closest).toHaveBeenCalledWith('[aria-hidden="true"], [inert]')
  })

  it('does nothing until the user confirms and invokes the action exactly once', async () => {
    const success = vi.fn()
    const failure = vi.fn()
    const result = useAlert().confirm('Proceed?', success, failure)
    expect(openOverlay).toHaveBeenCalledOnce()
    expect(success).not.toHaveBeenCalled()

    decide(true)
    decide(true)
    await result

    expect(success).toHaveBeenCalledOnce()
    expect(failure).not.toHaveBeenCalled()
  })

  it('runs only the cancellation callback for an explicit refusal', async () => {
    const success = vi.fn()
    const failure = vi.fn()
    const result = useAlert().confirm('Proceed?', success, failure)
    expect(openOverlay).toHaveBeenCalledOnce()

    decide(false)
    await result

    expect(success).not.toHaveBeenCalled()
    expect(failure).toHaveBeenCalledOnce()
  })

  it('never confirms a dialog dismissed without a decision', async () => {
    const success = vi.fn()
    const failure = vi.fn()
    const result = useAlert().confirm('Proceed?', success, failure)
    expect(openOverlay).toHaveBeenCalledOnce()

    decide()
    await result

    expect(success).not.toHaveBeenCalled()
    expect(failure).not.toHaveBeenCalled()
  })

  it('keeps caller-provided labels, title, message override, and color', () => {
    useAlert().confirm('Original message', vi.fn(), null, 200, {
      title: 'Remove access',
      description: 'Remove the selected connection?',
      successLabel: 'Remove',
      failureLabel: 'Keep',
      color: 'error',
    })

    expect(openOverlay).toHaveBeenCalledWith({
      title: 'Remove access',
      message: 'Remove the selected connection?',
      successLabel: 'Remove',
      failureLabel: 'Keep',
      color: 'error',
    })
  })

  it('propagates a rejected action rather than reporting a false success', async () => {
    const error = new Error('The action failed')
    const result = useAlert().confirm('Proceed?', vi.fn().mockRejectedValue(error))
    expect(openOverlay).toHaveBeenCalledOnce()

    decide(true)

    await expect(result).rejects.toBe(error)
  })

  it('leaves ordinary error and success notifications as toasts', () => {
    const alert = useAlert()
    alert.error('An error')
    alert.success('Saved')

    expect(addToast).toHaveBeenCalledTimes(2)
    expect(createOverlay).not.toHaveBeenCalled()
  })
})

describe('confirmations outside a modal', () => {
  it('preserves the existing toast, duration, return value, and actions', () => {
    const success = vi.fn()
    const failure = vi.fn()
    const result = useAlert().confirm('Proceed?', success, failure, 1234)

    expect(result).toMatchObject({ id: 'toast-id', duration: 1234, description: 'Proceed?' })
    expect(createOverlay).not.toHaveBeenCalled()
    const toast = addToast.mock.calls[0][0]
    expect(toast.actions.map(action => action.label)).toEqual(['common.yes', 'common.no'])
    toast.actions[0].onClick()
    toast.actions[1].onClick()
    expect(success).toHaveBeenCalledOnce()
    expect(failure).toHaveBeenCalledOnce()
  })

  it('keeps the normal behavior when no toast region has mounted', () => {
    querySelector.mockReturnValue(null)
    useAlert().confirm('Proceed?', vi.fn())

    expect(addToast).toHaveBeenCalledOnce()
    expect(createOverlay).not.toHaveBeenCalled()
  })

  it('does not access the document on the server', () => {
    vi.stubGlobal('document', undefined)
    useAlert().confirm('Proceed?', vi.fn())

    expect(addToast).toHaveBeenCalledOnce()
    expect(querySelector).not.toHaveBeenCalled()
    expect(createOverlay).not.toHaveBeenCalled()
  })
})
