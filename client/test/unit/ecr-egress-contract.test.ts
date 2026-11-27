import { spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { workflowJob, workflowStep, workflowStepCommand } from '../utils/workflow'

// No deploy job pulls an image from ECR. A GitHub-hosted runner is outside
// AWS, so ECR bills every layer it downloads as internet egress, and each
// deploy used to download about 0.9 GB that way. See "ECR downloads from CI"
// in infra/README.md.

const repoRoot = resolve(__dirname, '../../..')
const workflow = readFileSync(join(repoRoot, '.github/workflows/deploy-prod.yml'), 'utf8')
const buildClient = workflowJob(workflow, 'build-client')
const buildApi = workflowJob(workflow, 'build-api')
const publishAssets = workflowJob(workflow, 'publish-assets')
const publishManifest = workflowJob(workflow, 'publish-build-manifest')
const extractCommand = workflowStepCommand(buildClient, 'Extract the public asset tree')
const verifyCommand = workflowStepCommand(publishAssets, 'Verify the public asset tree')
const manifestCommand = workflowStepCommand(publishManifest, 'Upload builds/latest.json')
const digest = 'find . \\( -type f -o -type l \\) -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum | cut -d\' \' -f1'
const sha = 'a'.repeat(64)
const fixtures: string[] = []

afterEach(() => {
  for (const fixture of fixtures.splice(0)) rmSync(fixture, { recursive: true, force: true })
})

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'formy-ecr-egress-'))
  fixtures.push(root)
  mkdirSync(join(root, 'runner-temp'))
  writeFileSync(join(root, 'github-output'), '')
  return root
}

function write(root: string, files: Record<string, string>) {
  for (const [file, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), body)
  }
}

function listFiles(root: string, prefix = ''): string[] {
  return readdirSync(join(root, prefix), { withFileTypes: true }).flatMap(entry => entry.isDirectory()
    ? listFiles(root, join(prefix, entry.name))
    : [join(prefix, entry.name)]).sort()
}

// BuildKit's tar exporter writes member names without a leading "./": the
// image's filesystem at the root for one platform, a directory per platform
// (linux_arm64/...) for several.
function rootfsTarball(root: string, tops: Record<string, Record<string, string>>) {
  const staging = join(root, 'staging')
  for (const [top, files] of Object.entries(tops)) {
    write(staging, Object.fromEntries(Object.entries(files).map(([file, body]) => [join(top, file), body])))
  }
  const members = readdirSync(staging)
  const result = spawnSync('tar', ['-cf', join(root, 'runner-temp/formy-client-rootfs.tar'), '-C', staging, ...members], {
    // macOS tar would otherwise add AppleDouble ._ members for extended attributes.
    env: { ...process.env, COPYFILE_DISABLE: '1' },
    encoding: 'utf8',
  })
  expect(result.status, result.stderr).toBe(0)
  rmSync(staging, { recursive: true })
}

function run(command: string, root: string, env: Record<string, string> = {}) {
  const inherited = { ...process.env }
  delete inherited.NODE_OPTIONS
  return spawnSync('bash', ['-c', command], {
    cwd: root,
    env: {
      ...inherited,
      PATH: `${join(root, 'bin')}:${process.env.PATH}`,
      RUNNER_TEMP: join(root, 'runner-temp'),
      GITHUB_OUTPUT: join(root, 'github-output'),
      IMAGE_PLATFORMS: 'linux/arm64',
      ...env,
    },
    encoding: 'utf8',
    timeout: 20_000,
  })
}

function outputs(root: string) {
  return Object.fromEntries(readFileSync(join(root, 'github-output'), 'utf8').trim().split('\n').filter(Boolean)
    .map(line => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]))
}

