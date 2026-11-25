import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { workflowJob, workflowStep, workflowStepCommand } from '../utils/workflow'

// Each handoff case packs an archive and runs deploy-prod.yml's bash steps on
// it. On a loaded machine that outlasts the unit default of 5 s: preflight's
// UTC pass timed one out on 2026-11-01. A step that really hangs still stops
// at SPAWN_TIMEOUT_MS, well inside the test's own limit.
vi.setConfig({ testTimeout: 60_000 })
const SPAWN_TIMEOUT_MS = 30_000

const workflow = readFileSync(resolve(__dirname, '../../../.github/workflows/deploy-prod.yml'), 'utf8')
const prepare = workflowJob(workflow, 'prepare-source')
const publish = workflowJob(workflow, 'publish-source')
const terraform = workflowJob(workflow, 'terraform')
const recordCommand = workflowStepCommand(prepare, 'Record source archive digest')
const identityCommand = workflowStepCommand(publish, 'Require scanned source artifact')
const verifyCommand = workflowStepCommand(publish, 'Verify scanned source archive')
const sha = 'a'.repeat(40)
const fixtures: string[] = []

afterEach(() => {
  for (const fixture of fixtures.splice(0)) rmSync(fixture, { recursive: true, force: true })
})

function sourceFixture(content = 'Scanned application source\n') {
  const root = mkdtempSync(join(tmpdir(), 'formy-source-handoff-'))
  fixtures.push(root)
  const basename = `formy-source-${sha}`
  const snapshot = join(root, basename)
  mkdirSync(snapshot)
  mkdirSync(join(root, 'dist/source'), { recursive: true })
  writeFileSync(join(snapshot, 'README.md'), content)
  writeFileSync(join(snapshot, 'SOURCE-RELEASE.txt'), `Git commit: ${sha}\n`)
  const archive = join(root, `dist/source/${basename}.tar.gz`)
  const packed = spawnSync('tar', ['-czf', archive, '-C', root, basename], { encoding: 'utf8' })
  if (packed.status !== 0) throw new Error(`Could not create archive fixture: ${packed.stderr}`)
  const digest = createHash('sha256').update(readFileSync(archive)).digest('hex')
  const output = join(root, 'github-output')
  writeFileSync(output, '')
  return { root, archive, digest, output }
}

function runStep(command: string, fixture: ReturnType<typeof sourceFixture>, overrides: Record<string, string> = {}) {
  return spawnSync('bash', ['-c', command], {
    cwd: fixture.root,
    env: {
      ...process.env,
      GITHUB_SHA: sha,
      GITHUB_OUTPUT: fixture.output,
      SOURCE_ARTIFACT_ID: '12345',
      SOURCE_ARCHIVE_SHA256: fixture.digest,
      ...overrides,
    },
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT_MS,
  })
}

