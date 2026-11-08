#!/usr/bin/env node
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const postgresPartitions = [
  {
    suite: 'exports',
    files: ['tests/Postgres/McpExportLifecycleTest.php'],
    groups: [
      {
        name: 'MCP export snapshots and retained formats (isolated Postgres)',
        filter: '/::test_(?![a-z0-9_]*(?:consent|erasure|revocation|capture_index))/',
      },
      {
        name: 'MCP export consent and erasure lifecycle (isolated Postgres)',
        filter: '/::test_[a-z0-9_]*(?:consent|erasure|revocation|capture_index)/',
      },
    ],
  },
  {
    suite: 'cancellation',
    files: ['tests/Postgres/McpCancellationAuthorityTest.php', 'tests/Postgres/McpCancellationConcurrencyTest.php'],
    groups: [
      {
        name: 'MCP cancellation authority A-E (isolated Postgres)',
        filter: '/McpCancellationAuthorityTest::test_[a-e]/',
      },
      {
        name: 'MCP cancellation authority F-M (isolated Postgres)',
        filter: '/McpCancellationAuthorityTest::test_[f-m]/',
      },
      {
        name: 'MCP cancellation authority N-Z (isolated Postgres)',
        filter: '/McpCancellationAuthorityTest::test_[n-z]/',
      },
      {
        name: 'MCP cancellation concurrency (isolated Postgres)',
        filter: '/McpCancellationConcurrencyTest::/',
      },
    ],
  },
  {
    suite: 'operation-runtime',
    files: ['tests/Postgres/McpOperationRuntimeTest.php'],
    groups: [
      {
        name: 'MCP SDK export approval and download (isolated Postgres)',
        filter: '/::test_actual_sdk_admission_browser_approval_fresh_worker_records_and_download/',
      },
      {
        name: 'MCP SDK cancellation and retained records (isolated Postgres)',
        filter: '/::test_[a-z0-9_]*cancellation/',
      },
      {
        name: 'MCP SDK catalog and authority controls (isolated Postgres)',
        filter: '/::test_(?!actual_sdk_admission_browser_approval_fresh_worker_records_and_download)(?![a-z0-9_]*cancellation)/',
      },
    ],
  },
]

export function partitionCommand(suite, filter) {
  return `php -d memory_limit=-1 ../scripts/test-mcp-oauth-postgres.php --suite=${suite} --filter='${filter}'`
}

export function assertPartitionWiring(workflow, runner) {
  for (const profile of postgresPartitions) {
    const mapping = runner.match(new RegExp(`'${profile.suite}' => (\\[[\\s\\S]*?\\]|'[^']*'),`))
    assert.ok(mapping, `${profile.suite}: missing maintained runner selector`)
    assert.equal(mapping[1].replace(/'[^']*'/g, '').replace(/[\s,[\]]/g, ''), '',
      `${profile.suite}: runner selection must contain only explicit file literals`)
    const files = [...mapping[1].matchAll(/'([^']+)'/g)].map(value => value[1])
    assert.deepEqual(files, profile.files, `${profile.suite}: runner file set changed`)
    const commands = workflow.split(/\r?\n/).map(line => line.trim().replace(/^run:\s+/, ''))
      .filter(line => line.startsWith('php -d memory_limit=-1 ../scripts/test-mcp-oauth-postgres.php ')
        && new RegExp(` --suite=${profile.suite}(?: |$)`).test(line))
    assert.deepEqual(commands.sort(), profile.groups.map(group => partitionCommand(profile.suite, group.filter)).sort(),
      `${profile.suite}: CI must run every partition exactly once`)
  }
}

function assertCaseList(cases) {
  assert.ok(Array.isArray(cases) && cases.length > 0, 'Metadata cohort must be nonempty')
  assert.ok(cases.every(value => typeof value === 'string' && value.length > 0), 'Invalid metadata case identity')
  assert.equal(new Set(cases).size, cases.length, 'Duplicate metadata case identity')
}

export function parsePhpunitList(output) {
  assert.equal(typeof output, 'string', 'Invalid PHPUnit metadata output')
  const lines = output.split(/\r?\n/).filter(line => line !== '')
  assert.match(lines.shift() ?? '', /^PHPUnit \d+\.\d+\.\d+(?:[^\r\n]*)$/, 'Missing PHPUnit metadata banner')
  assert.equal(lines.shift(), 'Available tests:', 'Missing PHPUnit metadata heading')
  const cases = lines.map(line => {
    assert.ok(line.startsWith(' - '), 'Unexpected PHPUnit metadata output')
    const identity = line.slice(3)
    assert.match(identity, /^Tests\\Postgres\\[A-Za-z_]\w*::[A-Za-z_]\w*(?:#\d+|".*")?$/u,
      'Invalid PHPUnit test identity')
    assert.doesNotMatch(identity, /[\u0000-\u001f\u007f]/u, 'Control byte in PHPUnit test identity')
    return identity
  })
  assertCaseList(cases)
  return cases
}

export function assertCompletePartition(all, partitions) {
  assertCaseList(all)
  assert.ok(Array.isArray(partitions) && partitions.length > 0, 'Missing metadata partitions')
  const memberships = new Map(all.map(identity => [identity, 0]))
  for (const partition of partitions) {
    assertCaseList(partition)
    for (const identity of partition) {
      assert.ok(memberships.has(identity), 'Partition contains an unknown metadata case')
      memberships.set(identity, memberships.get(identity) + 1)
    }
  }
  assert.ok([...memberships.values()].every(count => count === 1),
    'Partitions must be disjoint and cover every current metadata case')
  return { cases: all.length, partitions: partitions.map(partition => partition.length) }
}

export function listPhpunitCases(api, files, filter) {
  const args = ['-d', 'memory_limit=-1', 'vendor/bin/phpunit',
    '--no-configuration', '--bootstrap', 'vendor/autoload.php',
    '--colors=never', '--do-not-cache-result', '--fail-on-warning', '--fail-on-deprecation',
    '--list-tests', ...files, ...(filter === undefined ? [] : ['--filter', filter])]
  const result = spawnSync('php', args, {
    cwd: api, encoding: 'utf8', timeout: 30000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  })
  assert.ok(!result.error && result.status === 0 && result.signal === null && result.stderr === '',
    'PHPUnit metadata command failed or emitted diagnostics')
  return parsePhpunitList(result.stdout)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  try {
    assert.equal(process.argv.length, 2, 'This check accepts no arguments')
    assertPartitionWiring(readFileSync(resolve(root, '.github/workflows/formy-ci.yml'), 'utf8'),
      readFileSync(resolve(root, 'scripts/test-mcp-oauth-postgres.php'), 'utf8'))
    for (const profile of postgresPartitions) {
      const all = listPhpunitCases(resolve(root, 'api'), profile.files)
      const parts = profile.groups.map(group => listPhpunitCases(resolve(root, 'api'), profile.files, group.filter))
      const coverage = assertCompletePartition(all, parts)
      console.log(JSON.stringify({ suite: profile.suite, ...coverage, metadata_only: true }))
    }
  } catch (error) {
    const detail = error instanceof assert.AssertionError ? error.message.split('\n')[0] : 'setup failed'
    console.error(`MCP PostgreSQL partition check failed: ${detail}`)
    process.exitCode = 1
  }
}
