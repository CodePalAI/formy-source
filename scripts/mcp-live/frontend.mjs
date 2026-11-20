import { access, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { LiveFailure, privateJson, privateRequest, requireLive, reservePort, runPrivate, startPrivate } from './support.mjs'

export async function startOwnedFrontend({
  root, base, origin, ca, publicCa, frontSecret, targets, services,
  privateValues, healthy, waitFor, onPhase, reuseBuild,
}) {
  await access(join(root, 'client/node_modules/@playwright/test/cli.js'))
  const env = {
    ...base, NODE_ENV: 'production', NODE_EXTRA_CA_CERTS: publicCa,
    NUXT_PUBLIC_MCP_ENABLED: 'true', NUXT_PUBLIC_MCP_APPROVALS_ENABLED: 'false',
    NUXT_PUBLIC_MCP_ISSUER: origin, NUXT_PUBLIC_MCP_RESOURCE: `${origin}/mcp`,
    NUXT_PUBLIC_APP_URL: origin, NUXT_PUBLIC_API_BASE: `${origin}/api`,
    NUXT_PRIVATE_API_BASE: `http://127.0.0.1:${targets.api}`, NUXT_API_SECRET: '',
    NUXT_PUBLIC_ENV: 'local', NUXT_PUBLIC_CODEX_AUTO_LOGIN: 'false',
  }
  onPhase('production-client-build')
  const clientTree = (await runPrivate('git', ['rev-parse', 'HEAD:client'], { cwd: root, capture: true }, 'client-source-unavailable')).toString().trim()
  const buildStamp = join(root, 'client/.output/mcp-live-build.json')
  if (reuseBuild) {
    const stamp = privateJson(await readFile(buildStamp))
    requireLive(stamp.client_tree === clientTree, 'client-build-source-mismatch')
    await runPrivate('git', ['diff', '--exit-code', 'HEAD', '--', 'client'], { cwd: root, timeout: 10000 }, 'client-build-worktree-changed')
  } else {
    requireLive(!privateValues.some(value => Object.values(env).includes(value)), 'private-value-in-build-environment')
    await runPrivate('npm', ['run', 'build'], { cwd: join(root, 'client'), env, timeout: 600000 }, 'production-client-build-failed')
    await writeFile(buildStamp, JSON.stringify({ client_tree: clientTree }), { mode: 0o600 })
  }
  healthy()
  targets.client = await reservePort()
  const client = startPrivate(process.execPath, [
    '--require', './scripts/e2e-runtime-guard.cjs', '.output/server/index.mjs',
  ], {
    cwd: join(root, 'client'),
    env: { ...env, NUXT_API_SECRET: frontSecret, NITRO_HOST: '127.0.0.1', NITRO_PORT: String(targets.client) },
  })
  services.push({ name: 'client', state: client })
  await waitFor(async () => {
    try {
      return (await privateRequest(origin, '/login', { ca, timeout: 2000 })).status === 200
    } catch (error) {
      if (!(error instanceof LiveFailure)) throw error
      return false
    }
  }, 'real-client-unresponsive')
}
