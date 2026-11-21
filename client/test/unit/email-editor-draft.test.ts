import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, isProxy, nextTick, reactive, readonly, ref } from 'vue'
import { useEmailEditorDraft } from '../../composables/useEmailEditorDraft.js'

const scopes: ReturnType<typeof effectScope>[] = []
const defaults = { name: '', content: { he: { subject: '', blocks: [] } } }
const hooks = vi.hoisted(() => ({ leave: vi.fn(), update: vi.fn(), listen: vi.fn() }))

vi.mock('vue-router', () => ({
  onBeforeRouteLeave: hooks.leave,
  onBeforeRouteUpdate: hooks.update,
}))
vi.mock('@vueuse/core', () => ({ useEventListener: hooks.listen }))

function editor(source: ReturnType<typeof ref>, confirmLeave?: () => boolean) {
  const scope = effectScope()
  scopes.push(scope)
  return scope.run(() => useEmailEditorDraft(source, defaults, {
    map: (value: typeof defaults) => ({ name: value.name, content: value.content }),
    confirmLeave,
  }))!
}

afterEach(() => {
  scopes.splice(0).forEach(scope => scope.stop())
  vi.clearAllMocks()
})

describe('email editor drafts', () => {
  it('deeply detaches readonly query data, including nested proxies', () => {
    const blocks = reactive([{ type: 'list', items: ['original'] }])
    const source = ref(readonly({ uuid: 'one', name: 'Original', content: { he: { subject: 'Hello', blocks } } }))
    const state = editor(source)
    expect(state.isDirty.value).toBe(false)

    state.draft.content.he.blocks[0].items.push('draft only')
    state.draft.content.he.subject = 'Edited'
    expect(source.value.content.he.subject).toBe('Hello')
    expect(blocks[0].items).toEqual(['original'])
    expect(state.isDirty.value).toBe(true)
  })

  it('keeps edits during polling and resumes refreshes after reverting them', async () => {
    const source = ref({ uuid: 'one', name: 'Original', content: defaults.content })
    const state = editor(source)
    state.draft.name = 'Unsaved'
    source.value = { ...source.value, name: 'Server update' }
    await nextTick()
    expect(state.draft.name).toBe('Unsaved')
    expect(state.isDirty.value).toBe(true)

    state.draft.name = 'Original'
    expect(state.isDirty.value).toBe(false)
    source.value = { ...source.value, name: 'Latest server update' }
    await nextTick()
    expect(state.draft.name).toBe('Latest server update')
  })

  it('accepts a saved response without leaving a false dirty state', () => {
    const state = editor(ref(null))
    state.draft.name = 'New'
    const submitted = state.signature()
    state.commit({ uuid: 'new', name: 'New', content: defaults.content }, submitted)
    expect(state.isDirty.value).toBe(false)
    expect(isProxy(defaults.content)).toBe(false)
    expect(defaults.name).toBe('')
  })

  it('preserves newer edits when a save completes and when its refetch arrives', async () => {
    const source = ref({ uuid: 'one', name: 'Original', content: defaults.content })
    const state = editor(source)
    state.draft.name = 'Submitted'
    const submitted = state.signature()
    state.draft.name = 'More typing'
    const response = { ...source.value, name: 'Submitted' }
    state.commit(response, submitted)
    source.value = response
    await nextTick()
    expect(state.draft.name).toBe('More typing')
    expect(state.isDirty.value).toBe(true)
    state.draft.name = 'Submitted'
    expect(state.isDirty.value).toBe(false)
  })

  it('loads a different record rather than carrying edits into another UUID', async () => {
    const source = ref({ uuid: 'one', name: 'Original', content: defaults.content })
    const state = editor(source)
    state.draft.name = 'Unsaved'
    source.value = { ...source.value, uuid: 'two', name: 'Second' }
    await nextTick()
    expect(state.draft.name).toBe('Second')
    expect(state.isDirty.value).toBe(false)
  })

  it('guards leaving, changing editor UUID, and reloading without guarding unrelated query changes', () => {
    const confirm = vi.fn(() => false)
    const state = editor(ref({ uuid: 'one', name: 'Original', content: defaults.content }), confirm)
    const leave = hooks.leave.mock.calls[0][0]
    const update = hooks.update.mock.calls[0][0]
    const unload = hooks.listen.mock.calls[0][1]
    const from = { params: { uuid: 'one' } }
    const to = { params: { uuid: 'two' } }

    expect(leave()).toBe(true)
    expect(update(to, from)).toBe(true)
    expect(confirm).not.toHaveBeenCalled()

    state.draft.name = 'Unsaved'
    expect(update({ ...from, query: { preview: 'dark' } }, from)).toBe(true)
    expect(confirm).not.toHaveBeenCalled()
    expect(leave()).toBe(false)
    expect(update(to, from)).toBe(false)
    expect(state.draft.name).toBe('Unsaved')
    confirm.mockReturnValueOnce(true)
    expect(update(to, from)).toBe(true)

    const event = { preventDefault: vi.fn(), returnValue: undefined }
    unload(event)
    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(event.returnValue).toBe('')
    state.markClean()
    unload(event)
    expect(event.preventDefault).toHaveBeenCalledOnce()
  })
})
