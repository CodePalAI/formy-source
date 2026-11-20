import { describe, expect, it } from 'vitest'
import { getEmailRecipientCounts, getEmailRecipientSummary, getSharedEmailRecipients } from '../../lib/integrations/email-recipients'
import { buildRecipientChipHtml } from '../../lib/forms/recipient-chips.js'

describe('email recipient counts', () => {
  it('counts fixed addresses and email fields separately', () => {
    const value = [
      '<span mention="true" mention-field-id="email" mention-field-name="Email">Email</span>',
      '<div>owner@example.com</div>',
    ].join('')

    expect(getEmailRecipientCounts(value)).toEqual({
      fixed: 1,
      fields: 1,
      total: 2,
    })
  })

  it('counts multiple recipients of each type', () => {
    const value = [
      'first@example.com<br>second@example.com',
      '<span mention="true" mention-field-id="customer" mention-field-name="Customer email">Customer email</span>',
      '<span mention="true" mention-field-id="manager" mention-field-name="Manager email">Manager email</span>',
    ].join('')

    expect(getEmailRecipientCounts(value)).toEqual({
      fixed: 2,
      fields: 2,
      total: 4,
    })
  })

  it('returns zero counts for an empty value', () => {
    expect(getEmailRecipientCounts(null)).toEqual({
      fixed: 0,
      fields: 0,
      total: 0,
    })
  })

  it('counts a chipped address once, not once per copy of it in the markup', () => {
    const value = [
      buildRecipientChipHtml('office@arbel.example'),
      '&nbsp;',
      buildRecipientChipHtml('ops@arbel.example'),
    ].join('')

    expect(getEmailRecipientCounts(value)).toEqual({
      fixed: 2,
      fields: 0,
      total: 2,
    })
  })

  it('counts chipped addresses alongside a linked field', () => {
    const value = [
      buildRecipientChipHtml('office@arbel.example'),
      '<br>',
      '<span mention="true" mention-field-id="customer" mention-field-name="Customer email">Customer email</span>',
    ].join('')

    expect(getEmailRecipientCounts(value)).toEqual({
      fixed: 1,
      fields: 1,
      total: 2,
    })
  })
})

describe('email recipient summary', () => {
  it('lists fixed addresses and linked field names so two notifications can be told apart', () => {
    const value = [
      '<div>office@arbel.example</div>',
      '<span mention="true" mention-field-id="customer" mention-field-name="Customer email">Customer email</span>',
    ].join('')

    expect(getEmailRecipientSummary(value)).toMatchObject({
      addresses: ['office@arbel.example'],
      fieldNames: ['Customer email'],
      fieldCount: 1,
    })
  })

  it('decodes escaped field names and drops duplicates', () => {
    const value = [
      'office@arbel.example, office@arbel.example',
      '<span mention="true" mention-field-id="a" mention-field-name="&quot;Manager&quot; &amp; owner">x</span>',
    ].join('')

    expect(getEmailRecipientSummary(value)).toMatchObject({
      addresses: ['office@arbel.example'],
      fieldNames: ['"Manager" & owner'],
      fieldCount: 1,
    })
  })

  it('still reports a field count when the mention carries no name', () => {
    const value = '<span mention="true" mention-field-id="a" mention-fallback=""></span>'

    expect(getEmailRecipientSummary(value)).toMatchObject({
      addresses: [],
      fieldNames: [],
      fieldCount: 1,
    })
  })

  it('returns empty lists for an empty value', () => {
    expect(getEmailRecipientSummary(undefined)).toMatchObject({
      addresses: [],
      fieldNames: [],
      fieldCount: 0,
    })
  })

  it('lists a chipped address once and without the chip\'s remove glyph', () => {
    const value = [
      buildRecipientChipHtml('office@arbel.example'),
      buildRecipientChipHtml('ops@arbel.example'),
    ].join('')

    expect(getEmailRecipientSummary(value)).toMatchObject({
      addresses: ['office@arbel.example', 'ops@arbel.example'],
      fieldNames: [],
      fieldCount: 0,
    })
  })
})

describe('getSharedEmailRecipients', () => {
  const mention = (id: string, name: string) =>
    `<span mention="true" mention-field-id="${id}" mention-field-name="${name}">${name}</span>`

  it('flags an address two running notifications both send to', () => {
    const shared = getSharedEmailRecipients([
      { id: 1, integration_id: 'email', status: 'active', data: { send_to: 'office@arbel.example' } },
      { id: 2, integration_id: 'email', status: 'active', data: { send_to: 'Office@Arbel.example<br>ops@arbel.example' } },
    ])

    expect(shared.get(1)).toEqual(['office@arbel.example'])
    expect(shared.get(2)).toEqual(['office@arbel.example'])
  })

  it('flags a form field two notifications both resolve', () => {
    const shared = getSharedEmailRecipients([
      { id: 1, integration_id: 'email', status: 'active', data: { send_to: mention('a', 'Customer email') } },
      { id: 2, integration_id: 'email', status: 'active', data: { send_to: mention('a', 'Customer email') } },
    ])

    expect(shared.get(1)).toEqual(['Customer email'])
  })

  it('ignores paused notifications and other integration types', () => {
    const shared = getSharedEmailRecipients([
      { id: 1, integration_id: 'email', status: 'active', data: { send_to: 'office@arbel.example' } },
      { id: 2, integration_id: 'email', status: 'inactive', data: { send_to: 'office@arbel.example' } },
      { id: 3, integration_id: 'webhook', status: 'active', data: { send_to: 'office@arbel.example' } },
    ])

    expect(shared.size).toBe(0)
  })

  it('does not flag distinct recipients', () => {
    const shared = getSharedEmailRecipients([
      { id: 1, integration_id: 'email', status: 'active', data: { send_to: 'office@arbel.example' } },
      { id: 2, integration_id: 'email', status: 'active', data: { send_to: 'ops@arbel.example' } },
    ])

    expect(shared.size).toBe(0)
  })
})
