import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { workflowJob, workflowStep } from '../utils/workflow'

// formy-ci.yml runs the API suite in shards (scripts/backend-test-shard.sh):
// on one runner it outgrew its 75-minute timeout on 2026-10-27 and cancelled a
// release with no failing test. A shard plan that lost a test file, or a
// "Backend (PHP)" check that passed without every shard, would let untested
// code deploy, so both are pinned here.
const root = resolve(__dirname, '../../..')
const ci = readFileSync(join(root, '.github/workflows/formy-ci.yml'), 'utf8')

describe('formy-ci.yml backend shards', () => {
  const backend = workflowJob(ci, 'backend')
  const gate = workflowJob(ci, 'backend-gate')

  it('runs every shard to the end, each with the plan for its own index and the matrix size', () => {
    expect(backend).toMatch(/^ {6}fail-fast: false$/m)
    // Three shards on GitHub's two vCPUs, four on Ubicloud's eight
    // (ci-runners.test.ts); backend-test-shard.sh --check proves up to four.
    expect(backend).toContain("        shard: ${{ fromJSON((inputs.runner == 'ubicloud' || (inputs.runner != 'github' && vars.FORMY_CI_RUNNER == 'ubicloud')) && '[1, 2, 3, 4]' || '[1, 2, 3]') }}\n")
    const choose = workflowStep(backend, 'Choose this shard\'s tests')
    expect(choose).toContain('BACKEND_TEST_SHARD: ${{ matrix.shard }}')
    expect(choose).toContain('BACKEND_TEST_SHARDS: ${{ strategy.job-total }}')
    expect(choose).toContain('run: bash ../scripts/backend-test-shard.sh "$BACKEND_TEST_SHARD" "$BACKEND_TEST_SHARDS"')
    expect(workflowStep(backend, 'Run API tests')).toContain('--configuration=phpunit.shard.xml')
  })

  it('reports "Backend (PHP)" only when the whole matrix succeeded, after failures and cancellations too', () => {
    expect(gate).toMatch(/^ {4}name: Backend \(PHP\)$/m)
    expect(gate).toMatch(/^ {4}needs: backend$/m)
    expect(gate).toMatch(/^ {4}if: always\(\)$/m)
    expect(gate).toContain('SHARDS_RESULT: ${{ needs.backend.result }}')
    expect(gate).toContain('if [ "$SHARDS_RESULT" != "success" ]; then')
  })

  it('proves the shard plan in the guardrails job, which preflight also runs', () => {
    expect(workflowStep(workflowJob(ci, 'guardrails'), 'backend-test-shard.sh --check'))
      .toContain('run: bash scripts/backend-test-shard.sh --check')
  })

  it('puts each of the suites\' test files in exactly one shard', () => {
    expect(execFileSync('bash', [join(root, 'scripts/backend-test-shard.sh'), '--check'], { encoding: 'utf8' }))
      .toMatch(/^backend-test-shard: each of \d+ test files runs in exactly one shard of 1 to 4, and each shard's config excludes exactly the others' files$/m)
  })
})

describe('scripts/backend-test-shard.sh on a suite of its own', () => {
  const tests = ['tests/Unit/ATest.php', 'tests/Unit/Deep/BTest.php', 'tests/Feature/CTest.php', 'tests/Feature/X/DTest.php', 'tests/Feature/X/ETest.php']

  function tree(suites: string) {
    const dir = mkdtempSync(join(tmpdir(), 'backend-shard-'))
    mkdirSync(join(dir, 'scripts'))
    copyFileSync(join(root, 'scripts/backend-test-shard.sh'), join(dir, 'scripts/backend-test-shard.sh'))
    for (const file of tests) {
      mkdirSync(dirname(join(dir, 'api', file)), { recursive: true })
      writeFileSync(join(dir, 'api', file), '<?php\n')
    }
    writeFileSync(join(dir, 'api/phpunit.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<phpunit bootstrap="vendor/autoload.php">\n  <testsuites>\n${suites}  </testsuites>\n</phpunit>\n`)
    return dir
  }

  it('excludes the other shards\' files from a suite directory written with a trailing slash', () => {
    // An exclude prefix of `./tests/Feature//` matched nothing, and every
    // shard would have run the whole suite into its timeout (review R26).
    const dir = tree([
      '    <testsuite name="Unit">\n      <directory suffix="Test.php">./tests/Unit/</directory>\n    </testsuite>\n',
      '    <testsuite name="Feature">\n      <directory suffix="Test.php">./tests/Feature/</directory>\n    </testsuite>\n',
    ].join(''))
    try {
      const script = join(dir, 'scripts/backend-test-shard.sh')
      expect(execFileSync('bash', [script, '--check'], { encoding: 'utf8' })).toContain('each of 5 test files runs in exactly one shard of 1 to 4')
      execFileSync('bash', [script, '2', '2'])
      // Shard 2 of 2 runs the second and fourth of the sorted files.
      const excluded = [...readFileSync(join(dir, 'api/phpunit.shard.xml'), 'utf8').matchAll(/<exclude>(.+)<\/exclude>/g)].map(([, file]) => file)
      expect(excluded).toEqual(['./tests/Unit/Deep/BTest.php', './tests/Feature/CTest.php', './tests/Feature/X/ETest.php'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('refuses a suite it cannot list file by file', () => {
    const dir = tree('    <testsuite name="Unit">\n      <file>./tests/Unit/ATest.php</file>\n    </testsuite>\n')
    try {
      const result = spawnSync('bash', [join(dir, 'scripts/backend-test-shard.sh'), '--check'], { encoding: 'utf8' })
      expect(result.status).not.toBe(0)
      expect(result.stderr).toContain('unsupported test suite entry')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
