import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_TEMPLATE_MEDIA_BASE_URL } from '~/lib/templates/template-media.js'
import { MEDIA_KEY_PREFIX } from '../../../scripts/template-videos/upload-media.mjs'
import { hclBlocks, hclWithoutComments } from '../utils/hcl'

// The template tutorials' media bucket (infra/terraform/cdn_media.tf) holds
// files nothing in the repository can rebuild, served by the asset
// distribution under /media/*. These are the properties that keep them there.

const repo = resolve(__dirname, '../../..')
const read = (path: string) => hclWithoutComments(readFileSync(resolve(repo, path), 'utf8'))
const media = read('infra/terraform/cdn_media.tf')
const assets = read('infra/terraform/cdn_assets.tf')
const resource = (source: string, type: string, name: string) => {
  const [block] = hclBlocks(source, new RegExp(`(?:resource|data)\\s+"${type}"\\s+"${name}"\\s*\\{`, 'g'))
  expect(block, `${type}.${name}`).toBeDefined()
  return block
}

describe('template media bucket', () => {
  it('exists whatever the CDN flags say, and cannot be destroyed by a plan', () => {
    const bucket = resource(media, 'aws_s3_bucket', 'media')
    expect(bucket).not.toMatch(/\bcount\s*=/)
    expect(bucket).not.toMatch(/force_destroy\s*=\s*true/)
    expect(bucket).toMatch(/lifecycle\s*\{\s*prevent_destroy\s*=\s*true\s*\}/)
  })

  it('is versioned, encrypted and private', () => {
    expect(resource(media, 'aws_s3_bucket_versioning', 'media')).toMatch(/status\s*=\s*"Enabled"/)
    expect(resource(media, 'aws_s3_bucket_server_side_encryption_configuration', 'media')).toMatch(/sse_algorithm\s*=\s*"AES256"/)
    const block = resource(media, 'aws_s3_bucket_public_access_block', 'media')
    for (const setting of ['block_public_acls', 'block_public_policy', 'ignore_public_acls', 'restrict_public_buckets']) {
      expect(block).toMatch(new RegExp(`${setting}\\s*=\\s*true`))
    }
  })

  it('expires nothing', () => {
    const lifecycle = resource(media, 'aws_s3_bucket_lifecycle_configuration', 'media')
    expect(lifecycle).not.toMatch(/\b(?:expiration|noncurrent_version_expiration|transition|noncurrent_version_transition)\s*\{/)
    expect(lifecycle).toMatch(/abort_incomplete_multipart_upload\s*\{/)
  })

  it('lets only the asset distribution read, and only under /media', () => {
    const policy = resource(media, 'aws_iam_policy_document', 'media_bucket')
    const statements = hclBlocks(policy, /\bstatement\s*\{/g)
    expect(statements).toHaveLength(2)
    for (const statement of statements) {
      expect(statement).toMatch(/effect\s*=\s*"Allow"/)
      expect(statement).toMatch(/identifiers\s*=\s*\["cloudfront\.amazonaws\.com"\]/)
      expect(statement).toMatch(/variable\s*=\s*"AWS:SourceArn"/)
      expect(statement).toMatch(/values\s*=\s*\[aws_cloudfront_distribution\.assets\[0\]\.arn\]/)
    }
    expect(statements[0]).toMatch(/actions\s*=\s*\["s3:GetObject"\]/)
    expect(statements[0]).toContain('resources = ["${aws_s3_bucket.media.arn}/media/*"]')
  })

  // S3 answers a missing key 404 only to a reader that may list the bucket,
  // and 403 to anyone else; Search Console reported
  // https://assets.formy.co.il/media/templates/ as blocked by that 403. The
  // grant is on the media bucket alone: CloudFront sends it nothing but
  // /media/ paths, each read as one key, while the asset bucket's default
  // behaviour would answer "/" with a listing.
  it('lets the asset distribution tell a missing media key apart, and nothing more', () => {
    const policy = resource(media, 'aws_iam_policy_document', 'media_bucket')
    const [, list] = hclBlocks(policy, /\bstatement\s*\{/g)
    expect(list).toMatch(/actions\s*=\s*\["s3:ListBucket"\]/)
    expect(list).toMatch(/resources\s*=\s*\[aws_s3_bucket\.media\.arn\]/)

    expect(resource(assets, 'aws_iam_policy_document', 'assets_bucket')).not.toMatch(/s3:List/)
  })
})

describe('template media on the asset distribution', () => {
  const [distribution] = hclBlocks(assets, /resource\s+"aws_cloudfront_distribution"\s+"assets"\s*\{/g)
  const behaviours = hclBlocks(distribution, /\bordered_cache_behavior\s*\{/g)
  const behaviour = behaviours.find(block => /path_pattern\s*=\s*"\/media\/\*"/.test(block))

  it('serves /media/* from the media bucket through the shared origin access control', () => {
    const origin = hclBlocks(distribution, /\borigin\s*\{/g).find(block => /origin_id\s*=\s*"s3-media"/.test(block))
    expect(origin).toMatch(/domain_name\s*=\s*aws_s3_bucket\.media\.bucket_regional_domain_name/)
    expect(origin).toMatch(/origin_access_control_id\s*=\s*aws_cloudfront_origin_access_control\.assets\[0\]\.id/)
    expect(behaviour).toMatch(/target_origin_id\s*=\s*"s3-media"/)
  })

  it('caches the immutable files without re-encoding them', () => {
    expect(behaviour).toMatch(/compress\s*=\s*false/)
    expect(behaviour).toMatch(/cache_policy_id\s*=\s*data\.aws_cloudfront_cache_policy\.optimized_uncompressed\[0\]\.id/)
    expect(resource(media, 'aws_cloudfront_cache_policy', 'optimized_uncompressed')).toMatch(/name\s*=\s*"Managed-CachingOptimizedForUncompressedObjects"/)
    expect(behaviour).toMatch(/viewer_protocol_policy\s*=\s*"redirect-to-https"/)
    expect(behaviour).toMatch(/cached_methods\s*=\s*\["GET", "HEAD"\]/)
    expect(behaviour).not.toMatch(/function_association/)
    expect(behaviour).not.toMatch(/origin_request_policy_id/)
  })

  it('is the path the site and the upload script use', () => {
    const url = new URL(DEFAULT_TEMPLATE_MEDIA_BASE_URL)
    expect(url.host).toBe('assets.formy.co.il')
    expect(url.pathname).toBe(`/${MEDIA_KEY_PREFIX}`)
    expect(url.pathname.startsWith('/media/')).toBe(true)
  })

  it('shadows nothing deploy-prod.yml publishes from client/public', () => {
    expect(existsSync(resolve(repo, 'client/public/media'))).toBe(false)
  })
})