const publicTree = {
  '_nuxt/entry.Bx1.js': 'export {}',
  '_nuxt/entry.Bx1.js.br': 'brotli',
  '_nuxt/builds/latest.json': '{"id":"build-1"}',
  '.well-known/security.txt': 'Contact: mailto:security@formy.co.il',
  'fonts/rubik/Rubik.woff2': 'font',
  'robots.txt': 'User-agent: *',
}
const imageRoot = {
  'etc/os-release': 'ID=alpine',
  'app/server/index.mjs': 'server',
  ...Object.fromEntries(Object.entries(publicTree).map(([file, body]) => [join('app/public', file), body])),
}

describe('the client image\'s public tree reaches the publishing jobs without a pull', () => {
  it('is exported by the very build that pushes the image, in both attempts', () => {
    for (const name of ['Build & push formy-client', 'Build & push formy-client (retry)']) {
      const attempt = workflowStep(buildClient, name)
      expect(attempt).toContain('push: true')
      expect(attempt).toContain('outputs: type=tar,dest=${{ runner.temp }}/formy-client-rootfs.tar')
    }
    const steps = ['Build & push formy-client (retry)', 'Extract the public asset tree', 'Preserve the public asset tree']
      .map(name => buildClient.indexOf(`      - name: ${name}\n`))
    expect(steps.every(index => index > 0)).toBe(true)
    expect([...steps].sort((a, b) => a - b)).toEqual(steps)
    expect(extractCommand).toContain(digest)
    expect(verifyCommand).toContain(digest)
  })

  it('takes /app/public out of a one-platform export and records its digest', () => {
    const root = fixture()
    rootfsTarball(root, { '.': imageRoot })
    const result = run(extractCommand, root)
    expect(result.status, result.stderr).toBe(0)
    const tree = join(root, 'runner-temp/formy-client-public')
    expect(listFiles(tree)).toEqual(Object.keys(publicTree).sort())
    expect(readFileSync(join(tree, '.well-known/security.txt'), 'utf8')).toBe(publicTree['.well-known/security.txt'])
    // Nothing else of the image is left on the runner.
    expect(readdirSync(join(root, 'runner-temp'))).toEqual(['formy-client-public'])
    expect(outputs(root).sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(result.stdout).toMatch(/extracted +6 files/)
  })

  it('takes the first listed platform\'s tree from a multi-platform export', () => {
    const root = fixture()
    const arm64Root = { ...imageRoot, 'app/public/_nuxt/builds/latest.json': '{"id":"arm64"}' }
    rootfsTarball(root, { linux_amd64: imageRoot, linux_arm64: arm64Root })
    const result = run(extractCommand, root, { IMAGE_PLATFORMS: 'linux/amd64, linux/arm64' })
    expect(result.status, result.stderr).toBe(0)
    const tree = join(root, 'runner-temp/formy-client-public')
    expect(listFiles(tree)).toEqual(Object.keys(publicTree).sort())
    expect(readFileSync(join(tree, '_nuxt/builds/latest.json'), 'utf8')).toBe('{"id":"build-1"}')
  })

  it('fails when the export has no public tree where the platform list says', () => {
    const root = fixture()
    rootfsTarball(root, { '.': imageRoot })
    const result = run(extractCommand, root, { IMAGE_PLATFORMS: 'linux/amd64,linux/arm64' })
    expect(result.status).not.toBe(0)
    expect(outputs(root).sha256).toBeUndefined()
  })

  it('keeps the tree as a short-lived artifact, hidden files included, and hands on its ID and digest', () => {
    const upload = workflowStep(buildClient, 'Preserve the public asset tree')
    expect(upload).toContain('id: public-assets-artifact')
    expect(upload).toMatch(/uses: actions\/upload-artifact@[0-9a-f]{40} # v7\./)
    expect(upload).toContain('name: client-public-${{ github.sha }}-${{ github.run_id }}-${{ github.run_attempt }}')
    expect(upload).toContain('path: ${{ runner.temp }}/formy-client-public/')
    expect(upload).toContain('if-no-files-found: error')
    expect(upload).toContain('include-hidden-files: true')
    expect(upload).toContain('retention-days: 1')
    expect(workflowStep(buildClient, 'Extract the public asset tree')).toContain('id: public-assets\n')
    expect(buildClient).toContain('    outputs:\n      public-assets-artifact-id: ${{ steps.public-assets-artifact.outputs.artifact-id }}\n      public-assets-sha256: ${{ steps.public-assets.outputs.sha256 }}\n')
  })

  it.each([
    ['publish-assets', publishAssets],
    ['publish-build-manifest', publishManifest],
  ])('%s downloads that artifact by its ID and pulls no image', (name, body) => {
    expect(body).toMatch(/^ {4}needs: \[[^\]]*\bbuild-client\b[^\]]*\]$/m)
    expect(body).toContain('PUBLIC_ASSETS_ARTIFACT_ID: ${{ needs.build-client.outputs.public-assets-artifact-id }}')
    const download = workflowStep(body, 'Download the public asset tree')
    expect(download).toMatch(/uses: actions\/download-artifact@[0-9a-f]{40} # v8\./)
    expect(download).toContain('artifact-ids: ${{ needs.build-client.outputs.public-assets-artifact-id }}')
    expect(download).toContain('path: public-assets')
    expect(download).toContain('merge-multiple: true')
    // An empty ID would make download-artifact fetch every artifact of the run.
    expect(body.indexOf('      - name: Require the public asset artifact\n')).toBeGreaterThan(0)
    expect(body.indexOf('      - name: Require the public asset artifact\n')).toBeLessThan(body.indexOf('      - name: Download the public asset tree\n'))
    expect(body).not.toContain('amazon-ecr-login')
    expect(body).not.toMatch(/\bdocker /)
  })

  it.each([
    ['123', sha, 0],
    ['', sha, 1],
    ['0', sha, 1],
    ['12a', sha, 1],
    ['123', '', 1],
    ['123', 'A'.repeat(64), 1],
  ])('publish-assets requires an artifact ID and digest (%j, %j)', (id, digestValue, status) => {
    const result = run(workflowStepCommand(publishAssets, 'Require the public asset artifact'), fixture(), {
      PUBLIC_ASSETS_ARTIFACT_ID: id,
      PUBLIC_ASSETS_SHA256: digestValue,
    })
    expect(result.status).toBe(status)
  })

  it.each([['123', 0], ['', 1], ['none', 1]])('publish-build-manifest requires an artifact ID (%j)', (id, status) => {
    const result = run(workflowStepCommand(publishManifest, 'Require the public asset artifact'), fixture(), {
      PUBLIC_ASSETS_ARTIFACT_ID: id,
    })
    expect(result.status).toBe(status)
  })

  it('publish-assets accepts exactly the tree build-client exported', () => {
    const root = fixture()
    rootfsTarball(root, { '.': imageRoot })
    expect(run(extractCommand, root).status).toBe(0)
    const exported = outputs(root).sha256
    const downloaded = join(root, 'public-assets')
    const verify = () => run(verifyCommand, root, { PUBLIC_ASSETS_SHA256: exported })
    const reset = () => {
      rmSync(downloaded, { recursive: true, force: true })
      cpSync(join(root, 'runner-temp/formy-client-public'), downloaded, { recursive: true })
    }

    reset()
    const accepted = verify()
    expect(accepted.status, accepted.stderr).toBe(0)
    expect(accepted.stdout).toMatch(/verified +6 files/)

    const tampering: Array<() => void> = [
      () => appendFileSync(join(downloaded, '_nuxt/entry.Bx1.js'), ';'),
      () => rmSync(join(downloaded, '.well-known'), { recursive: true }),
      () => write(downloaded, { '_nuxt/extra.js': '' }),
      () => cpSync(join(downloaded, 'robots.txt'), join(downloaded, 'robots.txt.bak')),
    ]
    for (const tamper of tampering) {
      reset()
      tamper()
      const rejected = verify()
      expect(rejected.status).toBe(1)
      expect(rejected.stdout).toContain('::error::The downloaded public asset tree')
    }
  })
})

describe('publish-build-manifest', () => {
  function bucket(root: string) {
    mkdirSync(join(root, 'bin'))
    writeFileSync(join(root, 'bin/aws'), `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$FIXTURE_TRACE"
[ "$2" = head-bucket ] && [ -n "$FIXTURE_NO_BUCKET" ] && exit 254
exit 0
`, { mode: 0o755 })
    return (env: Record<string, string> = {}) => {
      const trace = join(root, 'trace')
      writeFileSync(trace, '')
      const result = run(manifestCommand, root, { ASSETS_BUCKET: 'formy-assets-test', FIXTURE_TRACE: trace, ...env })
      return { ...result, calls: readFileSync(trace, 'utf8').trim().split('\n').filter(Boolean) }
    }
  }

  it('publishes latest.json from the downloaded tree, revalidated every minute', () => {
    const root = fixture()
    write(join(root, 'public-assets'), publicTree)
    const result = bucket(root)()
    expect(result.status, result.stderr).toBe(0)
    expect(result.calls).toEqual([
      's3api head-bucket --bucket formy-assets-test',
      's3 cp ./public-assets/_nuxt/builds/latest.json s3://formy-assets-test/_nuxt/builds/latest.json --only-show-errors --cache-control public, max-age=60, must-revalidate --content-type application/json',
    ])
    expect(result.stdout).toContain('published {"id":"build-1"}')
  })

  it('skips a build without an app manifest, and a bucket that does not exist yet', () => {
    const root = fixture()
    write(join(root, 'public-assets'), { 'robots.txt': 'User-agent: *' })
    const publish = bucket(root)
    const missing = publish()
    expect(missing.status).toBe(0)
    expect(missing.stdout).toContain('::warning::This build has no _nuxt/builds/latest.json')
    expect(missing.calls).toEqual(['s3api head-bucket --bucket formy-assets-test'])
    const noBucket = publish({ FIXTURE_NO_BUCKET: '1' })
    expect(noBucket.status).toBe(0)
    expect(noBucket.calls).toEqual(['s3api head-bucket --bucket formy-assets-test'])
  })
})

describe('formy-api-web', () => {
  it('is built by build-api, on the builder that has just pushed formy-api', () => {
    expect(workflow).not.toMatch(/\bbuild-api-web\b/)
    expect(buildApi.match(/uses: docker\/setup-buildx-action@[0-9a-f]{40} # v4\./g)).toHaveLength(1)
    const order = ['Build & push formy-api', 'Build & push formy-api (retry)', 'Build & push formy-api-web', 'Build & push formy-api-web (retry)']
      .map(name => buildApi.indexOf(`      - name: ${name}\n`))
    expect(order.every(index => index > 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)

    const first = workflowStep(buildApi, 'Build & push formy-api-web')
    const retry = workflowStep(buildApi, 'Build & push formy-api-web (retry)')
    expect(first).toContain('id: push_api_web')
    expect(first).toContain('continue-on-error: true')
    expect(retry).toContain("if: steps.push_api_web.outcome == 'failure'")
    // The last step's text runs on into the next job's leading comment.
    const withBlock = (attempt: string) => attempt.split('        with:\n')[1].split('\n').filter(line => /^ {10,}\S/.test(line)).join('\n')
    expect(withBlock(first)).toBe(withBlock(retry))
    expect(withBlock(first)).toContain('file: docker/Dockerfile.api-web')
    expect(withBlock(first)).toContain('API_IMAGE=${{ env.ECR_REGISTRY }}/formy-api:${{ github.sha }}')
    expect(withBlock(first)).toContain('${{ env.ECR_REGISTRY }}/formy-api-web:${{ github.sha }}')
  })
})
