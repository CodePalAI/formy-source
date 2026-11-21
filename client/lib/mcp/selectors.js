import { mcpError } from './errors.js'

function assert(condition) {
  if (!condition) throw mcpError('invalid_response')
}

export function projectMcpWorkspaces(response) {
  assert(Array.isArray(response))
  return response.map(workspace => {
    assert(Number.isSafeInteger(workspace?.id) && workspace.id > 0 && typeof workspace.name === 'string')
    return { id: workspace.id, name: workspace.name }
  })
}

export function projectMcpForms(response, workspaceId) {
  assert(Array.isArray(response?.data) && Number.isSafeInteger(response.meta?.current_page)
    && Number.isSafeInteger(response.meta?.last_page))
  return {
    forms: response.data.map(form => {
      assert(Number.isSafeInteger(form?.id) && form.id > 0 && form.workspace_id === workspaceId && typeof form.title === 'string')
      return { id: form.id, title: form.title, workspace_id: workspaceId }
    }),
    has_more: response.meta.current_page < response.meta.last_page,
  }
}

export function projectMcpFields(response, workspaceId, formId) {
  assert(response?.id === formId && response.workspace_id === workspaceId && Array.isArray(response.properties))
  const fields = []
  const seen = new Set()
  function add(field, group, archived) {
    assert(typeof field?.id === 'string' && field.id.length > 0 && typeof field.name === 'string')
    const id = group ? `${group.id}::${field.id}` : field.id
    if (seen.has(id)) return
    seen.add(id)
    fields.push({
      id, name: field.name, group: group?.name ?? null, parent_id: group?.id ?? null,
      is_group: field.type === 'repeater', archived,
    })
    if (field.type === 'repeater') {
      assert(Array.isArray(field.repeater?.fields))
      field.repeater.fields.forEach(child => add(child, field, archived))
      if (Array.isArray(field.repeater.removed_fields)) field.repeater.removed_fields.forEach(child => add(child, field, true))
    }
  }
  response.properties.forEach(field => add(field, null, false))
  if (Array.isArray(response.removed_properties)) response.removed_properties.forEach(field => add(field, null, true))
  return fields
}
