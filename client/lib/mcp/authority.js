import { mcpError } from './errors.js'

export function emptyMcpAuthority() {
  return { account_grants: [], workspaces: [] }
}

function exactStrings(value) {
  return Array.isArray(value) && value.every(item => typeof item === 'string' && item.length > 0)
    && new Set(value).size === value.length
}

export function isMcpAuthority(value) {
  return !!value && exactStrings(value.account_grants) && Array.isArray(value.workspaces)
    && new Set(value.workspaces.map(workspace => workspace?.workspace_id)).size === value.workspaces.length
    && value.workspaces.every(workspace => Number.isSafeInteger(workspace?.workspace_id) && workspace.workspace_id > 0
      && exactStrings(workspace.grants)
      && (workspace.forms === null || (Array.isArray(workspace.forms)
        && new Set(workspace.forms.map(form => form?.form_id)).size === workspace.forms.length
        && workspace.forms.every(form => Number.isSafeInteger(form?.form_id) && form.form_id > 0
          && (form.field_ids === null || exactStrings(form.field_ids))))))
}

export function copyMcpAuthority(value) {
  if (!isMcpAuthority(value)) throw mcpError('invalid_authority')
  return {
    account_grants: [...value.account_grants],
    workspaces: value.workspaces.map(workspace => ({
      workspace_id: workspace.workspace_id,
      grants: [...workspace.grants],
      forms: workspace.forms === null ? null : workspace.forms.map(form => ({
        form_id: form.form_id,
        field_ids: form.field_ids === null ? null : [...form.field_ids],
      })),
    })),
  }
}

function subset(next, previous) {
  return next.every(value => previous.includes(value))
}

export function isMcpAuthorityReduction(next, previous) {
  if (!isMcpAuthority(next) || !isMcpAuthority(previous)) return false
  if (!subset(next.account_grants, previous.account_grants)) return false
  return next.workspaces.every(workspace => {
    const prior = previous.workspaces.find(item => item.workspace_id === workspace.workspace_id)
    if (!prior || !subset(workspace.grants, prior.grants)) return false
    if (prior.forms === null) return true
    if (workspace.forms === null) return false
    return workspace.forms.every(form => {
      const oldForm = prior.forms.find(item => item.form_id === form.form_id)
      return !!oldForm && (oldForm.field_ids === null
        || (form.field_ids !== null && subset(form.field_ids, oldForm.field_ids)))
    })
  })
}

export function equalMcpAuthority(left, right) {
  return isMcpAuthorityReduction(left, right) && isMcpAuthorityReduction(right, left)
}

export function mcpGrantValues(authority) {
  if (!isMcpAuthority(authority)) throw mcpError('invalid_authority')
  return [...new Set([...authority.account_grants, ...authority.workspaces.flatMap(workspace => workspace.grants)])]
}

export function mcpGrantLabelKey(value) {
  return `mcp.grants.${value.replaceAll('.', '_').replaceAll('-', '_')}`
}

export function toggleMcpValue(values, value, selected) {
  return selected ? (values.includes(value) ? [...values] : [...values, value]) : values.filter(item => item !== value)
}
