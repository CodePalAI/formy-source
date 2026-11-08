import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'

type ViewerRequest = {
  uri: string
  headers: Record<string, { value: string }>
}

type ViewerResponse = {
  statusCode: number
  statusDescription?: string
  headers?: Record<string, { value: string }>
}

const source = readFileSync(
  resolve(__dirname, '../../../infra/terraform/functions/assets-precompressed.js'),
  'utf8',
)

// Runs the asset CDN's viewer-request function the way CloudFront calls it,
// and returns what it hands back: the request it forwards to the bucket, or a
// response CloudFront sends the viewer without asking the bucket at all.
export function viewerRequest(uri: string, acceptEncoding?: string) {
  const handler = runInNewContext(`${source}\nhandler`) as (event: unknown) => ViewerRequest | ViewerResponse
  const headers: ViewerRequest['headers'] = acceptEncoding === undefined
    ? {}
    : { 'accept-encoding': { value: acceptEncoding } }

  return handler({
    version: '1.0',
    context: { eventType: 'viewer-request' },
    viewer: { ip: '203.0.113.7' },
    request: { method: 'GET', uri, querystring: {}, headers, cookies: {} },
  })
}

// The URI the function forwards to the bucket.
export function viewerRequestUri(uri: string, acceptEncoding?: string) {
  const result = viewerRequest(uri, acceptEncoding)
  if (!('uri' in result)) throw new Error(`${uri} was answered ${result.statusCode} at the edge`)
  return result.uri
}
