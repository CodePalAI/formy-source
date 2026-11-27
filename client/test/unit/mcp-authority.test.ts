import { describe, expect, it } from 'vitest'
import { copyMcpAuthority, emptyMcpAuthority, equalMcpAuthority, isMcpAuthority, isMcpAuthorityReduction } from '~/lib/mcp/authority.js'
import { projectMcpFields, projectMcpForms, projectMcpWorkspaces } from '~/lib/mcp/selectors.js'
import { authorityFixture, formFixture } from '../utils/mcp-fixtures'

describe('MCP authority is exact and never implicit', () => {
  it('starts with no grants or workspaces and allocates independent drafts', () => {
    const first = emptyMcpAuthority()
    first.account_grants.push('account.read')
    expect(emptyMcpAuthority()).toEqual({ account_grants: [], workspaces: [] })
  })

  it.each([null, [], [{ form_id: 81, field_ids: null }], [{ form_id: 81, field_ids: [] }]])(
    'preserves explicit null and empty-list form/field bounds: %j', forms => {
      const authority = { account_grants: [], workspaces: [{ workspace_id: 42, grants: [], forms }] }
      const copy = copyMcpAuthority(authority)
      expect(copy).toEqual(authority)
      expect(copy.workspaces[0]).not.toBe(authority.workspaces[0])
    },
  )

  it.each([
    { account_grants: ['account.read', 'account.read'], workspaces: [] },
    { account_grants: [], workspaces: [{ workspace_id: '42', grants: [], forms: [] }] },
    { account_grants: [], workspaces: [{ workspace_id: 42, grants: [] }] },
    { account_grants: [], workspaces: [{ workspace_id: 42, grants: [], forms: [{ form_id: 81 }] }] },
    { account_grants: [], workspaces: [{ workspace_id: 42, grants: [], forms: [{ form_id: 81, field_ids: ['name', 'name'] }] }] },
  ])('rejects missing, duplicate or coerced authority %j', authority => {
    expect(isMcpAuthority(authority)).toBe(false)
    expect(() => copyMcpAuthority(authority)).toThrow('invalid_authority')
  })

  it('does not mistake an empty form list for workspace-wide permission', () => {
    const none = { account_grants: [], workspaces: [{ workspace_id: 42, grants: [], forms: [] }] }
    const all = { account_grants: [], workspaces: [{ workspace_id: 42, grants: [], forms: null }] }
    expect(isMcpAuthorityReduction(none, all)).toBe(true)
    expect(isMcpAuthorityReduction(all, none)).toBe(false)
    expect(equalMcpAuthority(all, none)).toBe(false)
  })

  it('allows removing all authority and narrowing an explicit wildcard', () => {
    const previous = { account_grants: ['account.read'], workspaces: [{ workspace_id: 42, grants: ['submissions.read'], forms: null }] }
    expect(isMcpAuthorityReduction(emptyMcpAuthority(), previous)).toBe(true)
    expect(isMcpAuthorityReduction({
      account_grants: [], workspaces: [{ workspace_id: 42, grants: ['submissions.read'], forms: [{ form_id: 81, field_ids: [] }] }],
    }, previous)).toBe(true)
  })

  it.each([
    authority => authority.account_grants.push('account.delete'),
    authority => authority.workspaces.push({ workspace_id: 99, grants: [], forms: [] }),
    authority => { authority.workspaces[0].forms = null },
    authority => { authority.workspaces[0].forms[0].field_ids = null },
    authority => authority.workspaces[0].forms[0].field_ids.push('other::amount'),
    authority => authority.workspaces[0].forms.push({ form_id: 82, field_ids: [] }),
    authority => authority.workspaces[0].grants.push('forms.publish'),
  ])('rejects every kind of expansion', expand => {
    const next = copyMcpAuthority(authorityFixture())
    expand(next)
    expect(isMcpAuthorityReduction(next, authorityFixture())).toBe(false)
  })
})

describe('MCP selector closed projections', () => {
  it('keeps only authorized workspace IDs and plain names', () => {
    expect(projectMcpWorkspaces([{ id: 42, name: 'Workspace', credentials: 'SENTINEL' }]))
      .toEqual([{ id: 42, name: 'Workspace' }])
    expect(() => projectMcpWorkspaces({ data: [] })).toThrow('invalid_response')
  })

  it('keeps only form identifiers and names from the requested workspace', () => {
    expect(projectMcpForms({
      data: [{ id: 81, title: 'Form', workspace_id: 42, password: 'SENTINEL' }],
      meta: { current_page: 1, last_page: 2 },
    }, 42)).toEqual({ forms: [{ id: 81, title: 'Form', workspace_id: 42 }], has_more: true })
    expect(() => projectMcpForms({ data: [{ id: 81, title: 'Form', workspace_id: 99 }], meta: { current_page: 1, last_page: 1 } }, 42))
      .toThrow('invalid_response')
  })

  it('discards owner passwords, provider secrets, answers, defaults and settings before caching', () => {
    const result = projectMcpFields(formFixture(), 42, 81)
    expect(JSON.stringify(result)).not.toContain('SENTINEL')
    expect(result.map(field => field.id)).toEqual(['name', 'items', 'items::amount', 'items::old', 'other', 'other::amount', 'previous'])
    expect(result.find(field => field.id === 'items::amount')).toEqual({
      id: 'items::amount', name: 'סכום', parent_id: 'items', group: 'פריטים', is_group: false, archived: false,
    })
    expect(result.find(field => field.id === 'items::old')?.archived).toBe(true)
    expect(() => projectMcpFields(formFixture(), 99, 81)).toThrow('invalid_response')
    expect(() => projectMcpFields(formFixture(), 42, 99)).toThrow('invalid_response')
  })
})
