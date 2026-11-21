// @vitest-environment nuxt
/**
 * The card shown for a file a respondent has already attached.
 *
 * Its only control removes the file, which is what someone reaches for
 * immediately after attaching the wrong one -- so it has to be operable, hit-
 * able, and it has to say *which* file it removes when several are attached.
 */
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import UploadedFile from '../../components/forms/heavy/components/UploadedFile.vue'
import { translateHe } from '../support/i18n'

const mountCard = (props: Record<string, unknown> = {}) =>
  mount(UploadedFile, {
    props: { file: { file: { name: 'חוזה-חתום.pdf' }, src: 'blob:x' }, ...props },
    global: { mocks: { $t: translateHe } },
  })

describe('removing an attached file', () => {
  it('is a button, so the space bar works and a strict CSP does not block it', () => {
    // It used to be `<a href="javascript:void(0)" role="button">`: anchors are
    // not activated by Space, and `javascript:` hrefs are refused outright
    // when a content-security policy is in force.
    const remove = mountCard().find('button')

    expect(remove.exists()).toBe(true)
    expect(remove.attributes('type')).toBe('button')
    expect(mountCard().html()).not.toContain('javascript:void')
  })

  it('is big enough to hit with a thumb', () => {
    const remove = mountCard().find('button')

    expect(remove.classes()).toContain('min-h-11')
    expect(remove.classes()).toContain('min-w-11')
  })

  it('says which file it removes', () => {
    // Three attachments used to give three controls all announcing "remove
    // file", with no way to tell them apart without sight.
    const remove = mountCard().find('button')

    expect(remove.attributes('aria-label')).toContain('חוזה-חתום.pdf')
  })

  it('is not offered at all when removal is not allowed', () => {
    expect(mountCard({ showRemove: false }).find('button').exists()).toBe(false)
    expect(mountCard({ disabled: true }).find('button').exists()).toBe(false)
  })
})

describe('what the card announces on its own', () => {
  it('does not read the preview image out as well as the file name', () => {
    // The name is already written beneath it, so an announced thumbnail means
    // hearing the same attachment twice.
    expect(mountCard().find('img').attributes('alt')).toBe('')
  })

  it('keeps its decorative icons out of the way', () => {
    const icons = mountCard({ file: { file: { name: 'a.pdf' }, src: null } }).findAll('svg')

    expect(icons.length).toBeGreaterThan(0)
    icons.forEach(icon => expect(icon.attributes('aria-hidden')).toBe('true'))
  })
})
