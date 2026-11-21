import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { readTemplateContent, readTemplateCoverFiles } from '../../lib/templates/template-content-files.mjs'
import { localCatalogRows } from '../support/template-content.js'

// One local template and one owned template with a cover, read by the client's
// reader here and by the API's (TemplateContentFiles) in
// api/tests/Feature/Templates/TemplateCatalogGoldenTest.php. Both must turn
// them into the rows in rows.json, so the API serves what the client's tests
// assert about the repository's templates (localCatalogRecords()).
const golden = fileURLToPath(new URL('../fixtures/template-catalog-golden/', import.meta.url))

describe('the repository templates as API rows', () => {
  it('turns the golden content files into the golden rows', () => {
    const { localTemplates } = readTemplateContent({
      dir: join(golden, 'content/'),
      covers: readTemplateCoverFiles({ dir: join(golden, 'covers/') }),
    })

    expect(localCatalogRows(localTemplates)).toEqual(JSON.parse(readFileSync(join(golden, 'rows.json'), 'utf8')))
  })
})
