import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { assertPartitionWiring, partitionCommand, postgresPartitions } from '../../check-mcp-postgres-partitions.mjs'

const workflow = readFileSync(new URL('../../../.github/workflows/formy-ci.yml', import.meta.url), 'utf8')

function harnessJob() {
  const match = workflow.match(/^  mcp-harness:\n([\s\S]*?)(?=^  [a-z][a-z0-9-]*:\n|(?![\s\S]))/m)
  assert.ok(match, 'The maintained MCP harness tests must have a CI job.')
  return match[1]
}

function migrationsJob() {
  const match = workflow.match(/^  migrations:\n([\s\S]*?)(?=^  [a-z][a-z0-9-]*:\n|(?![\s\S]))/m)
  assert.ok(match, 'The PostgreSQL CI job must remain present.')
  return match[1]
}

// The PostgreSQL job is a matrix of groups, and each suite step runs in the one
// group its `if:` names. That is the only condition a suite step may carry, and
// it must name a group the matrix runs, so no condition can skip a suite.
function withoutGroupCondition(job, step) {
  const groups = job.match(/^      matrix:\n        group: \[([a-z, -]+)\]$/m)
  assert.ok(groups, 'The PostgreSQL job must list its groups.')
  const conditions = step.match(/^        if: .*$/gm) ?? []
  assert.equal(conditions.length, 1, 'Each PostgreSQL suite step runs in exactly one group.')
  const group = conditions[0].match(/^        if: matrix\.group == '([a-z-]+)'$/)?.[1]
  assert.ok(group && groups[1].split(', ').includes(group), `${conditions[0].trim()} must name a group the matrix runs.`)
  return step.replace(`${conditions[0]}\n`, '')
}

// A job's first checkout attempt is the one step in formy-ci.yml that may
// fail, because "Checkout (retry)" follows it with no such allowance
// (client/test/unit/ci-setup-steps.test.ts).
function withoutCheckoutAttempt(jobs) {
  return jobs.replace(/^( {6}- name: Checkout\n {8}id: checkout\n) {8}continue-on-error: true\n/gm, '$1')
}

test('MCP harness contracts are an independent required CI check', () => {
  const job = harnessJob()
  assert.match(job, /^    name: MCP harness contracts$/m)
  assert.ok(job.includes("\n    runs-on: ${{ (inputs.runner == 'ubicloud' || (inputs.runner != 'github' && vars.FORMY_CI_RUNNER == 'ubicloud')) && 'ubicloud-standard-2-ubuntu-2404' || 'ubuntu-24.04' }}\n"))
  assert.match(job, /^    timeout-minutes: 10$/m)
  assert.match(job, /^    permissions:\n      contents: read$/m)
  assert.doesNotMatch(job, /^    (?:if|needs|continue-on-error):/m)
  assert.doesNotMatch(withoutCheckoutAttempt(job), /^\s+continue-on-error:/m)
})

