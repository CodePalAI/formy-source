import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { viewerRequest, viewerRequestUri } from '../utils/cdn-asset-function'
import { hclBlocks, hclWithoutComments } from '../utils/hcl'
import { workflowJob, workflowStepCommand } from '../utils/workflow'

// With client_cdn_precompressed on, the client loads every asset from
// assets.<domain>/br, and a CloudFront Function turns /br/_nuxt/<chunk>.js
// into the quality-11 brotli Nitro wrote at build time. A mistake here does
// not fail a build: it serves brotli to a browser that cannot decode it, or a
// missing key to every visitor.
const repo = resolve(__dirname, '../../..')
const read = (path: string) => readFileSync(resolve(repo, path), 'utf8')

describe('asset CDN precompressed delivery', () => {
  it('serves the .br key only to viewers that accept brotli', () => {
    const cases: Array<[string, string | undefined, string]> = [
      ['/br/_nuxt/BHq-XaAW.js', 'gzip, deflate, br, zstd', '/_nuxt/BHq-XaAW.js.br'],
      ['/br/_nuxt/entry.B-EtwRuG.css', 'gzip, deflate, br', '/_nuxt/entry.B-EtwRuG.css.br'],
      ['/br/_nuxt/pdf.worker.BgryrOlp.mjs', 'br', '/_nuxt/pdf.worker.BgryrOlp.mjs.br'],
      ['/br/_nuxt/BHq-XaAW.js', 'BR;q=0.5, gzip', '/_nuxt/BHq-XaAW.js.br'],
      ['/br/_nuxt/BHq-XaAW.js', 'gzip, deflate', '/_nuxt/BHq-XaAW.js'],
      ['/br/_nuxt/BHq-XaAW.js', 'gzip, br;q=0', '/_nuxt/BHq-XaAW.js'],
      ['/br/_nuxt/BHq-XaAW.js', 'gzip, br ; q=0.0', '/_nuxt/BHq-XaAW.js'],
      ['/br/_nuxt/BHq-XaAW.js', 'brotli, gzip', '/_nuxt/BHq-XaAW.js'],
      ['/br/_nuxt/BHq-XaAW.js', '*', '/_nuxt/BHq-XaAW.js'],
      ['/br/_nuxt/BHq-XaAW.js', '', '/_nuxt/BHq-XaAW.js'],
      ['/br/_nuxt/BHq-XaAW.js', undefined, '/_nuxt/BHq-XaAW.js'],
    ]

    for (const [uri, acceptEncoding, expected] of cases) {
      expect(viewerRequestUri(uri, acceptEncoding), `${uri} with ${acceptEncoding}`).toBe(expected)
    }
  })

  it('only strips the prefix from everything that has no published .br key', () => {
    const cases: Array<[string, string]> = [
      ['/br/_nuxt/builds/latest.json', '/_nuxt/builds/latest.json'],
      ['/br/_nuxt/builds/meta/83d1186.json', '/_nuxt/builds/meta/83d1186.json'],
      ['/br/_nuxt/nested/chunk.js', '/_nuxt/nested/chunk.js'],
      ['/br/_nuxt/BHq-XaAW.js.map', '/_nuxt/BHq-XaAW.js.map'],
      ['/br/fonts/rubik/Rubik-Hebrew-Latin-subset.woff2', '/fonts/rubik/Rubik-Hebrew-Latin-subset.woff2'],
      ['/br/widgets/embed.mjs', '/widgets/embed.mjs'],
      // HTML rendered without the prefix belongs to the default behaviour.
      ['/_nuxt/BHq-XaAW.js', '/_nuxt/BHq-XaAW.js'],
      ['/brx/_nuxt/BHq-XaAW.js', '/brx/_nuxt/BHq-XaAW.js'],
    ]

    for (const [uri, expected] of cases) {
      expect(viewerRequestUri(uri, 'gzip, deflate, br, zstd'), uri).toBe(expected)
    }
  })

  // A crawler that lifts app.cdnURL (https://assets.<domain>/br) or a
  // directory out of a page must get a 404, not the 403 S3 gives a key it may
  // not list: Search Console reports a 403 as a blocked page.
  it('answers a directory URI 404 at the edge', () => {
    for (const uri of ['/', '/br', '/br/', '/br/_nuxt/', '/_nuxt/', '/_nuxt/builds/', '/fonts/rubik/']) {
      const result = viewerRequest(uri, 'gzip, deflate, br, zstd')
      expect(result, uri).toMatchObject({ statusCode: 404, statusDescription: 'Not Found' })
      expect(result, uri).not.toHaveProperty('uri')
    }
  })

  it('passes everything else through to the bucket', () => {
    const cases: Array<[string, string]> = [
      ['/robots.txt', '/robots.txt'],
      ['/brx', '/brx'],
      ['/br.txt', '/br.txt'],
      ['/_nuxt/builds/latest.json', '/_nuxt/builds/latest.json'],
      ['/media/templates', '/media/templates'],
    ]

    for (const [uri, expected] of cases) {
      expect(viewerRequestUri(uri, 'gzip, deflate, br, zstd'), uri).toBe(expected)
    }
  })

  describe('terraform', () => {
    const cdn = hclWithoutComments(read('infra/terraform/cdn_assets.tf'))

    it('publishes the function from its source file', () => {
      const [fn] = hclBlocks(cdn, /resource\s+"aws_cloudfront_function"\s+"assets_precompressed"\s*\{/g)

      expect(fn).toMatch(/runtime\s*=\s*"cloudfront-js-2\.0"/)
      expect(fn).toMatch(/publish\s*=\s*true/)
      expect(fn).toMatch(/code\s*=\s*file\("\$\{path\.module\}\/functions\/assets-precompressed\.js"\)/)
    })

    it('runs it on /br behaviours that mirror the unprefixed ones, manifest first', () => {
      const behaviours = hclBlocks(cdn, /\bordered_cache_behavior\s*\{/g)
      const pattern = (behaviour: string) => behaviour.match(/path_pattern\s*=\s*"([^"]+)"/)?.[1]
      const patterns = behaviours.map(pattern)

      // CloudFront takes the first matching behaviour, so /br/* listed first
      // would cache the build manifest for a year.
      expect(patterns.indexOf('/br/_nuxt/builds/latest.json')).toBeGreaterThanOrEqual(0)
      expect(patterns.indexOf('/br/_nuxt/builds/latest.json')).toBeLessThan(patterns.indexOf('/br/*'))

      const byPattern = Object.fromEntries(behaviours.map(behaviour => [pattern(behaviour), behaviour]))
      expect(byPattern['/br/_nuxt/builds/latest.json']).toMatch(/cache_policy_id\s*=\s*data\.aws_cloudfront_cache_policy\.disabled\[0\]\.id/)
      expect(byPattern['/br/*']).toMatch(/cache_policy_id\s*=\s*data\.aws_cloudfront_cache_policy\.optimized\[0\]\.id/)

      for (const behaviour of behaviours) {
        const [association] = hclBlocks(behaviour, /\bfunction_association\s*\{/g)
        if (!pattern(behaviour)!.startsWith('/br/')) {
          expect(association, pattern(behaviour)).toBeUndefined()
          continue
        }
        expect(association, pattern(behaviour)).toMatch(/event_type\s*=\s*"viewer-request"/)
        expect(association, pattern(behaviour)).toMatch(/function_arn\s*=\s*aws_cloudfront_function\.assets_precompressed\[0\]\.arn/)
        expect(behaviour, pattern(behaviour)).toMatch(/compress\s*=\s*true/)
      }
    })

    // Only the default behaviour sees /, /br and unprefixed directories; the
    // function passes its other requests through untouched.
    it('runs it on the default behaviour too', () => {
      const [distribution] = hclBlocks(cdn, /resource\s+"aws_cloudfront_distribution"\s+"assets"\s*\{/g)
      const [behaviour] = hclBlocks(distribution, /\bdefault_cache_behavior\s*\{/g)
      const [association] = hclBlocks(behaviour, /\bfunction_association\s*\{/g)

      expect(association).toMatch(/event_type\s*=\s*"viewer-request"/)
      expect(association).toMatch(/function_arn\s*=\s*aws_cloudfront_function\.assets_precompressed\[0\]\.arn/)
      expect(behaviour).toMatch(/target_origin_id\s*=\s*"s3-assets"/)
    })

    it('never lets the distribution list the asset bucket', () => {
      const [policy] = hclBlocks(cdn, /data\s+"aws_iam_policy_document"\s+"assets_bucket"\s*\{/g)

      expect(policy).toMatch(/actions\s*=\s*\["s3:GetObject"\]/)
      expect(policy).not.toMatch(/s3:List/)
    })

    it('marks every asset response as varying by Accept-Encoding without replacing a Vary of its own', () => {
      const [policy] = hclBlocks(cdn, /resource\s+"aws_cloudfront_response_headers_policy"\s+"assets"\s*\{/g)
      const headers = hclBlocks(policy, /\bitems\s*\{/g)
      const vary = headers.find(item => /header\s*=\s*"Vary"/.test(item))

      expect(vary).toMatch(/value\s*=\s*"Accept-Encoding"/)
      expect(vary).toMatch(/override\s*=\s*false/)
    })

    it('points the client at /br only when the flag is on, and only after CloudFront serves it', () => {
      const client = hclWithoutComments(read('infra/terraform/service_client.tf'))
      const [taskDefinition] = hclBlocks(client, /resource\s+"aws_ecs_task_definition"\s+"client"\s*\{/g)

      expect(client).toContain(
        '{ name = "NUXT_APP_CDN_URL", value = "https://assets.${var.domain_name}${var.client_cdn_precompressed ? "/br" : ""}" }',
      )
      expect(taskDefinition).toMatch(/depends_on\s*=\s*\[aws_cloudfront_distribution\.assets\]/)
    })

    it('defaults the flag off and refuses it without the client CDN', () => {
      const variables = hclWithoutComments(read('infra/terraform/variables.tf'))
      const [variable] = hclBlocks(variables, /variable\s+"client_cdn_precompressed"\s*\{/g)

      expect(variable).toMatch(/type\s*=\s*bool/)
      expect(variable).toMatch(/default\s*=\s*false/)
      expect(variable).toMatch(/condition\s*=\s*!var\.client_cdn_precompressed \|\| var\.client_cdn_enabled/)
    })
  })

  describe('deploy-prod', () => {
    const workflow = read('.github/workflows/deploy-prod.yml')

    it('reads the flag from a repository variable that defaults off', () => {
      expect(workflow).toContain("TF_VAR_client_cdn_precompressed: ${{ vars.CLIENT_CDN_PRECOMPRESSED || 'false' }}")
    })

    it('invalidates the prefixed copies of a changed non-hashed asset as well', () => {
      const invalidate = workflowStepCommand(
        workflowJob(workflow, 'publish-assets'),
        'Invalidate non-hashed assets at the edge when they change',
      )

      expect(invalidate).toMatch(/for path in "\$\{paths\[@\]\}"; do\s+paths\+=\("\/br\$\{path\}"\)\s+done/)
    })
  })
})
