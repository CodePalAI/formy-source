import { describe, it, expect } from 'vitest'
import {
  buildLinkedInShareUrl,
  buildMailtoShareUrl,
  buildTwitterShareUrl,
  buildWhatsAppShareUrl,
} from '../../lib/forms/share-links.js'

/**
 * Share-link builders (pure, no Nuxt runtime).
 *
 * The encoding is the whole point of these helpers: every target here is a
 * Hebrew string going into a query parameter, which is exactly where a naive
 * template literal silently truncates at the first `&` or mangles RTL text.
 */
describe('lib/forms/share-links', () => {
  const url = 'https://formy.co.il/forms/my-form'

  describe('buildWhatsAppShareUrl', () => {
    it('targets wa.me with no phone number so the sharer picks the recipient', () => {
      expect(buildWhatsAppShareUrl('hello')).toBe('https://wa.me/?text=hello')
    })

    it('percent-encodes Hebrew text without mangling it', () => {
      const built = buildWhatsAppShareUrl('שלום')

      expect(built).toBe(`https://wa.me/?text=${encodeURIComponent('שלום')}`)
      expect(decodeURIComponent(built.split('text=')[1])).toBe('שלום')
    })

    it('encodes newlines and the URL so the message survives intact', () => {
      const message = `הוזמנתם למלא את הטופס "סקר":\n${url}`
      const built = buildWhatsAppShareUrl(message)

      expect(decodeURIComponent(built.split('text=')[1])).toBe(message)
      // A raw newline or `?` in the query string would truncate the message.
      expect(built).not.toContain('\n')
      expect(built.indexOf('?')).toBe(built.lastIndexOf('?'))
    })

    it('treats null/undefined as an empty message rather than printing them', () => {
      expect(buildWhatsAppShareUrl(null)).toBe('https://wa.me/?text=')
      expect(buildWhatsAppShareUrl(undefined)).toBe('https://wa.me/?text=')
    })
  })

  describe('buildMailtoShareUrl', () => {
    it('encodes subject and body separately', () => {
      const built = buildMailtoShareUrl('נושא', 'גוף')

      expect(built).toBe(
        `mailto:?subject=${encodeURIComponent('נושא')}&body=${encodeURIComponent('גוף')}`,
      )
    })

    it('escapes an ampersand in the subject instead of splitting the params', () => {
      const built = buildMailtoShareUrl('A & B', 'body')

      expect(built).toContain('subject=A%20%26%20B')
      expect(built.split('&').length).toBe(2)
    })
  })

  describe('buildLinkedInShareUrl / buildTwitterShareUrl', () => {
    it('encodes the shared URL', () => {
      expect(buildLinkedInShareUrl(url)).toBe(
        `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`,
      )
    })

    it('encodes both text and url for Twitter', () => {
      const built = buildTwitterShareUrl('טקסט', url)

      expect(built).toBe(
        `https://twitter.com/intent/tweet?text=${encodeURIComponent('טקסט')}&url=${encodeURIComponent(url)}`,
      )
    })
  })
})
