import { describe, expect, it } from 'vitest'
import { buildPrefillUrl, formCollectsSignature, recipientOnlyKind } from '../../lib/forms/prefill-link.js'

/**
 * The share page's "send with details filled in" link. The owner fills what
 * they know; anything that belongs to the recipient alone (a signature, a
 * file, a payment) must never ride in the link, or the owner could sign on
 * the client's behalf.
 */
const form = {
  share_url: 'https://formy.test/forms/agreement',
  properties: [
    { id: 'name', name: 'שם', type: 'text' },
    { id: 'sig', name: 'חתימה', type: 'signature' },
    { id: 'docs', name: 'מסמכים', type: 'files' },
    { id: 'legacy_upload', name: 'קובץ', type: 'url', file_upload: true },
    { id: 'site', name: 'אתר', type: 'url' },
    { id: 'pay', name: 'תשלום', type: 'payment' },
    { id: 'tags', name: 'תגיות', type: 'multi_select' },
    { id: 'empty', name: 'ריק', type: 'text' },
  ],
}

describe('recipient-only fields', () => {
  it.each([
    [{ type: 'signature' }, 'signature'],
    [{ type: 'files' }, 'files'],
    [{ type: 'url', file_upload: true }, 'files'],
    [{ type: 'payment' }, 'payment'],
    [{ type: 'url' }, null],
    [{ type: 'text' }, null],
    [null, null],
  ])('%j is left for the recipient as %s', (field, kind) => {
    expect(recipientOnlyKind(field)).toBe(kind)
  })

  it('knows whether a form collects a signature', () => {
    expect(formCollectsSignature(form)).toBe(true)
    expect(formCollectsSignature({ properties: [{ type: 'text' }] })).toBe(false)
    expect(formCollectsSignature(null)).toBe(false)
  })
})

describe('buildPrefillUrl', () => {
  it('writes the filled answers in form order, and never a signature, file or payment', () => {
    const url = buildPrefillUrl(form, {
      sig: 'data:image/png;base64,AAAA',
      name: 'דנה כהן',
      docs: ['upload.pdf'],
      legacy_upload: 'https://files.test/a.pdf',
      site: 'https://example.test',
      pay: { paid: true },
      tags: ['א', 'ב'],
      empty: null,
    })
    const parsed = new URL(url)
    expect(parsed.origin + parsed.pathname).toBe(form.share_url)
    expect([...parsed.searchParams.entries()]).toEqual([
      ['name', 'דנה כהן'],
      ['site', 'https://example.test'],
      ['tags[]', 'א'],
      ['tags[]', 'ב'],
    ])
    expect(url).not.toContain('data%3Aimage')
  })

  it('keeps the share page options after the answers', () => {
    expect(buildPrefillUrl(form, { name: 'א' }, 'auto_submit=true'))
      .toBe('https://formy.test/forms/agreement?name=%D7%90&auto_submit=true')
    expect(buildPrefillUrl(form, {}, 'auto_submit=true'))
      .toBe('https://formy.test/forms/agreement?auto_submit=true')
    expect(buildPrefillUrl(form, {})).toBe(form.share_url)
  })

  it('writes an object answer as JSON, as the server does', () => {
    const withObject = { share_url: form.share_url, properties: [{ id: 'addr', type: 'address' }] }
    const url = new URL(buildPrefillUrl(withObject, { addr: { city: 'חיפה' } }))
    expect(url.searchParams.get('addr')).toBe('{"city":"חיפה"}')
  })
})
