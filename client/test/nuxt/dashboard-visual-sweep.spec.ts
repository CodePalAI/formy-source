// @vitest-environment nuxt
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import TourOffer from '~/components/onboarding/TourOffer.vue'
import { isolate } from '~/lib/bidi.js'
import { revealInStrip } from '~/lib/browser/reveal-in-strip.js'

/**
 * Visual regressions found in the dashboard sweep of 7 Dec 2026, each seen in a
 * real browser at 390, 768 and 1440 px before it was fixed.
 */

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const source = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')

const mounted: VueWrapper[] = []
afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
})

const global = {
  stubs: {
    UIcon: true,
    Transition: false,
    UButton: { props: ['label'], template: '<button type="button">{{ label }}</button>' },
  },
}

describe('TourOffer beside the dashboard sidebar', () => {
  const overlay = (props: Record<string, unknown>) => {
    const wrapper = mount(TourOffer, { props: { show: true, i18nPrefix: 'x', ...props }, global })
    mounted.push(wrapper)
    return wrapper.get('[data-testid="tour-offer"]').element.parentElement as HTMLElement
  }

  // The sidebar is fixed on the inline-start edge from `sm` up and stacks
  // above the card (z-60 over z-40); a card aligned to that edge was half
  // hidden behind it on the responses, contacts and bulk-send screens.
  it('clears the 16rem sidebar and only drops to the corner from lg up', () => {
    const classes = overlay({ besideSidebar: true }).className
    expect(classes).toContain('sm:ps-[17.5rem]')
    expect(classes).toContain('lg:pb-6')
    expect(classes).not.toContain('sm:pb-6')
  })

  it('keeps the plain corner placement where there is no sidebar', () => {
    const classes = overlay({}).className
    expect(classes).toContain('sm:pb-6')
    expect(classes).not.toContain('sm:ps-[17.5rem]')
  })

  it.each([
    'pages/contacts.vue',
    'pages/bulk-send.vue',
    'components/open/forms/components/FormSubmissions.vue',
  ])('%s places its offer beside the sidebar', (path) => {
    expect(source(path)).toMatch(/<TourOffer\s+beside-sidebar/)
  })
})

describe('mixed-direction titles and names', () => {
  // "Event RSVP!" inside the Hebrew crumb had its "!" pulled to the far end.
  it('isolates the form title inside the form crumb', () => {
    expect(source('composables/useBreadcrumbs.js')).toMatch(/title: isolate\(form\.title\)/)
    expect(isolate('Event RSVP!')).toBe('\u2068Event RSVP!\u2069')
  })

  it.each([
    ['pages/forms/[slug]/show.vue', '<bdi>{{ form.title }}</bdi>'],
    ['pages/contacts.vue', '<bdi>{{ contact.name || contact.email }}</bdi>'],
    ['pages/contacts.vue', '<bdi>{{ contact.company }}</bdi>'],
    ['components/contacts/ContactDetailSlideover.vue', '<bdi>{{ contact.company }}</bdi>'],
    ['components/pages/trash/TrashedFormCard.vue', '<bdi>{{ form.title }}</bdi>'],
    ['components/pages/home/FolderRail.vue', '<bdi>{{ folder.name }}</bdi>'],
  ])('%s isolates user text (%s)', (path, snippet) => {
    expect(source(path)).toContain(snippet)
  })
})

describe('form show header', () => {
  // Between sm and lg the content column beside the sidebar is phone-narrow;
  // sharing the row with the actions squeezed the title to a few letters.
  it('gives the title its own row until lg', () => {
    expect(source('pages/forms/[slug]/show.vue')).toContain('min-w-0 grow basis-full lg:basis-0')
  })
})

describe('revealInStrip', () => {
  const box = (left: number, right: number) => ({ left, right }) as DOMRect
  const strip = (left: number, right: number) => {
    const element = document.createElement('nav')
    element.style.paddingInlineStart = '16px'
    element.getBoundingClientRect = () => box(left, right)
    element.scrollBy = vi.fn() as unknown as typeof element.scrollBy
    return element
  }
  const item = (left: number, right: number) => {
    const element = document.createElement('a')
    element.getBoundingClientRect = () => box(left, right)
    return element
  }

  // At 390 px in RTL, Analytics sat at [-117, -21] in a strip spanning [9, 381].
  it('scrolls a tab past the left edge back into view', () => {
    const nav = strip(9, 381)
    revealInStrip(nav, item(-117, -21))
    expect(nav.scrollBy).toHaveBeenCalledWith({ left: -142 })
  })

  it('scrolls a tab past the right edge back into view', () => {
    const nav = strip(9, 381)
    revealInStrip(nav, item(380, 460))
    expect(nav.scrollBy).toHaveBeenCalledWith({ left: 95 })
  })

  it('leaves a visible tab alone', () => {
    const nav = strip(9, 381)
    revealInStrip(nav, item(100, 200))
    expect(nav.scrollBy).not.toHaveBeenCalled()
  })
})
