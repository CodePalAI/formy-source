import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startOwnedBackend } from './backend.mjs'
import { LiveFailure, privateJson, processEnvironment, requireLive, startPrivate } from './support.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const actorNames = ['scoped', 'deny', 'empty', 'session', 'replacement', 'reduction', 'revocation', 'refresh', 'boundaries', 'other']
const started = Date.now()
const evidence = { kind: 'formy-mcp-live-e2e', browser: 'firefox', status: 'failed', phase: 'preflight', cases: [] }
let backend

try {
  backend = await startOwnedBackend({
    qualifiedWiringSha: process.env.MCP_LIVE_WIRING_SHA, actorNames,
    onPhase: phase => { evidence.phase = phase },
  })
  Object.assign(evidence, backend.metadata)
  await backend.startFrontend({ reuseBuild: process.env.MCP_LIVE_REUSE_BUILD === '1' })
  evidence.phase = 'live-browser'
  const args = ['./node_modules/@playwright/test/cli.js', 'test', '--config', 'playwright.mcp-live.config.ts']
  if (process.env.MCP_LIVE_CASE) {
    requireLive(actorNames.includes(process.env.MCP_LIVE_CASE) && process.env.MCP_LIVE_CASE !== 'other', 'unknown-live-case')
    args.push('--grep', `live-${process.env.MCP_LIVE_CASE}$`)
    evidence.targeted_case = process.env.MCP_LIVE_CASE
  }
  const browser = startPrivate(process.execPath, args, {
    cwd: join(root, 'client'), capture: true, timeout: 900000,
    env: processEnvironment({
      TMPDIR: join(backend.runtimePath, 'tmp'),
      PATH: `${dirname(process.execPath)}:${process.env.PATH || ''}`,
      FORMY_MCP_LIVE_E2E: '1', NODE_EXTRA_CA_CERTS: join(backend.runtimePath, 'test-ca.pem'),
      MOZ_CRASHREPORTER_DISABLE: '1', MCP_LIVE_OUTPUT: join(backend.runtimePath, 'playwright'),
      MCP_LIVE_CASE: process.env.MCP_LIVE_CASE || '',
      MCP_LIVE_PRIVATE: JSON.stringify({
        origin: backend.origin, ca: backend.ca, runtimePath: backend.runtimePath,
        actors: backend.actors, tools: backend.tools, field_ids: backend.field_ids, sentinel: backend.sentinel,
      }),
    }),
  })
  await browser.done
  const report = privateJson(browser.output)
  requireLive(report.kind === 'formy-mcp-live-report' && Array.isArray(report.cases), 'invalid-content-free-report')
  evidence.cases = report.cases
  evidence.browser_status = report.status
  requireLive(!browser.failed && browser.code === 0 && report.status === 'passed' && report.cases.length > 0
    && report.cases.every(result => result.status === 'passed'), 'live-browser-qualification-failed')
  backend.healthy()
  evidence.phase = 'private-artifact-check'
  await backend.scanPrivateFiles()
  evidence.status = 'passed'
  evidence.phase = 'complete'
  evidence.production_flags_unchanged = true
  evidence.api_interception = false
  evidence.trace_video_screenshots = false
  evidence.operation_domain_qualification = false
} catch (error) {
  evidence.failure = error instanceof LiveFailure ? error.message : 'live-harness-failed'
  process.exitCode = 1
} finally {
  if (backend) {
    try {
      await backend.close()
      evidence.owned_runtime_removed = true
    } catch {
      evidence.cleanup_failed = true
      evidence.status = 'failed'
      process.exitCode = 1
    }
  }
  evidence.duration_ms = Date.now() - started
  console.log(JSON.stringify(evidence))
}
