export const REQUEST_ID = '01993000-0000-7000-8000-000000000001'
export const CLIENT_ID = '01993000-0000-7000-8000-000000000002'
export const CONNECTION_ID = '01993000-0000-7000-8000-000000000003'
export const HANDOFF = 'H'.repeat(64)
export const DECISION_TOKEN = 'D'.repeat(64)
export const RESOURCE = 'https://formy.example/mcp'
export const ISSUER = 'https://formy.example'

export function jwt(actorId = 7, nonce = 'session-one') {
  return `e30.${Buffer.from(JSON.stringify({ sub: String(actorId), exp: 4102444800, jti: nonce })).toString('base64url')}.signature`
}

export function consentFixture() {
  return {
    request_id: REQUEST_ID,
    decision_token: DECISION_TOKEN,
    expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
    actor: { id: 7, name: 'משתמש בדיקה' },
    client: {
      id: CLIENT_ID, name: 'Example assistant <img src=x onerror=alert(1)>',
      metadata_trusted: false, token_endpoint_auth_method: 'none', application_type: 'web',
    },
    resource: RESOURCE,
    issuer: ISSUER,
    redirect_uri: 'https://client.example/callback?registered=1',
    requested_scopes: ['mcp:use', 'account.read', 'forms.metadata.read', 'submissions.read'],
    requested_grants: [
      { value: 'account.read', category: 'domain', default_granted: false },
      { value: 'forms.metadata.read', category: 'domain', default_granted: false },
      { value: 'submissions.read', category: 'disclosure', default_granted: false },
    ],
    default_authority: { account_grants: [], workspaces: [] },
    consent_is_operation_approval: false,
  }
}

export function authorityFixture() {
  return {
    account_grants: ['account.read'],
    workspaces: [
      { workspace_id: 42, grants: ['forms.metadata.read', 'submissions.read'], forms: [
        { form_id: 81, field_ids: ['name', 'items', 'items::amount'] },
      ] },
    ],
  }
}

export function connectionFixture() {
  return {
    id: CONNECTION_ID,
    client: { id: CLIENT_ID, name: 'Example assistant', metadata_trusted: false, revoked: false },
    consent_version: 3,
    authority: authorityFixture(),
    consented_at: '2026-09-01T12:00:00Z',
    consent_expires_at: '2099-01-01T12:00:00Z',
    revoked_at: null,
    last_used_at: null,
    reauthorization_required: false,
  }
}

export function formFixture() {
  return {
    id: 81, workspace_id: 42, title: 'טופס בדיקה',
    password: 'SENTINEL_FORM_PASSWORD',
    settings: { provider_secret: 'SENTINEL_PROVIDER_SECRET' },
    integrations: [{ secret: 'SENTINEL_INTEGRATION_SECRET' }],
    submissions: [{ value: 'SENTINEL_RESPONDENT_VALUE' }],
    properties: [
      { id: 'name', name: 'שם', type: 'text', prefill: 'SENTINEL_PREFILL' },
      { id: 'items', name: 'פריטים', type: 'repeater', repeater: {
        fields: [{ id: 'amount', name: 'סכום', type: 'number', default: 'SENTINEL_DEFAULT' }],
        removed_fields: [{ id: 'old', name: 'שדה ישן', type: 'text' }],
      } },
      { id: 'other', name: 'קבוצה נוספת', type: 'repeater', repeater: {
        fields: [{ id: 'amount', name: 'כמות', type: 'number' }],
      } },
    ],
    removed_properties: [{ id: 'previous', name: 'שדה קודם', type: 'text' }],
  }
}
