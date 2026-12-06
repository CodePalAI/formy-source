import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const repoRoot = resolve(__dirname, '../../..')

function instructions(path: string) {
  return readFileSync(resolve(repoRoot, path), 'utf8')
    .split('\n')
    .filter(line => !line.trimStart().startsWith('#'))
    .join('\n')
    .replace(/\\\n\s*/g, ' ')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
}

const api = instructions('docker/Dockerfile.api')
const apiWeb = instructions('docker/Dockerfile.api-web')
const runtimeStart = api.indexOf('FROM php:8.3-fpm-alpine')
const releaseArg = api.indexOf('ARG APP_VERSION=unknown')
const releaseEnv = api.indexOf('ENV APP_VERSION_DOCKER=$APP_VERSION')
// The loadability check is one RUN that later requirements extend with `&& ...`.
const extensionCheck = api.findIndex(line => /^RUN php -m \| grep -qx redis && php -m \| grep -qx excimer(?:\s+&&\s|$)/.test(line))

describe('API image cache contract', () => {
  it('declares the release version only after every RUN layer', () => {
    expect(runtimeStart).toBeGreaterThan(-1)
    expect(releaseArg).toBeGreaterThan(runtimeStart)
    expect(api.filter(line => /^ARG APP_VERSION(?:=|\s|$)/.test(line)))
      .toEqual(['ARG APP_VERSION=unknown'])
    expect(api.slice(0, releaseArg).join('\n')).not.toContain('APP_VERSION')

    const runIndexes = api.flatMap((line, index) => line.startsWith('RUN ') ? [index] : [])
    expect(runIndexes.length).toBeGreaterThan(0)
    for (const index of runIndexes) {
      expect(index).toBeLessThan(releaseArg)
      expect(index).toBeLessThan(releaseEnv)
    }
  })

  it('still exposes the release argument through the runtime environment and entrypoint', () => {
    expect(releaseEnv).toBe(releaseArg + 1)
    expect(api.filter(line => /^ENV APP_VERSION_DOCKER(?:=|\s)/.test(line)))
      .toEqual(['ENV APP_VERSION_DOCKER=$APP_VERSION'])
    expect(api.slice(releaseEnv + 1)).toEqual([
      'ENTRYPOINT ["/usr/local/bin/opnform-entrypoint"]',
      'CMD ["php-fpm"]',
    ])
  })

  it('keeps application and Composer inputs in the cache key without rebuilding runtime dependencies', () => {
    const sourceCopy = api.indexOf('COPY api/ .')
    const composerInstall = api.findIndex(line => line.startsWith('RUN composer install '))
    const applicationCopy = api.indexOf('COPY --from=builder /app/ ./')

    expect(sourceCopy).toBeGreaterThan(-1)
    expect(composerInstall).toBeGreaterThan(sourceCopy)
    expect(composerInstall).toBeLessThan(runtimeStart)
    expect(extensionCheck).toBeGreaterThan(runtimeStart)
    expect(applicationCopy).toBeGreaterThan(extensionCheck)
    expect(applicationCopy).toBeLessThan(releaseArg)
  })

  it.each([
    ['redis', '6.3.0', '0d5141f634bd1db6c1ddcda053d25ecf2c4fc1c395430d534fd3f8d51dd7f0b5'],
    ['excimer', '1.2.6', '7b5fe1f68f2b1a62bd0394d4bf165eafe6b7ceb3fc20ab885e733d356db0d034'],
  ])('keeps %s pinned and verified before PECL compilation', (extension, version, checksum) => {
    const prefix = `PECL_${extension.toUpperCase()}`
    const compileIndex = api.findIndex(line => line.startsWith('RUN apk add --no-cache --virtual .build-deps '))
    expect(compileIndex).toBeGreaterThan(runtimeStart)
    expect(compileIndex).toBeLessThan(releaseArg)

    for (const argument of [`ARG ${prefix}_VERSION=${version}`, `ARG ${prefix}_SHA256=${checksum}`]) {
      expect(api.indexOf(argument)).toBeGreaterThan(runtimeStart)
      expect(api.indexOf(argument)).toBeLessThan(compileIndex)
    }

    const compile = api[compileIndex]
    const archive = `/tmp/${extension}.tgz`
    const download = compile.indexOf(`-o ${archive} "https://pecl.php.net/get/${extension}-\${${prefix}_VERSION}.tgz"`)
    const verify = compile.indexOf(`echo "\${${prefix}_SHA256}  ${archive}" | sha256sum -c -`)
    const install = compile.indexOf(`pecl install ${archive}`)
    expect(download).toBeGreaterThan(-1)
    expect(verify).toBeGreaterThan(download)
    expect(install).toBeGreaterThan(verify)
    expect(compile.indexOf(`docker-php-ext-enable ${extension}`)).toBeGreaterThan(install)
    expect(extensionCheck).toBeGreaterThan(compileIndex)
  })

  it('installs PCNTL and fails the build unless its signal functions load', () => {
    const pcntlInstall = api.findIndex(line => line.startsWith('RUN apk add --no-cache --virtual .pcntl-build-deps '))
    expect(pcntlInstall).toBeGreaterThan(runtimeStart)
    expect(api[pcntlInstall]).toContain('docker-php-ext-install -j$(nproc) pcntl')
    expect(api[pcntlInstall]).toContain('apk del .pcntl-build-deps')

    expect(extensionCheck).toBeGreaterThan(pcntlInstall)
    expect(api[extensionCheck]).toContain('function_exists("pcntl_alarm")')
    expect(api[extensionCheck]).toContain('function_exists("pcntl_async_signals")')
  })

  it('keeps api-web based on API_IMAGE without overriding the release environment', () => {
    // A default keeps BuildKit's InvalidDefaultArgInFrom check quiet; scratch
    // fails the build at its first RUN rather than build on some other image.
    expect(apiWeb.slice(0, 2)).toEqual(['ARG API_IMAGE=scratch', 'FROM ${API_IMAGE}'])
    expect(apiWeb.join('\n')).not.toContain('APP_VERSION')
  })
})
