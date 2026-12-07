import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getOpnRequestsOptions } from '../../composables/useOpnApi.js'

vi.mock('~/lib/utils.js', () => ({
  customDomainUsed: () => false,
  getDomain: () => 'forms.example.test',
  getHost: () => 'forms.example.test',
}))

const token = { value: '' }

beforeEach(() => {
  token.value = ''
  vi.stubGlobal('useCurrentActor', () => ({ token }))
  // The fetch layer asks whether this tab refuses the session's token (composables/useRefusedToken.js): it does not here
  vi.stubGlobal('useRefusedToken', () => ({ isRefused: { value: false } }))
  vi.stubGlobal('useRuntimeConfig', () => ({
    public: { apiBase: 'https://api.example.test' },
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('multipart API requests', () => {
  it('lets the browser generate multipart headers without an unsupported charset header', async () => {
    const body = new FormData()
    body.append('file', new File(['upload fixture'], 'document.txt', { type: 'text/plain' }))

    const options = getOpnRequestsOptions('/upload-file', { method: 'POST', body })
    const headers = new Headers(options.headers)

    expect(options.body).toBe(body)
    expect(headers.get('accept')).toBe('application/json')
    expect(headers.has('charset')).toBe(false)
    expect(headers.has('content-type')).toBe(false)

    const request = new Request(`${options.baseURL}/upload-file`, options)
    expect(request.headers.get('content-type')).toMatch(/^multipart\/form-data; boundary=/)
    expect(await request.text()).toContain('upload fixture')
  })

  it('preserves caller headers and authentication for uploads', () => {
    token.value = 'upload-test-token'
    const body = new FormData()
    const options = getOpnRequestsOptions('/upload-file', {
      body,
      headers: { accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    })
    const headers = new Headers(options.headers)

    expect(headers.get('authorization')).toBe(`Bearer ${token.value}`)
    expect(headers.get('x-requested-with')).toBe('XMLHttpRequest')
    expect(headers.has('charset')).toBe(false)
    expect(options.body).toBe(body)
  })

  it('leaves JSON request bodies and caller content types unchanged', () => {
    const body = { title: 'Example form' }
    const options = getOpnRequestsOptions('/open/forms', {
      body,
      headers: { 'Content-Type': 'application/json' },
    })
    const headers = new Headers(options.headers)

    expect(options.body).toBe(body)
    expect(headers.get('content-type')).toBe('application/json')
    expect(headers.get('accept')).toBe('application/json')
    expect(headers.has('charset')).toBe(false)
  })
})
