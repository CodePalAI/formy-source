import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

/**
 * `no-undef` guard: keep undefined identifiers a build failure.
 *
 * `eslint.config.cjs` used to set `"no-undef": "off"`, because Nuxt
 * auto-imports are bare identifiers at author time and plain ESLint reads them
 * as undefined. Turning the rule off silenced the false positives *and* every
 * true positive, so a plain typo or missing import shipped straight to users as
 * a `ReferenceError` that blanks the page.
 *
 * That is not hypothetical. Three separate incidents reached production Sentry:
 *
 *   - `workspaceHasPlanFeature is not defined` -- 50 events / 43 users, on the
 *     public SEO template pages (`/templates/rental-agreement-form-template`).
 *     Root cause: one missing import line in `BlockRenderer.vue`.
 *   - `useLocalizedTemplateContent is not defined` -- `/forms/create/guest`.
 *   - `useStorage is not defined` -- `/tools/price-quote-generator`. That name
 *     is a *Nitro server* auto-import, so it only exists under `server/`;
 *     calling it from client code was always a crash.
 *
 * The config now reads the auto-import manifests Nuxt writes during
 * `nuxt prepare` and registers those names as globals, so `no-undef` can stay
 * on and flag exactly the symbols that are neither imported nor auto-imported.
 *
 * These tests run the real ESLint against source passed on stdin (nothing is
 * written into the working tree), so they fail if the rule is disabled, if the
 * manifest loader stops resolving genuine auto-imports -- which would make lint
 * unusably noisy and invite turning it off again -- or if the app/server global
 * split regresses.
 */

const CLIENT_ROOT = resolve(__dirname, '../..')

/**
 * Lint `source` as if it lived at `virtualPath`. `--stdin-filename` is what
 * makes the config's `files:` globs (notably `server/**`) apply, so this
 * exercises the real scoping without creating files.
 */
function lintUndef(virtualPath: string, source: string): string[] {
  let stdout: string
  let stderrTail = ''
  try {
    stdout = execFileSync(
      'npx',
      ['eslint', '--stdin', `--stdin-filename=${virtualPath}`, '-f', 'json'],
      { cwd: CLIENT_ROOT, input: source, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] },
    )
  } catch (error: any) {
    // ESLint exits non-zero when it reports errors; the JSON is still on stdout.
    stdout = String(error.stdout || '')
    stderrTail = String(error.stderr || '').split('\n').slice(0, 4).join('\n')
  }
  if (!stdout.trim()) {
    // No JSON at all means ESLint never ran -- almost always because the .nuxt
    // auto-import manifests are missing and eslint.config.cjs threw. Surface
    // that instead of a bare JSON parse error.
    throw new Error(
      'ESLint produced no output. Run `npx nuxt prepare` in client/ first.\n' +
      'stderr: ' + stderrTail,
    )
  }
  return JSON.parse(stdout)
    .flatMap((file: any) => file.messages)
    .filter((message: any) => message.ruleId === 'no-undef')
    .map((message: any) => String(message.message).split("'")[1])
}

const sfc = (body: string) =>
  `<template><div /></template>\n<script setup>\n${body}\n</script>\n`

// Every case below spawns a real ESLint, which loads this repo's flat config
// and both Nuxt auto-import manifests before it lints a line. That is seconds
// of startup per case by design — the point is to exercise the real config —
// and under full-suite parallelism it contends for CPU with ~750 other files.
// At the 5s default the last case failed by machine load rather than by the
// rule regressing, which is the one signal this file exists to give.
describe('no-undef stays enabled with Nuxt auto-imports registered', { timeout: 60_000 }, () => {
  it('flags the identifiers behind all three production ReferenceErrors', () => {
    const flagged = lintUndef(
      'components/__probe.vue',
      sfc(
        [
          'const probe = [',
          "  workspaceHasPlanFeature('a'),",
          '  useLocalizedTemplateContent(),',
          "  useStorage('k'),",
          ']',
          'export default probe',
        ].join('\n'),
      ),
    )

    expect(flagged).toEqual(
      expect.arrayContaining([
        'workspaceHasPlanFeature',
        'useLocalizedTemplateContent',
        'useStorage',
      ]),
    )
  })

  it('flags composables from non-module libraries, which the allowlist must not hide', () => {
    // `@tanstack/vue-query` is a plain Vue library, not a Nuxt module, so
    // `useQueryClient` is never auto-imported and must always be imported
    // explicitly. Allowlisting it previously hid a real bug: two auth
    // providers called it bare inside `try { } catch { }`, so the
    // ReferenceError was swallowed and the query cache was never cleared on
    // logout. If this stops being flagged, the allowlist has been re-broadened.
    expect(
      lintUndef('components/__probe.vue', sfc('export default useQueryClient()')),
    ).toContain('useQueryClient')
  })

  it('does not flag genuine auto-imports, so the rule stays usable', () => {
    const flagged = lintUndef(
      'components/__probe.vue',
      sfc(
        [
          'const probe = [',
          '  ref(1), computed(() => 1), watch, onMounted,',
          '  useRoute(), useNuxtApp(), navigateTo, useState,',
          '  useI18n(), storeToRefs,',
          '  useWorkingFormStore, useAuthStore, useAppStore,',
          '  $fetch, useToast, refDebounced,',
          ']',
          'export default probe',
        ].join('\n'),
      ),
    )

    expect(flagged).toEqual([])
  })

  it('keeps Nitro server globals out of client scope but available under server/', () => {
    // `useStorage` from client code is exactly the production crash above.
    expect(
      lintUndef('components/__probe.vue', sfc("export default [defineEventHandler, useStorage('k')]")),
    ).toEqual(expect.arrayContaining(['defineEventHandler', 'useStorage']))

    expect(
      lintUndef('server/__probe.js', "export default defineEventHandler(() => useStorage('cache'))\n"),
    ).toEqual([])
  })
})
