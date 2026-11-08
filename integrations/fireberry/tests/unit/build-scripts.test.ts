import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

/*
 * A build that goes to Fireberry calls Formy's real API and opens Formy's
 * real site. Without those URLs the components would call nowhere, so the
 * build stops; and only components built for a target are packaged for it,
 * never CI's placeholder build.
 */

const root = resolve(import.meta.dirname, '../..')
const node = process.execPath

function build(target: string, env: Record<string, string>) {
  return spawnSync(node, [join(root, 'scripts/build.mjs'), '--target', target], {
    cwd: root, encoding: 'utf8', env: { ...process.env, ...env },
  })
}

describe('building for Fireberry', () => {
  it('refuses to build the private app without Formy\'s URLs', () => {
    const result = build('private', { VITE_FORMY_API_BASE: '', VITE_FORMY_APP_URL: '' })

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('--target private needs VITE_FORMY_API_BASE and VITE_FORMY_APP_URL as https URLs')
  })

  it('refuses to build anything but dev with the sample-only guard asked for', () => {
    const urls = { VITE_FORMY_API_BASE: 'https://formy.co.il/api', VITE_FORMY_APP_URL: 'https://formy.co.il' }

    for (const target of ['private', 'marketplace', 'check']) {
      const result = build(target, { ...urls, VITE_FIREBERRY_SAMPLE_ONLY: '1' })
      expect(result.status).toBe(1)
      expect(result.stderr).toContain(`--target ${target} must not be built with VITE_FIREBERRY_SAMPLE_ONLY=1`)
    }
  })

  it('refuses URLs that are not https', () => {
    const result = build('marketplace', { VITE_FORMY_API_BASE: 'http://formy.co.il/api', VITE_FORMY_APP_URL: 'https://formy.co.il' })

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('--target marketplace needs')
  })
})

describe('the record of what dist/ holds', () => {
  it('is gone as soon as a build starts, so a build that fails leaves nothing to package', () => {
    const dir = mkdtempSync(join(tmpdir(), 'formy-fireberry-build-'))
    try {
      mkdirSync(join(dir, 'scripts'))
      mkdirSync(join(dir, 'dist'))
      copyFileSync(join(root, 'scripts/build.mjs'), join(dir, 'scripts/build.mjs'))
      copyFileSync(join(root, 'app.config.mjs'), join(dir, 'app.config.mjs'))
      symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'))
      writeFileSync(join(dir, 'dist/build.json'), JSON.stringify({ target: 'private' }))

      // A build that stops before building anything (no Formy URLs).
      const result = spawnSync(node, [join(dir, 'scripts/build.mjs'), '--target', 'private'], {
        cwd: dir, encoding: 'utf8', env: { ...process.env, VITE_FORMY_API_BASE: '', VITE_FORMY_APP_URL: '' },
      })

      expect(result.status).toBe(1)
      expect(existsSync(join(dir, 'dist/build.json'))).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('packaging a build for Fireberry', () => {
  let dir: string | null = null

  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true })
    dir = null
  })

  function workspace(stamp: Record<string, string> | null) {
    dir = mkdtempSync(join(tmpdir(), 'formy-fireberry-manifest-'))
    mkdirSync(join(dir, 'scripts'))
    mkdirSync(join(dir, 'ids'))
    copyFileSync(join(root, 'scripts/manifest.mjs'), join(dir, 'scripts/manifest.mjs'))
    copyFileSync(join(root, 'app.config.mjs'), join(dir, 'app.config.mjs'))
    copyFileSync(join(root, 'ids/dev.json'), join(dir, 'ids/dev.json'))
    symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'))
    for (const component of ['side', 'record', 'global']) {
      mkdirSync(join(dir, 'dist', component), { recursive: true })
      writeFileSync(join(dir, 'dist', component, 'index.html'), '<!doctype html>')
    }
    if (stamp) writeFileSync(join(dir, 'dist/build.json'), JSON.stringify(stamp))
    return dir
  }

  function manifest(cwd: string) {
    return spawnSync(node, [join(cwd, 'scripts/manifest.mjs'), '--target', 'dev'], { cwd, encoding: 'utf8' })
  }

  it('never packages CI\'s placeholder build, or a build of unknown origin', () => {
    const placeholder = manifest(workspace({ target: 'check' }))
    expect(placeholder.status).toBe(1)
    expect(placeholder.stderr).toContain('dist/ holds a build for check, not dev')
    expect(existsSync(join(dir as string, 'build/dev'))).toBe(false)
    rmSync(dir as string, { recursive: true, force: true })

    const unknown = manifest(workspace(null))
    expect(unknown.status).toBe(1)
    expect(unknown.stderr).toContain('dist/ holds a build for nothing known, not dev')
  })

  it('packages a build made for the same target', () => {
    const cwd = workspace({ target: 'dev' })
    const result = manifest(cwd)

    expect(result.status).toBe(0)
    expect(existsSync(join(cwd, 'build/dev/manifest.yml'))).toBe(true)
    expect(existsSync(join(cwd, 'build/dev/side/index.html'))).toBe(true)
  })
})
