import { describe, it, expect } from 'vitest'
import { fillLinkGreeting, fillLinkProblem, personalizeFillLinkForm } from '~/lib/forms/fill-link.js'
import { isFillLinkPage, isFireberryPage, isPartnerPrivatePage, FILL_LINK_ROUTE_RE, FIREBERRY_CONNECT_ROUTE_RE } from '~/lib/fireberry/routes.js'
import { isCredentialPath } from '~/lib/privacy/credential-routes.js'

const TOKEN = 'A'.repeat(32)

describe('personal fill link page', () => {
  it('shows the form only while the link is live', () => {
    expect(fillLinkProblem('opened')).toBeNull()
    expect(fillLinkProblem('sent')).toBeNull()
    expect(fillLinkProblem('completed')).toBe('completed')
    expect(fillLinkProblem('expired')).toBe('expired')
    expect(fillLinkProblem('cancelled')).toBe('cancelled')
    expect(fillLinkProblem('mystery')).toBe('not_found')
  })

  it('does not ask for what is known, and shows locked values read-only', () => {
    const form = {
      slug: 'f',
      properties: [
        { id: 'name', type: 'text' },
        { id: 'id_number', type: 'text', required: true },
        { id: 'amount', type: 'number' },
      ],
    }
    const personal = personalizeFillLinkForm(form, { id_number: 'hide', amount: 'lock', name: 'confirm' })

    expect(personal.properties[0]).toEqual({ id: 'name', type: 'text' })
    expect(personal.properties[1]).toMatchObject({ id: 'id_number', hidden: true, required: true })
    expect(personal.properties[2]).toMatchObject({ id: 'amount', disabled: true })
    // The original form is left untouched.
    expect(form.properties[1].hidden).toBeUndefined()
  })

  it('greets the person and says how much is already known, in plain Hebrew', () => {
    expect(fillLinkGreeting({ recipient_name: 'שמרית נרקיס', sender_name: 'תומר גל', known_count: 4 })).toEqual({
      title: 'שלום שמרית נרקיס',
      body: 'הבקשה נשלחה על ידי תומר גל. 4 פרטים כבר ידועים לנו, אז לא נשאל עליהם שוב.',
    })
    expect(fillLinkGreeting({ known_count: 1 }).body).toBe('פרט אחד כבר ידוע לנו, אז לא נשאל עליו שוב.')
    expect(fillLinkGreeting({ recipient_name: 'x'.repeat(41) }).title).toBe('שלום')
  })
})

describe('Formy for Fireberry pages', () => {
  it('keeps the approval popup and fill links out of every third-party document', () => {
    expect(FIREBERRY_CONNECT_ROUTE_RE.test('/fireberry/connect')).toBe(true)
    expect(FIREBERRY_CONNECT_ROUTE_RE.test('/fireberry/connect#state=abc')).toBe(true)
    expect(FILL_LINK_ROUTE_RE.test(`/r/${TOKEN}`)).toBe(true)
    expect(FILL_LINK_ROUTE_RE.test('/r/short')).toBe(false)
    expect(isFireberryPage('/fireberry/connect')).toBe(true)
    expect(isFillLinkPage(`/r/${TOKEN}`)).toBe(true)
    expect(isPartnerPrivatePage('/forms/abc')).toBe(false)
  })

  it('treats fill links and their API as credential paths', () => {
    expect(isCredentialPath(`/r/${TOKEN}`)).toBe(true)
    expect(isCredentialPath(`/api/fill/${TOKEN}/open`.replace('/api', ''))).toBe(true)
    expect(isCredentialPath('/fireberry/connect')).toBe(true)
  })
})
