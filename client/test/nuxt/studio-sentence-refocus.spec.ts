import { afterEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { mountSuspended } from '@nuxt/test-utils/runtime'

// @ts-expect-error SFC import transformed by Nuxt Vitest
import AnswerSentence from '~/components/studio/map/AnswerSentence.vue'

/**
 * A folder taken away with its ✕: the ✕ goes, so once the answer is read again
 * the keyboard lands on «+ תנאי». Not when the person has moved on meanwhile,
 * for instance to type the next question: they keep their place.
 */
const stubs = {
  UIcon: true,
  UPopover: { props: ['open'], template: '<span><slot /><span v-if="open" class="popover-content"><slot name="content" /></span></span>' },
  UInput: true,
  UButton: { props: ['label'], template: '<button type="button" v-bind="$attrs">{{ label }}</button>' },
  UCheckbox: true,
}

const query = { all: [{ phrase: 'פקס' }], any: [], variants_of: null, filters: { folders: ['נכות כללית'] } }

async function clearedWhileReading() {
  let wrapper: Awaited<ReturnType<typeof mountSuspended>>
  // The page marks the answer busy as soon as the sentence asks for it again
  wrapper = await mountSuspended(AnswerSentence, {
    props: { query, count: 12, folders: ['נכות כללית'], busy: false },
    attrs: { onRerun: () => { wrapper.setProps({ busy: true }) } },
    global: { stubs },
    attachTo: document.body,
  })
  await wrapper.get('[data-testid="studio-sentence-folder-clear"]').trigger('click')
  return wrapper
}

/** The answer is back: the sentence stops being busy, and it settles (the focus moves a tick after). */
async function answerRead(wrapper: Awaited<ReturnType<typeof mountSuspended>>) {
  await wrapper.setProps({ busy: false })
  await nextTick()
  await nextTick()
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('the sentence after a folder is taken away', () => {
  it('puts the keyboard on «+ תנאי» once the answer is read', async () => {
    const wrapper = await clearedWhileReading()
    expect(wrapper.emitted('rerun')).toHaveLength(1)
    expect(document.activeElement).not.toBe(wrapper.get('[data-testid="studio-sentence-add"]').element)

    await answerRead(wrapper)
    expect(document.activeElement).toBe(wrapper.get('[data-testid="studio-sentence-add"]').element)
  })

  it('leaves the focus where the person moved it while the answer was read', async () => {
    const wrapper = await clearedWhileReading()
    const box = document.createElement('input')
    document.body.appendChild(box)
    box.focus()

    await answerRead(wrapper)
    expect(document.activeElement).toBe(box)
  })
})
