import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, nextTick } from 'vue'

/**
 * The editor's entry notices.
 *
 * Anything the author has to read on arrival used to be rendered as a row
 * between the editor's navbar and its workspace. The editor is a flex column,
 * so that row took height from the editing pane, the preview and the field
 * rail — and because these notices settle after the editor has painted, one
 * appearing there shoved the entire creator downwards under the author's
 * cursor. These tests pin the replacement: a modal, read once and closed, that
 * cannot move the surface behind it.
 */

;(globalThis as unknown as Record<string, unknown>).useI18n = () => ({
  t: (key: string) => key,
})

const { useEditorEntryNotices } = await import('../../composables/forms/useEditorEntryNotices')
const FormEditorEntryNotices = (
  await import('../../components/open/forms/components/FormEditorEntryNotices.vue')
).default

const Body = defineComponent({
  template: '<p data-testid="notice-body">notice body</p>',
})

function mountHost() {
  return mount(FormEditorEntryNotices, {
    global: {
      stubs: {
        // UModal teleports its content, which puts the body out of the
        // wrapper's reach. Rendering the slots inline keeps the assertions
        // about the notices rather than about a teleport target.
        UModal: {
          name: 'UModal',
          props: ['open', 'title', 'description'],
          emits: ['update:open'],
          // No root `data-testid` of its own: the host's own
          // `data-testid="editor-entry-notices"` falls through onto this root
          // and would silently replace it.
          template: `<div v-if="open">
            <h2 data-testid="modal-title">{{ title }}</h2>
            <p data-testid="modal-description">{{ description }}</p>
            <slot name="body" /><slot name="footer" />
          </div>`,
        },
        UIcon: { template: '<i />' },
        UButton: {
          props: ['label'],
          emits: ['click'],
          template: '<button @click="$emit(\'click\')">{{ label }}</button>',
        },
      },
    },
  })
}

describe('editor entry notices', () => {
  beforeEach(() => {
    useEditorEntryNotices().clear()
  })

  it('shows nothing at all when nothing needs reading', () => {
    expect(mountHost().find('[data-testid="editor-entry-notices"]').exists()).toBe(false)
  })

  it('shows a queued notice without taking a row in the editor', async () => {
    const wrapper = mountHost()

    useEditorEntryNotices().push({
      id: 'decisions',
      title: 'what we chose',
      description: 'two of them',
      component: Body,
    })
    await nextTick()

    expect(wrapper.find('[data-testid="editor-entry-notices"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="notice-body"]').exists()).toBe(true)
  })

  // One notice speaks for itself: repeating a generic heading above its real
  // one would make the author read the same thing twice.
  it('lets a lone notice title the modal', async () => {
    const wrapper = mountHost()

    useEditorEntryNotices().push({ id: 'one', title: 'what we chose', description: 'two of them' })
    await nextTick()

    expect(wrapper.get('[data-testid="modal-title"]').text()).toBe('what we chose')
    expect(wrapper.get('[data-testid="modal-description"]').text()).toBe('two of them')
  })

  it('falls back to a generic heading once there is more than one', async () => {
    const wrapper = mountHost()
    const { push } = useEditorEntryNotices()

    push({ id: 'one', title: 'what we chose' })
    push({ id: 'two', severity: 'warning', title: 'something was dropped' })
    await nextTick()

    expect(wrapper.get('[data-testid="modal-title"]').text()).toBe('editor.entry_notices.title')
    expect(wrapper.text()).toContain('what we chose')
    expect(wrapper.text()).toContain('something was dropped')
  })

  // A watcher that re-fires, or a component that remounts while the same
  // condition still holds, must not stack the same message twice.
  it('refuses to queue the same notice twice', async () => {
    const wrapper = mountHost()
    const { push } = useEditorEntryNotices()

    push({ id: 'decisions', title: 'what we chose' })
    push({ id: 'decisions', title: 'what we chose' })
    await nextTick()

    expect(wrapper.findAll('[data-testid="editor-entry-notice-decisions"]')).toHaveLength(1)
  })

  it('settles every notice it was showing when it is closed', async () => {
    const wrapper = mountHost()
    const { push } = useEditorEntryNotices()
    const clearDecisions = vi.fn()
    const clearOther = vi.fn()

    push({ id: 'decisions', title: 'what we chose', onDismiss: clearDecisions })
    push({ id: 'other', title: 'something else', onDismiss: clearOther })
    await nextTick()

    await wrapper.get('[data-testid="editor-entry-notices-dismiss"]').trigger('click')

    expect(clearDecisions).toHaveBeenCalledTimes(1)
    expect(clearOther).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-testid="editor-entry-notices"]').exists()).toBe(false)
  })

  // Escape and the backdrop are ways out too, and each of them has to settle
  // the notices — otherwise closing that way leaves them to reappear.
  it('settles notices when it is closed from outside the button', async () => {
    const wrapper = mountHost()
    const onDismiss = vi.fn()

    useEditorEntryNotices().push({ id: 'decisions', title: 'what we chose', onDismiss })
    await nextTick()

    await wrapper.findComponent({ name: 'UModal' }).vm.$emit('update:open', false)

    expect(onDismiss).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-testid="editor-entry-notices"]').exists()).toBe(false)
  })

  // Leaving the editor drops what is queued without recording it as read: a
  // notice the author never saw should still be there next time.
  it('drops unread notices on the way out without marking them read', async () => {
    const wrapper = mountHost()
    const onDismiss = vi.fn()

    useEditorEntryNotices().push({ id: 'decisions', title: 'what we chose', onDismiss })
    await nextTick()

    wrapper.unmount()

    expect(onDismiss).not.toHaveBeenCalled()
    expect(useEditorEntryNotices().notices.value).toHaveLength(0)
  })

  it('ignores a notice with no identity, which could never be dismissed', async () => {
    const wrapper = mountHost()

    useEditorEntryNotices().push({ title: 'nameless' } as never)
    await nextTick()

    expect(wrapper.find('[data-testid="editor-entry-notices"]').exists()).toBe(false)
  })
})
