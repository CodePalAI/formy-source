import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseEmailTemplateJson } from '~/lib/backoffice/email-template-import.js'

const shippedPath = resolve(__dirname, '../../../api/database/email-templates/transactional.legal-update-2026-10.json')
const shippedText = readFileSync(shippedPath, 'utf8')
const shipped = JSON.parse(shippedText)

const code = (text: string) => {
  try {
    parseEmailTemplateJson(text)
  }
  catch (error) {
    return (error as { code?: string }).code
  }
  return null
}

describe('parseEmailTemplateJson', () => {
  it('reads a shipped template file as it is', () => {
    const template = parseEmailTemplateJson(shippedText)

    expect(template.key).toBe('transactional.legal-update-2026-10')
    expect(template.category).toBe('transactional')
    expect(template.trigger_key).toBeNull()
    expect(template.content).toEqual(shipped.content)
    expect(template.content.he.blocks).toHaveLength(11)
  })

  it('reads the one-item list that email:templates:export --stdout prints', () => {
    const exported = JSON.stringify([{ ...shipped, validation_errors: null }])

    expect(parseEmailTemplateJson(exported).content).toEqual(shipped.content)
  })

  it('keeps only the fields the editor has in each locale', () => {
    const template = parseEmailTemplateJson(JSON.stringify({
      key: 'x.y',
      content: { he: { subject: 'נושא', blocks: [], tracking: 'no', html: '<p></p>' } },
    }))

    expect(template.content).toEqual({ he: { subject: 'נושא', blocks: [], html: '<p></p>' } })
  })

  it('names what is wrong with anything that is not one template', () => {
    expect(code('{"key": "x.y", "content": ')).toBe('invalid_json')
    expect(code('')).toBe('invalid_json')
    expect(code(JSON.stringify([shipped, shipped]))).toBe('several_templates')
    expect(code('[]')).toBe('not_template')
    expect(code('"text"')).toBe('not_template')
    expect(code(JSON.stringify({ content: shipped.content }))).toBe('not_template')
    expect(code(JSON.stringify({ key: 'x.y' }))).toBe('not_template')
    expect(code(JSON.stringify({ key: 'x.y', content: {} }))).toBe('not_template')
    expect(code(JSON.stringify({ key: 'x.y', content: { he: { blocks: 'text' } } }))).toBe('not_template')
  })
})
