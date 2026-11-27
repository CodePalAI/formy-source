import { describe, expect, it } from 'vitest'
import { reconcilePreviewSnapshot } from '../../lib/forms/editorPreviewSnapshot.js'

describe('editor preview snapshot reconciliation', () => {
  it('preserves unchanged field identities for unrelated form edits', () => {
    const option = { id: 'one', name: 'One' }
    const field = {
      id: 'field-a',
      name: 'Choice',
      type: 'select',
      shuffle_options: true,
      select_options: [option],
    }
    const properties = [field]
    const target = { title: 'Before', properties }

    reconcilePreviewSnapshot(target, {
      title: 'After',
      properties: [{
        id: 'field-a',
        name: 'Choice',
        type: 'select',
        shuffle_options: true,
        select_options: [{ id: 'one', name: 'One' }],
      }],
    })

    expect(target.title).toBe('After')
    expect(target.properties).toBe(properties)
    expect(target.properties[0]).toBe(field)
    expect(target.properties[0].select_options[0]).toBe(option)
  })

  it('updates changed nested values without replacing their field objects', () => {
    const field = {
      id: 'field-a',
      name: 'Before',
      type: 'text',
      validation: { required: false },
    }
    const target = { properties: [field] }

    reconcilePreviewSnapshot(target, {
      properties: [{
        id: 'field-a',
        name: 'After',
        type: 'text',
        validation: { required: true },
      }],
    })

    expect(target.properties[0]).toBe(field)
    expect(field.name).toBe('After')
    expect(field.validation.required).toBe(true)
  })

  it('reorders keyed fields while retaining the matching objects', () => {
    const first = { id: 'field-a', name: 'First' }
    const second = { id: 'field-b', name: 'Second' }
    const target = { properties: [first, second] }

    reconcilePreviewSnapshot(target, {
      properties: [
        { id: 'field-b', name: 'Second updated' },
        { id: 'field-a', name: 'First' },
        { id: 'field-c', name: 'Third' },
      ],
    })

    expect(target.properties).toHaveLength(3)
    expect(target.properties[0]).toBe(second)
    expect(target.properties[0].name).toBe('Second updated')
    expect(target.properties[1]).toBe(first)
    expect(target.properties[2]).toEqual({ id: 'field-c', name: 'Third' })
  })
})