test('historical native ingress source tests receive full repository history', () => {
  assert.match(harnessJob(), /uses: actions\/checkout@[0-9a-f]{40} # v7\.\d+\.\d+\n        with:\n          fetch-depth: 0(?:\n|$)/)
})

test('MCP harness contracts select the repository Node major, not a second runtime', () => {
  const job = harnessJob()
  const manifest = JSON.parse(readFileSync(new URL('../../mcp-consumer/package.json', import.meta.url), 'utf8'))
  // The harness may not pin its own upper bound: scripts/check-node-version-parity.sh
  // requires every Formy-owned workflow to read client/.nvmrc, so that CI runs the
  // same Node major docker/Dockerfile.client ships. A second runtime here would
  // fail that guard and re-open the split it exists to prevent.
  assert.equal(manifest.engines.node, '>=22.19.0')
  assert.match(job, /uses: actions\/setup-node@[0-9a-f]{40} # v7\.\d+\.\d+\n        with:\n          node-version-file: client\/\.nvmrc(?:\n|$)/)
  assert.doesNotMatch(job, /\b(?:composer|docker|playwright)\s|\$\{\{\s*secrets\.|^\s+services:/m)
  assert.doesNotMatch(job, /^\s+FORMY_MCP_[A-Z_]+:\s*['"]?1['"]?\s*$/m)
})

test('CI restores only the locked consumer tools without lifecycle scripts before testing', () => {
  const job = harnessJob()
  const command = 'npm ci --ignore-scripts --no-audit --no-fund --prefix scripts/mcp-consumer'
  assert.match(job, new RegExp(`^        run: ${command}$`, 'm'))
  // The frontend contracts parse emitted Nuxt assets with the client's own acorn,
  // so the client tree is restored too. Every install must still be locked and
  // must never run a lifecycle script.
  const installs = job.match(/^\s+run: npm .*$/gm) ?? []
  assert.equal(installs.length, 2)
  for (const install of installs) assert.match(install, /run: npm ci (?=.*--ignore-scripts)(?=.*--no-audit)(?=.*--no-fund)/)
  assert.match(job, /^        run: npm ci --ignore-scripts --no-audit --no-fund$/m)
  assert.match(job, /^        working-directory: \$\{\{ env\.MCP_HARNESS_WORKTREE \}\}\/client$/m)
  assert.ok(job.search(/uses: actions\/setup-node@[0-9a-f]{40} # v7\./) < job.indexOf(command))
  assert.ok(job.indexOf(command) < job.indexOf('run: node --test '))
  assert.ok(job.lastIndexOf('run: npm ci ') < job.indexOf('run: node --test '))
})

test('CI creates a real detached worktree and removes only its witnessed successful creation', () => {
  const job = harnessJob()
  // `runner` is not an available context for a job-level `env:` block. Asserting
  // that form here is what kept the whole workflow file invalid: GitHub refused to
  // schedule any run for any event, so this branch had no CI signal at all. The
  // path must therefore be resolved from $RUNNER_TEMP inside a step.
  assert.doesNotMatch(job, /^    env:$/m)
  assert.ok(job.includes('printf \'MCP_HARNESS_WORKTREE=%s\\n\' \\'))
  assert.ok(job.includes('"$RUNNER_TEMP/formy-mcp-harness-${{ github.run_id }}-${{ github.run_attempt }}" >> "$GITHUB_ENV"'))
  assert.ok(job.includes('test ! -e "$MCP_HARNESS_WORKTREE" && test ! -L "$MCP_HARNESS_WORKTREE"'))
  assert.ok(job.includes('git worktree add --detach "$MCP_HARNESS_WORKTREE" HEAD'))
  assert.ok(job.includes('id: mcp_worktree'))
  assert.ok(job.includes("printf 'created=true\\n' >> \"$GITHUB_OUTPUT\""))
  assert.ok(job.includes("if: ${{ always() && steps.mcp_worktree.outputs.created == 'true' }}"))
  assert.match(job, /^        run: git worktree remove "\$MCP_HARNESS_WORKTREE"$/m)
  assert.equal((job.match(/^        working-directory: \$\{\{ env\.MCP_HARNESS_WORKTREE \}\}$/gm) ?? []).length, 2)
  assert.ok(job.indexOf('git worktree add ') < job.indexOf('run: npm ci '))
  assert.ok(job.indexOf('run: node --test ') < job.indexOf('git worktree remove '))
})

// The capture suite pins an exact developer runtime (Node 22.23.2, the macOS ARM
// Chromium installation and an installed client/node_modules tree), so it cannot be
// qualified on a hosted Linux runner and is named here as the single allowed absence.
const unqualifiedOnHostedRunners = ['scripts/mcp-native/test/browser.test.mjs']

test('CI executes every maintained consumer and native harness contract without a skip fallback', () => {
  const job = harnessJob()
  const match = job.match(/^        run: node --test --test-timeout=\d+ ((?:\S+\.test\.mjs ?)+)$/m)
  assert.ok(match, 'The harness job must run the maintained contracts as an explicit file list under a bounded per-test timeout.')
  const listed = match[1].trim().split(' ')
  const present = ['scripts/mcp-consumer/test', 'scripts/mcp-native/test'].flatMap(directory =>
    readdirSync(new URL(`../../../${directory}`, import.meta.url))
      .filter(name => name.endsWith('.test.mjs')).map(name => `${directory}/${name}`))
  assert.deepEqual([...listed].sort(), present.filter(path => !unqualifiedOnHostedRunners.includes(path)).sort(),
    'Every harness contract except the documented capture suite must run in CI.')
  assert.equal(new Set(listed).size, listed.length)
  assert.doesNotMatch(job, /--test-skip-pattern|--test-name-pattern|\|\|\s*true/)
})

test('CI runs the complete genuine native signing cancellation selector without a skip fallback', () => {
  const job = migrationsJob()
  assert.match(job, /^    defaults:\n      run:\n        working-directory: api$/m)
  assert.doesNotMatch(job, /^    (?:if|continue-on-error):/m)
  const match = job.match(/^      - name: Native signing cancellation roots and callbacks \(isolated Postgres\)\n([\s\S]*?)(?=^      - |(?![\s\S]))/m)
  assert.ok(match, 'Native signing cancellation needs its genuine-callback PostgreSQL CI step.')
  const step = withoutGroupCondition(job, match[1])
  assert.match(step, /^        timeout-minutes: 16$/m)
  assert.match(step, /^        run: php -d memory_limit=-1 \.\.\/scripts\/test-mcp-oauth-postgres\.php --suite=native-signing-cancel$/m)
  assert.doesNotMatch(step, /^\s+(?:if|continue-on-error):|--filter|\|\|\s*true/m)
  const runner = readFileSync(new URL('../../test-mcp-oauth-postgres.php', import.meta.url), 'utf8')
  assert.match(runner, /'native-signing-cancel' => 'tests\/Postgres\/NativeSigningCancellationTest\.php'/)
})

test('the native reminder selector includes both complete preparation and publication cohorts', () => {
  const runner = readFileSync(new URL('../../test-mcp-oauth-postgres.php', import.meta.url), 'utf8')
  const match = runner.match(/'native-signing-remind' => \[([\s\S]*?)\]/)
  assert.ok(match, 'Native reminder qualification needs its maintained PostgreSQL selector.')
  assert.deepEqual([...match[1].matchAll(/'([^']+)'/g)].map(value => value[1]), [
    'tests/Postgres/NativeSigningReminderPreparationTest.php',
    'tests/Postgres/NativeSigningReminderPublicationTest.php',
  ])
  assert.match(runner, /new Process\(\$testCommand, \$root\.'\/api', \$env, timeout: 900\)/)
})

test('CI requires the complete native reminder preparation and publication selector', () => {
  const job = migrationsJob()
  assert.match(job, /^    defaults:\n      run:\n        working-directory: api$/m)
  assert.doesNotMatch(job, /^    (?:if|continue-on-error):/m)
  const match = job.match(/^      - name: Native signing reminder preparation and publication \(isolated Postgres\)\n([\s\S]*?)(?=^      - |(?![\s\S]))/m)
  assert.ok(match, 'Native reminders need their genuine-callback PostgreSQL CI step.')
  const step = withoutGroupCondition(job, match[1])
  assert.match(step, /^        timeout-minutes: 16$/m)
  assert.match(step, /^        run: php -d memory_limit=-1 \.\.\/scripts\/test-mcp-oauth-postgres\.php --suite=native-signing-remind$/m)
  assert.doesNotMatch(step, /^\s+(?:if|continue-on-error):|--filter|\|\|\s*true/m)
})

test('every PostgreSQL group reports, and one fail-closed check requires them all', () => {
  const job = migrationsJob()
  assert.match(job, /^    name: Postgres tests \(\$\{\{ matrix\.group \}\}\)$/m)
  assert.match(job, /^    strategy:\n      # .*\n      fail-fast: false\n      matrix:\n        group: \[[a-z, -]+\]$/m)
  assert.doesNotMatch(job, /^    (?:if|needs|continue-on-error|services):/m)
  // Every suite and schema step names its group; setup steps run in all of
  // them, and so do the steps that recover a failed checkout.
  const steps = job.split('\n      - ').slice(1)
  const recovery = step => /^name: (?:Clear the failed checkout|Checkout \(retry\))\n        if: steps\.checkout\.outcome == 'failure'\n/.test(step)
  assert.equal(steps.filter(recovery).length, 2)
  const conditioned = steps.filter(step => /^        if: /m.test(step) && !recovery(step))
  for (const step of conditioned) withoutGroupCondition(job, `      - ${step}`)
  for (const step of steps.filter(step => step.includes('../scripts/test-mcp-oauth-postgres.php'))) {
    assert.ok(conditioned.includes(step), 'Each isolated suite runs in one group, not in all of them.')
  }
  const groups = job.match(/^        group: \[([a-z, -]+)\]$/m)[1].split(', ')
  for (const group of groups) {
    assert.ok(conditioned.some(step => step.includes(`        if: matrix.group == '${group}'\n`)), `The ${group} group must run a step of its own.`)
  }
  const gate = workflow.match(/^  migrations-gate:\n([\s\S]*?)(?=^  [a-z][a-z0-9-]*:\n|(?![\s\S]))/m)
  assert.ok(gate, 'The PostgreSQL groups need their roll-up check.')
  assert.match(gate[1], /^    name: Migrations \(Postgres\)$/m)
  assert.match(gate[1], /^    needs: migrations$/m)
  assert.match(gate[1], /^    if: always\(\)$/m)
  assert.match(gate[1], /^          GROUPS_RESULT: \$\{\{ needs\.migrations\.result \}\}$/m)
  assert.match(gate[1], /^          if \[ "\$GROUPS_RESULT" != "success" \]; then\n            echo "::error::Postgres groups: \$GROUPS_RESULT"\n            exit 1\n          fi$/m)
  assert.doesNotMatch(gate[1], /continue-on-error|\|\|\s*true/)
})

test('CI verifies exhaustive current PHPUnit metadata before every bounded PostgreSQL partition', () => {
  const job = migrationsJob()
  assert.doesNotMatch(job, /^    (?:if|continue-on-error):/m)
  assertPartitionWiring(job, readFileSync(new URL('../../test-mcp-oauth-postgres.php', import.meta.url), 'utf8'))
  const check = 'run: node ../scripts/check-mcp-postgres-partitions.mjs'
  assert.ok(job.includes(check), 'Partition coverage must be checked with actual PHPUnit metadata in CI.')
  const metadata = job.match(/^      - name: Verify complete MCP PostgreSQL partitions\n([\s\S]*?)(?=^      - |(?![\s\S]))/m)
  assert.ok(metadata)
  assert.match(metadata[1], /^        timeout-minutes: 2$/m)
  assert.match(metadata[1], /^        run: node \.\.\/scripts\/check-mcp-postgres-partitions\.mjs$/m)
  assert.doesNotMatch(metadata[1], /^\s+(?:if|continue-on-error):|\|\|\s*true/m)
  assert.match(job, /uses: actions\/setup-node@[0-9a-f]{40} # v7\.\d+\.\d+\n        with:\n          node-version-file: client\/\.nvmrc(?:\n|$)/)
  for (const profile of postgresPartitions) {
    for (const group of profile.groups) {
      const heading = `      - name: ${group.name}\n`
      const start = job.indexOf(heading)
      assert.ok(start >= 0 && start > job.indexOf(check))
      const step = withoutGroupCondition(job, job.slice(start + heading.length).split('\n      - ')[0])
      assert.ok(step.includes('        timeout-minutes: 16\n'))
      assert.ok(step.includes(`        run: ${partitionCommand(profile.suite, group.filter)}\n`))
      assert.doesNotMatch(step, /^\s+(?:if|continue-on-error):|\|\|\s*true/m)
    }
  }
})

test('partition wiring rejects missing, repeated, widened or changed runner selections', () => {
  const runner = readFileSync(new URL('../../test-mcp-oauth-postgres.php', import.meta.url), 'utf8')
  const profile = postgresPartitions[0]
  const command = partitionCommand(profile.suite, profile.groups[0].filter)
  assert.throws(() => assertPartitionWiring(workflow.replace(command, 'true'), runner), /exactly once/)
  assert.throws(() => assertPartitionWiring(`${workflow}\n${command}\n`, runner), /exactly once/)
  assert.throws(() => assertPartitionWiring(workflow.replace(command,
    'php -d memory_limit=-1 ../scripts/test-mcp-oauth-postgres.php --suite=exports'), runner), /exactly once/)
  assert.throws(() => assertPartitionWiring(workflow, runner.replace(profile.files[0], 'tests/Postgres/NewTest.php')),
    /file set changed/)
  assert.throws(() => assertPartitionWiring(workflow, runner.replace("'cancellation' => [",
    "'cancellation' => [...$unreviewedFiles,")), /explicit file literals/)
})
