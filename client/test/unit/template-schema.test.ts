import { describe, expect, it } from 'vitest'
import { resolveTemplateSectionSchema } from '../../lib/seo/template-schema.js'

const canonical = 'https://formy.co.il/templates/form-101'

describe('template section structured data', () => {
  it('keeps only the section links whose anchor the description has, and renumbers the list', () => {
    const schema = {
      '@type': 'ItemList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Gone', url: `${canonical}#removed-answer` },
        { '@type': 'ListItem', position: 2, name: 'Answer', url: `${canonical}#answer` },
      ],
      numberOfItems: 2,
    }
    expect(resolveTemplateSectionSchema(schema, '<p id="answer">Answer</p>', canonical)).toEqual({
      ...schema,
      itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Answer', url: `${canonical}#answer` }],
      numberOfItems: 1,
    })
    expect(schema.itemListElement).toHaveLength(2)
  })

  it('omits a section list when none of its sections exist', () => {
    expect(resolveTemplateSectionSchema({
      '@type': 'ItemList',
      itemListElement: [{ '@type': 'ListItem', position: 1, url: `${canonical}#removed-answer` }],
    }, '<p>Template description</p>', canonical)).toBeNull()
  })

  it('keeps a WebPage whose sections are gone, without the dead links', () => {
    expect(resolveTemplateSectionSchema({
      '@type': 'WebPage',
      url: canonical,
      hasPart: [{ '@type': 'WebPageElement', url: `${canonical}#removed-answer` }],
    }, '<p>Template description</p>', canonical)).toEqual({ '@type': 'WebPage', url: canonical })
  })
})
