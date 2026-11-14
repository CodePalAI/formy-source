import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

test('native OAuth provenance has its own complete genuine-writer PostgreSQL selector', () => {
  const runner = readFileSync(new URL('../../test-mcp-oauth-postgres.php', import.meta.url), 'utf8')
  assert.match(runner, /'native-oauth-provenance' => 'tests\/Postgres\/NativeOAuthProvenanceTest\.php'/)
  assert.match(runner, /The suite must be auth, native-oauth-provenance, operations,/)
  assert.match(runner, /'auth' => 'tests\/Postgres\/McpOAuthConcurrencyTest\.php'/)
  assert.match(runner, /new Process\(\$testCommand, \$root\.'\/api', \$env, timeout: 900\)/)
})

test('CI runs the complete native OAuth provenance and MFA race cohort without a skip fallback', () => {
  const workflow = readFileSync(new URL('../../../.github/workflows/formy-ci.yml', import.meta.url), 'utf8')
  const job = workflow.match(/^  migrations:\n([\s\S]*?)(?=^  [a-z][a-z0-9-]*:\n|(?![\s\S]))/m)
  assert.ok(job, 'The PostgreSQL CI job must remain present.')
  assert.doesNotMatch(job[1], /^    (?:if|continue-on-error):/m)
  const match = job[1].match(/^      - name: Native OAuth provenance and MFA races \(isolated Postgres\)\n([\s\S]*?)(?=^      - |(?![\s\S]))/m)
  assert.ok(match, 'Native OAuth provenance needs its complete PostgreSQL CI step.')
  // The job is a matrix of groups; the step's one condition must name a group
  // the matrix runs.
  const groups = job[1].match(/^      matrix:\n        group: \[([a-z, -]+)\]$/m)?.[1].split(', ') ?? []
  const group = match[1].match(/^        if: matrix\.group == '([a-z-]+)'\n/m)
  assert.ok(group && groups.includes(group[1]), 'Native OAuth provenance must run in a group the matrix runs.')
  const step = match[1].replace(group[0], '')
  assert.match(step, /^        timeout-minutes: 16$/m)
  const command = 'php -d memory_limit=-1 ../scripts/test-mcp-oauth-postgres.php --suite=native-oauth-provenance'
  assert.equal(step.match(/^        run: (.+)$/m)?.[1], command)
  assert.equal(workflow.split(`run: ${command}\n`).length - 1, 1)
  assert.doesNotMatch(step, /^\s+(?:if|continue-on-error):|--filter|\|\|\s*true/m)
})
