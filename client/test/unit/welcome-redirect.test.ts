import { describe, expect, it, vi } from 'vitest'

/**
 * `/welcome` is a redirect now, and these tests exist to keep it one.
 *
 * The launchpad it used to render is gone: it asked for a form description,
 * then handed that description to a second page that asked for it again in a
 * better editor. What survives is the URL, because it was the post-signup
 * destination for long enough to be sitting in bookmarks, emails and open tabs.
 * The contract is narrow and worth pinning: land on creation, replace the entry
 * rather than stack one, and carry template intent across so a visitor who
 * picked a template before signing up does not arrive empty-handed.
 */
const navigateTo = vi.fn((destination, options) => ({ destination, options }))

vi.stubGlobal('defineNuxtRouteMiddleware', (handler: unknown) => handler)
vi.stubGlobal('navigateTo', navigateTo)

const { default: welcomeRedirect } = await import('../../middleware/welcome-redirect.js') as {
  default: (to: { query: Record<string, unknown> }) => { destination: unknown, options: unknown }
}

const visit = (query: Record<string, unknown> = {}) => welcomeRedirect({ query })

describe('retired welcome route', () => {
  it('sends a bare visit to form creation as a permanent replacement', () => {
    expect(visit()).toEqual({
      destination: { name: 'forms-create' },
      options: { replace: true, redirectCode: 301 },
    })
  })

  it('carries template intent through so a chosen template is not lost', () => {
    expect(visit({ template: 'contact-form-template', ref: 'compare_jotform' }).destination).toEqual({
      name: 'forms-create',
      query: { template: 'contact-form-template', ref: 'compare_jotform' },
    })
  })

  it('drops ref=welcome, which named a page that no longer exists', () => {
    expect(visit({ template: 'contact-form-template', ref: 'welcome' }).destination)
      .toEqual({ name: 'forms-create', query: { template: 'contact-form-template' } })
  })

  it.each([
    ['a ref with no template to attach it to', { ref: 'compare_jotform' }],
    ['a traversal attempt dressed as a template', { template: '../../admin' }],
    ['an absolute URL dressed as a template', { template: 'https://example.test/steal' }],
    ['repeated parameters arriving as arrays', { template: ['a', 'b'], ref: ['c', 'd'] }],
    ['leftovers from the retired composer', { base: 'ai', prompt: 'A workshop registration form' }],
  ])('forwards nothing for %s', (_case, query) => {
    expect(visit(query).destination).toEqual({ name: 'forms-create' })
  })

  it('always replaces, so the back button leaves rather than redirecting again', () => {
    for (const query of [{}, { template: 'contact-form-template' }, { ref: 'welcome' }]) {
      expect(visit(query).options).toEqual({ replace: true, redirectCode: 301 })
    }
  })
})
