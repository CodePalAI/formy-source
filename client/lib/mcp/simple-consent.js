// The one-screen consent: two read-only levels over the forms the owner picks.
// Everything it builds is shown before approval, and anything finer (more
// workspaces, write permissions, specific fields, replacing a connection)
// stays in the advanced editor. A level is offered only when the assistant
// requested every permission it needs, so approval never asks for more than
// the request did.

export const SIMPLE_MCP_ACCOUNT_GRANTS = Object.freeze(['context.read'])

export const SIMPLE_MCP_LEVELS = Object.freeze({
  structure: Object.freeze(['workspaces.read', 'forms.metadata.read']),
  responses: Object.freeze(['workspaces.read', 'forms.metadata.read', 'submissions.read', 'submissions.aggregate', 'data.sensitive.read']),
})

// Without these a level would be empty or misleading: the form structure needs
// forms.metadata.read, and reading answers needs both the response and the
// answer-value permissions.
const REQUIRED = Object.freeze({
  structure: Object.freeze(['forms.metadata.read']),
  responses: Object.freeze(['forms.metadata.read', 'submissions.read', 'data.sensitive.read']),
})

function requestedValues(requestedGrants) {
  return new Set((requestedGrants || []).map(grant => grant?.value).filter(value => typeof value === 'string'))
}

export function simpleMcpLevels(requestedGrants) {
  const requested = requestedValues(requestedGrants)
  return Object.keys(SIMPLE_MCP_LEVELS).filter(level => REQUIRED[level].every(grant => requested.has(grant)))
}

/**
 * The authority for a simple selection, or null while it is incomplete.
 * `forms` is null for every form in the workspace (including later ones), or
 * the ids the owner ticked; each chosen form gets all of its fields.
 */
export function simpleMcpAuthority({ level, workspaceId, forms, requestedGrants }) {
  if (!simpleMcpLevels(requestedGrants).includes(level) || !Number.isSafeInteger(workspaceId) || workspaceId < 1) return null
  if (forms !== null && (!Array.isArray(forms) || !forms.length
    || !forms.every(id => Number.isSafeInteger(id) && id > 0) || new Set(forms).size !== forms.length)) return null
  const requested = requestedValues(requestedGrants)
  return {
    account_grants: SIMPLE_MCP_ACCOUNT_GRANTS.filter(grant => requested.has(grant)),
    workspaces: [{
      workspace_id: workspaceId,
      grants: SIMPLE_MCP_LEVELS[level].filter(grant => requested.has(grant)),
      forms: forms === null ? null : forms.map(id => ({ form_id: id, field_ids: null })),
    }],
  }
}

/** Wraps untrusted text (an assistant's self-declared name) for safe bidirectional display inside a sentence. */
export function isolateMcpText(value) {
  return `\u2068${String(value ?? '')}\u2069`
}
