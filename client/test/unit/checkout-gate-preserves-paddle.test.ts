import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const clientRoot = resolve(__dirname, '../..')
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')

describe('subscription checkout provider', () => {
  it('keeps the redirect checkout on the Paddle-only route', () => {
    const redirect = read('pages/redirect/checkout.vue')
    const runtimeConfig = read('runtimeConfig.js')

    expect(redirect).toContain("middleware: ['auth']")
    expect(redirect).not.toContain("middleware: ['checkout-provider'")
    expect(runtimeConfig).not.toContain('checkoutProvider')
    expect(runtimeConfig).not.toContain('checkoutAllowlist')
  })
})
