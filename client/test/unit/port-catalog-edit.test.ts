import { describe, expect, it } from 'vitest'
import { portCatalogEdit } from '../../scripts/templates/port-catalog-edit.mjs'
import { splitLegacyTemplateCatalog } from '../../scripts/templates/split-template-catalog.mjs'

// A branch that forked before the split edits the retired catalog; the port
// carries its edits to the per-template files, which have moved on since.

type Catalog = {
  he: Record<string, any>
  pageFallbacks: Record<string, any>
  fieldFallbacks: Record<string, any>
}

const local = (slug: string, name: string) => ({ slug, name, structure: { properties: [] } })

const forkPoint: Catalog = {
  he: {
    'form-116': { name: 'טופס 116', short_description: 'תיאום מס' },
    'car-sale-agreement-form-template': { name: 'הסכם מכר רכב', description: '<p>גוף</p>' },
    'first-local': { name: 'ראשונה' },
    'second-local': { name: 'שנייה' },
  },
  pageFallbacks: {
    'first-local': local('first-local', 'First'),
    'second-local': local('second-local', 'Second'),
  },
  fieldFallbacks: { 'form-116': { image_url: '/a.png' } },
}

const edit = (change: (catalog: Catalog) => void) => {
  const catalog = structuredClone(forkPoint)
  change(catalog)
  return catalog
}

// `ours`: the per-template files in the checkout, split from `forkPoint`
// unless a case moves them on.
const port = (theirs: Catalog, ours = splitLegacyTemplateCatalog(forkPoint)) => portCatalogEdit({
  base: splitLegacyTemplateCatalog(forkPoint),
  theirs: splitLegacyTemplateCatalog(theirs),
  ours: ours.files,
  oursFieldFallbacks: ours.fieldFallbacks,
})

describe('portCatalogEdit', () => {
  it('ports nothing from a branch that left the catalog alone', () => {
    expect(port(forkPoint)).toEqual({ writes: new Map(), fieldFallbacks: null, conflicts: [], notes: [] })
  })

  // The retired catalog's shape cannot describe an owned template, so a
  // merged he/fallback file would silently replace its definition.
  it('leaves an edit to a template owned here for a person to carry over', () => {
    const ours = splitLegacyTemplateCatalog(forkPoint)
    const owned = { schema: 1, origin: 'formy', replaced: 'upstream_proxy', revamped_at: '2026-10-15', template: { slug: 'form-116' } }
    ours.files.set('form-116', owned)

    expect(port(forkPoint, ours).conflicts).toEqual([])
    const { writes, conflicts } = port(edit((catalog) => {
      catalog.he['form-116'].short_description = 'תיאום מס לעובד'
    }), ours)
    expect(writes).toEqual(new Map())
    expect(conflicts).toEqual(['form-116: owned here ("origin": "formy"), so the branch\'s edit to it must be carried into its "template" by hand'])
  })

  it('writes only the template the branch edited', () => {
    const { writes, conflicts } = port(edit((catalog) => {
      catalog.he['form-116'].short_description = 'תיאום מס לעובד'
    }))

    expect(conflicts).toEqual([])
    expect(writes).toEqual(new Map([
      ['form-116', { schema: 1, he: { name: 'טופס 116', short_description: 'תיאום מס לעובד' } }],
    ]))
  })

  it('merges edits both sides made to different keys of one template', () => {
    const ours = splitLegacyTemplateCatalog(edit((catalog) => {
      catalog.he['form-116'].name = 'טופס 116 לעובד'
    }))
    const { writes, conflicts } = port(edit((catalog) => {
      catalog.he['form-116'].short_description = 'תיאום מס לעובד'
    }), ours)

    expect(conflicts).toEqual([])
    expect(writes.get('form-116')).toEqual({ schema: 1, he: { name: 'טופס 116 לעובד', short_description: 'תיאום מס לעובד' } })
  })

  it('leaves a template alone when both sides changed the same key', () => {
    const ours = splitLegacyTemplateCatalog(edit((catalog) => {
      catalog.he['form-116'].short_description = 'מכאן'
    }))
    const { writes, conflicts } = port(edit((catalog) => {
      catalog.he['form-116'].short_description = 'מהענף'
    }), ours)

    expect(writes.size).toBe(0)
    expect(conflicts).toEqual(['form-116: he.short_description changed on both sides'])
  })

  it('places a new local template last, and says so', () => {
    const { writes, conflicts, notes } = port(edit((catalog) => {
      catalog.he['new-local'] = { name: 'חדשה' }
      catalog.pageFallbacks['new-local'] = local('new-local', 'New')
    }))

    expect(conflicts).toEqual([])
    expect(writes.get('new-local')).toEqual({ schema: 1, he: { name: 'חדשה' }, fallback: local('new-local', 'New'), local_order: 2 })
    expect(notes).toEqual([
      'new-local: new local template placed last among the local templates (local_order 2); move it if its position matters',
    ])
  })

  it('keeps the local order of the checkout when the branch edits a local template', () => {
    const ours = splitLegacyTemplateCatalog(forkPoint)
    ours.files.get('second-local').local_order = 9
    const { writes } = port(edit((catalog) => {
      catalog.pageFallbacks['second-local'].name = 'Second, renamed'
    }), ours)

    expect(writes.get('second-local')).toEqual({
      schema: 1,
      he: { name: 'שנייה' },
      fallback: local('second-local', 'Second, renamed'),
      local_order: 9,
    })
  })

  it('does not port a reordering of the local templates, and says so', () => {
    const { writes, conflicts, notes } = port(edit((catalog) => {
      catalog.pageFallbacks = {
        'second-local': catalog.pageFallbacks['second-local'],
        'first-local': catalog.pageFallbacks['first-local'],
      }
    }))

    expect(writes.size).toBe(0)
    expect(conflicts).toEqual([])
    expect(notes).toEqual(['the branch reordered local templates; local_order was not ported, so reorder by hand if that was intended'])
  })

  it('deletes a template the branch deleted, unless it changed here since', () => {
    const theirs = edit((catalog) => {
      delete catalog.he['car-sale-agreement-form-template']
    })
    expect(port(theirs).writes).toEqual(new Map([['car-sale-agreement-form-template', null]]))

    const ours = splitLegacyTemplateCatalog(edit((catalog) => {
      catalog.he['car-sale-agreement-form-template'].name = 'הסכם מכר רכב משומש'
    }))
    const kept = port(theirs, ours)
    expect(kept.writes.size).toBe(0)
    expect(kept.conflicts).toEqual(['car-sale-agreement-form-template: the branch deleted it, and it has changed here since'])
  })

  it('merges the field fallbacks one template at a time', () => {
    const theirs = edit((catalog) => {
      catalog.fieldFallbacks['form-116'] = { image_url: '/b.png' }
    })
    const ours = splitLegacyTemplateCatalog(edit((catalog) => {
      catalog.fieldFallbacks['car-sale-agreement-form-template'] = { image_url: '/car.png' }
    }))
    const merged = port(theirs, ours)
    expect(merged.conflicts).toEqual([])
    expect(merged.fieldFallbacks).toEqual({
      'form-116': { image_url: '/b.png' },
      'car-sale-agreement-form-template': { image_url: '/car.png' },
    })

    const clash = splitLegacyTemplateCatalog(edit((catalog) => {
      catalog.fieldFallbacks['form-116'] = { image_url: '/c.png' }
    }))
    expect(port(theirs, clash).conflicts).toEqual(['field-fallbacks.form-116 changed on both sides'])
  })
})
