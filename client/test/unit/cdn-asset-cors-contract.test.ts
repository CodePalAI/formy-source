import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { hclBlocks as blocks, hclWithoutComments } from '../utils/hcl'

// Every /_nuxt stylesheet, module script and font is fetched in CORS mode from
// assets.<domain>, so a response without Access-Control-Allow-Origin leaves
// the page unstyled and dead. AWS's Managed-SimpleCORS omits that header
// whenever the request carries a header outside the CORS-safelisted few, and
// browsers add one themselves (`Priority` on HTTP/2 and HTTP/3, Cache-Control
// on a hard reload). It blocked every stylesheet and script in Chrome, Firefox
// and Safari while curl and Node's fetch saw `*`, so no check that runs
// outside a browser can catch a return to it.
describe('asset CDN CORS', () => {
  const terraform = hclWithoutComments(readFileSync(resolve(__dirname, '../../../infra/terraform/cdn_assets.tf'), 'utf8'))

  it('allows every request header rather than relying on a managed simple-CORS policy', () => {
    expect(terraform).not.toMatch(/data\s+"aws_cloudfront_response_headers_policy"|Managed-[\w-]*CORS/)

    const [policy] = blocks(terraform, /resource\s+"aws_cloudfront_response_headers_policy"\s+"assets"\s*\{/g)
    expect(policy).toBeDefined()
    const [cors] = blocks(policy, /\bcors_config\s*\{/g)
    expect(cors).toMatch(/access_control_allow_headers\s*\{\s*items\s*=\s*\["\*"\]\s*\}/)
    expect(cors).toMatch(/access_control_allow_origins\s*\{\s*items\s*=\s*\["\*"\]\s*\}/)
    expect(cors).toMatch(/access_control_allow_credentials\s*=\s*false/)
  })

  it('attaches that policy to every cache behaviour', () => {
    const behaviours = blocks(terraform, /\b(?:default|ordered)_cache_behavior\s*\{/g)

    expect(behaviours.length).toBeGreaterThanOrEqual(2)
    for (const behaviour of behaviours) {
      expect(behaviour).toMatch(/response_headers_policy_id\s*=\s*aws_cloudfront_response_headers_policy\.assets\[0\]\.id\s*$/m)
    }
  })
})
