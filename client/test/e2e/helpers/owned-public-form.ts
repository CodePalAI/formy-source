import { expect, type APIRequestContext } from '@playwright/test'
import { retryRateLimitedRequest } from './rate-limited-request'

export const API_BASE_URL = process.env.PLAYWRIGHT_API_BASE_URL || 'http://127.0.0.1:8089'

export type OwnedPublicForm = {
  id: number
  slug: string
  title: string
  workspace_id: number
  headers: Record<string, string>
}

type ControlFormDefinition = {
  title: string
  theme: string
  dark_mode: string
  properties: Record<string, unknown>[]
  [key: string]: unknown
}

export async function createPublicFormFixture(
  request: APIRequestContext,
  baseURL: string | undefined,
  definition: ControlFormDefinition,
  register: (form: OwnedPublicForm) => void,
): Promise<OwnedPublicForm> {
  expect(baseURL).toBeTruthy()
  expect(['127.0.0.1', 'localhost']).toContain(new URL(baseURL!).hostname)
  expect(['127.0.0.1', 'localhost']).toContain(new URL(API_BASE_URL).hostname)
  const login = await retryRateLimitedRequest(() => request.post(`${API_BASE_URL}/login`, {
    data: { email: 'e2e@example.test', password: 'Abcd@1234', remember: false },
    headers: { Accept: 'application/json' },
  }))
  expect(login.ok(), `Fixture login HTTP ${login.status()}`).toBe(true)
  const { token } = await login.json()
  const headers = { Accept: 'application/json', Authorization: `Bearer ${token}` }
  const sourceResponse = await retryRateLimitedRequest(() => request.get(`${API_BASE_URL}/open/forms/1`, { headers }))
  expect(sourceResponse.ok(), `Fixture source HTTP ${sourceResponse.status()}`).toBe(true)
  const source = await sourceResponse.json()
  expect(source.title).toBe('Product feedback')
  const response = await retryRateLimitedRequest(() => request.post(`${API_BASE_URL}/open/forms`, {
    headers,
    data: {
      visibility: 'public', language: 'he', presentation_style: 'classic', layout_rtl: false,
      width: 'centered', size: 'md', border_radius: 'small', color: '#2563eb',
      pdf_settings: { enabled: false }, uppercase_labels: false, no_branding: false,
      transparent_background: false, submitted_text: 'Done', submit_button_text: 'Submit',
      ...definition, workspace_id: source.workspace_id,
    },
  }))
  expect(response.ok(), await response.text()).toBe(true)
  const { form } = await response.json()
  expect(Number.isInteger(form.id) && form.id > 0).toBe(true)
  expect(typeof form.slug).toBe('string')
  const owned = {
    id: form.id, slug: form.slug, title: definition.title, workspace_id: source.workspace_id, headers,
  }
  // Keep cleanup identity even if a later response assertion fails.
  register(owned)
  expect(form).toMatchObject({
    title: definition.title, workspace_id: source.workspace_id,
    theme: definition.theme, dark_mode: definition.dark_mode,
  })
  return owned
}

export async function removePublicFormFixture(request: APIRequestContext, owned: OwnedPublicForm) {
  const { headers } = owned
  const lookup = await retryRateLimitedRequest(() => request.get(`${API_BASE_URL}/open/forms/${owned.slug}`, { headers }))
  expect(lookup.ok(), `Owned fixture lookup HTTP ${lookup.status()}`).toBe(true)
  const current = await lookup.json()
  expect(current).toMatchObject({
    id: owned.id, slug: owned.slug, title: owned.title, workspace_id: owned.workspace_id,
  })
  const submissions = await retryRateLimitedRequest(() => request.get(`${API_BASE_URL}/open/forms/${owned.id}/submissions`, { headers }))
  expect(submissions.ok(), `Owned fixture submissions HTTP ${submissions.status()}`).toBe(true)
  expect(await submissions.json()).toMatchObject({ data: [], meta: { total: 0 } })
  // Deleting is revision-guarded: each step names the revision it acts on,
  // and the soft deletion answers with the one the purge must name.
  const deleted = await retryRateLimitedRequest(() => request.delete(`${API_BASE_URL}/open/forms/${owned.id}`, {
    headers, data: { expected_revision: current.definition_revision },
  }))
  expect(deleted.ok(), `Owned fixture soft deletion HTTP ${deleted.status()}`).toBe(true)
  const { definition_revision: trashedRevision } = await deleted.json()
  const purged = await retryRateLimitedRequest(
    () => request.delete(`${API_BASE_URL}/open/forms/${owned.slug}/force`, {
      headers, data: { expected_revision: trashedRevision },
    }),
    async () => {
      // A slug may have been reused while waiting; revalidate before destructive retry.
      const trash = await retryRateLimitedRequest(() => request.get(`${API_BASE_URL}/open/workspaces/${owned.workspace_id}/forms/trashed`, {
        headers, params: { search: owned.title },
      }))
      expect(trash.ok(), `Owned fixture trash lookup HTTP ${trash.status()}`).toBe(true)
      const { data } = await trash.json()
      expect(data.filter((form: { id: number }) => form.id === owned.id)).toMatchObject([{
        id: owned.id, slug: owned.slug, title: owned.title, workspace_id: owned.workspace_id,
        submissions_count: 0, deleted_at: expect.any(String),
      }])
    },
  )
  expect(purged.ok(), `Owned fixture permanent deletion HTTP ${purged.status()}`).toBe(true)
  const absent = await retryRateLimitedRequest(() => request.get(`${API_BASE_URL}/open/forms/${owned.slug}`, { headers }))
  expect(absent.status()).toBe(404)
}