describe('source preparation overlaps CI without weakening publication gates', () => {
  it('prepares and scans independently of CI, without publishing credentials', () => {
    expect(prepare).toMatch(/^    needs: changes$/m)
    expect(prepare).toContain("if: needs.changes.outputs.deploy == 'true'")
    expect(prepare).toContain('permissions:\n      contents: read')
    expect(prepare).not.toContain('secrets.')
    expect(prepare).not.toContain('id-token:')
    expect(prepare).not.toContain('git push')
    expect(prepare).not.toContain('continue-on-error:')
    expect(prepare).not.toContain('if: always()')
    expect(prepare).toContain('run: bash scripts/build-public-source-archive.sh dist/source "${GITHUB_SHA}"')
    expect(prepare).toContain('zricethezav/gitleaks:v8.30.1 dir /scan --redact --config /config/.gitleaks.toml')
    expect(prepare).toContain('trufflesecurity/trufflehog:3.95.3 filesystem /scan --only-verified')
    for (const name of ['Gitleaks source archive scan', 'TruffleHog verified source archive scan']) {
      expect(workflowStep(prepare, name)).not.toMatch(/^        if:/m)
    }
  })

  it('uploads only the archive after both scans pass, with short retention and no recompression', () => {
    const orderedSteps = [
      'Build public source archive',
      'Record source archive digest',
      'Unpack source archive for scanning',
      'Gitleaks source archive scan',
      'TruffleHog verified source archive scan',
      'Preserve scanned source archive',
    ]
    const positions = orderedSteps.map(name => prepare.indexOf(`      - name: ${name}\n`))
    expect(positions.every(position => position >= 0)).toBe(true)
    expect(positions).toEqual([...positions].sort((a, b) => a - b))
    const upload = workflowStep(prepare, 'Preserve scanned source archive')
    expect(upload).toContain('id: source-artifact')
    expect(upload).toMatch(/uses: actions\/upload-artifact@[0-9a-f]{40} # v7\./)
    expect(upload).toContain('name: scanned-source-${{ github.sha }}-${{ github.run_id }}-${{ github.run_attempt }}')
    expect(upload).toContain('path: dist/source/formy-source-${{ github.sha }}.tar.gz')
    expect(upload).toContain('if-no-files-found: error')
    expect(upload).toContain('retention-days: 1')
    expect(upload).toContain('compression-level: 0')
    expect(upload).not.toMatch(/^        if:/m)
    expect(upload).not.toContain('overwrite:')
  })

  it('requires CI (or its preflight attestation) and successful preparation before any source-publication step', () => {
    expect(publish).toContain('needs: [changes, ci, prepare-source]')
    expect(publish).toContain("if: ${{ !cancelled() && needs.changes.result == 'success' && needs.changes.outputs.deploy == 'true' && needs.prepare-source.result == 'success' && (needs.ci.result == 'success' || (needs.ci.result == 'skipped' && needs.changes.outputs.cloud_ci == 'false')) }}")
    expect(publish).not.toContain('always()')
    expect(publish).not.toContain('continue-on-error:')
    expect(publish).toContain('SOURCE_TAG: source-${{ github.sha }}')
    expect(publish).toContain('SOURCE_URL: https://github.com/CodePalAI/formy-source/archive/refs/tags/source-${{ github.sha }}.tar.gz')
    expect(publish.indexOf('Verify scanned source archive')).toBeLessThan(publish.indexOf('Configure source deploy key'))
    expect(publish.indexOf('Configure source deploy key')).toBeLessThan(publish.indexOf('      - name: Publish source tag'))
    expect(publish).toContain('FORMY_SOURCE_DEPLOY_KEY: ${{ secrets.FORMY_SOURCE_DEPLOY_KEY }}')
    expect(publish).toContain('tar -xzf "dist/source/formy-source-${GITHUB_SHA}.tar.gz" -C "${workdir}"')
    expect(publish).toContain('      - name: Verify public source URL')
    expect(publish).not.toContain('build-public-source-archive.sh')
    expect(publish).not.toContain('actions/checkout')
    expect(terraform).toContain('needs: [changes, ci, publish-source, build-api, build-client, build-docs, publish-assets, seal-gate]')
    expect(workflow).toContain('concurrency:\n  group: deploy-prod\n  cancel-in-progress: false')
    expect(workflowJob(workflow, 'publish-build-manifest')).toContain('needs: [changes, build-client, wait-web]')
  })

  it('downloads the producer artifact by immutable ID and verifies its separately recorded digest', () => {
    expect(prepare).toContain('artifact-id: ${{ steps.source-artifact.outputs.artifact-id }}')
    expect(prepare).toContain('archive-sha256: ${{ steps.archive-digest.outputs.sha256 }}')
    expect(publish).toContain('SOURCE_ARTIFACT_ID: ${{ needs.prepare-source.outputs.artifact-id }}')
    expect(publish).toContain('SOURCE_ARCHIVE_SHA256: ${{ needs.prepare-source.outputs.archive-sha256 }}')
    const download = workflowStep(publish, 'Download scanned source archive')
    expect(download).toMatch(/uses: actions\/download-artifact@[0-9a-f]{40} # v8\./)
    expect(download).toContain('artifact-ids: ${{ needs.prepare-source.outputs.artifact-id }}')
    expect(download).toContain('path: dist/source')
    expect(download).toContain('merge-multiple: true')
    expect(download).not.toMatch(/^\s+(name|pattern|run-id|repository):/m)
    expect(publish.indexOf('Require scanned source artifact')).toBeLessThan(publish.indexOf('Download scanned source archive'))
    expect(publish.indexOf('Download scanned source archive')).toBeLessThan(publish.indexOf('Verify scanned source archive'))
  })
})

describe('source archive handoff fails closed', () => {
  it('records the compressed archive digest and accepts the same bytes in a different job directory', () => {
    const producer = sourceFixture()
    const recorded = runStep(recordCommand, producer)
    expect(recorded.status, recorded.stderr).toBe(0)
    expect(readFileSync(producer.output, 'utf8')).toBe(`sha256=${producer.digest}\n`)

    const consumer = sourceFixture('A different source snapshot\n')
    copyFileSync(producer.archive, consumer.archive)
    const verified = runStep(`${identityCommand}\n${verifyCommand}`, consumer, {
      SOURCE_ARCHIVE_SHA256: producer.digest,
    })
    expect(verified.status, verified.stderr).toBe(0)
    expect(verified.stdout).toContain(`formy-source-${sha}.tar.gz: OK`)
  })

  it.each([
    ['', 'a'.repeat(64)],
    ['0', 'a'.repeat(64)],
    ['not-an-id', 'a'.repeat(64)],
    ['12345,67890', 'a'.repeat(64)],
    ['12345', ''],
    ['12345', 'g'.repeat(64)],
    ['12345', 'a'.repeat(63)],
    ['12345', 'a'.repeat(65)],
  ])('rejects invalid artifact identity (%j, %j) before downloading', (artifactId, digest) => {
    const result = runStep(identityCommand, sourceFixture(), {
      SOURCE_ARTIFACT_ID: artifactId, SOURCE_ARCHIVE_SHA256: digest,
    })
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('::error::Missing or invalid scanned source artifact identity.')
  })

  it('rejects modified bytes instead of publishing an unscanned archive', () => {
    const fixture = sourceFixture()
    appendFileSync(fixture.archive, 'changed after scanning')
    const result = runStep(verifyCommand, fixture)
    expect(result.status).not.toBe(0)
    expect(result.stdout).toContain('FAILED')
  })

  it('rejects missing or expired archives instead of rebuilding them', () => {
    const fixture = sourceFixture()
    rmSync(fixture.archive)
    const result = runStep(verifyCommand, fixture)
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('No such file or directory')
  })

  it('rejects an archive for another commit', () => {
    const result = runStep(verifyCommand, sourceFixture(), { GITHUB_SHA: 'b'.repeat(40) })
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('No such file or directory')
  })
})
