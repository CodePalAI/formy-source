import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assertCompletePartition, parsePhpunitList } from '../../check-mcp-postgres-partitions.mjs'

const prefix = 'Tests\\Postgres\\ExampleTest::'
const cases = [`${prefix}test_plain`, `${prefix}test_numeric#0`, `${prefix}test_named"completed XLSX export"`]
const listing = values => `PHPUnit 11.5.56 by Sebastian Bergmann and contributors.\n\nAvailable tests:\n${values.map(value => ` - ${value}\n`).join('')}`

test('metadata preserves full plain, numbered and named PHPUnit dataset identities', () => {
  assert.deepEqual(parsePhpunitList(listing(cases)), cases)
  assert.deepEqual(parsePhpunitList(listing(cases).replaceAll('\n', '\r\n')), cases)
})

test('metadata keeps quoted dataset text exactly, including punctuation and spaces', () => {
  const values = [`${prefix}test_named" value #0 :: quoted \\"text\\" "`]
  assert.deepEqual(parsePhpunitList(listing(values)), values)
})

test('metadata rejects empty, duplicate, malformed and warning-bearing lists', () => {
  for (const value of [
    '', listing([]), listing([cases[0], cases[0]]),
    listing(cases).replace('Available tests:', 'No tests executed!'),
    `${listing(cases)}PHP Warning: unqualified metadata\n`,
    listing(['not-a-phpunit-identity']),
    listing([`${prefix}test_named"bad\tlabel"`]),
  ]) assert.throws(() => parsePhpunitList(value))
})

test('partition proof compares actual complete case identities without fixed counts or ordering', () => {
  assert.deepEqual(assertCompletePartition(cases, [[cases[2]], [cases[1], cases[0]]]),
    { cases: 3, partitions: [1, 2] })
  const future = `${prefix}future_method"new dataset"`
  assert.deepEqual(assertCompletePartition([...cases, future], [[cases[0], future], cases.slice(1)]),
    { cases: 4, partitions: [2, 2] })
})

test('partition proof rejects empty or duplicate unfiltered metadata', () => {
  assert.throws(() => assertCompletePartition([], [[cases[0]]]), /nonempty/)
  assert.throws(() => assertCompletePartition([cases[0], cases[0]], [[cases[0]]]), /Duplicate/)
})

test('partition proof rejects empty, repeated and unknown filtered cases', () => {
  assert.throws(() => assertCompletePartition(cases, []), /Missing metadata partitions/)
  assert.throws(() => assertCompletePartition(cases, [[], cases]), /nonempty/)
  assert.throws(() => assertCompletePartition(cases, [[cases[0], cases[0]], cases.slice(1)]), /Duplicate/)
  assert.throws(() => assertCompletePartition(cases, [cases, [`${prefix}test_foreign`]]), /unknown/)
})

test('partition proof rejects overlapping, omitted and silently unassigned future cases', () => {
  assert.throws(() => assertCompletePartition(cases, [cases, [cases[0]]]), /disjoint/)
  assert.throws(() => assertCompletePartition(cases, [[cases[0]], [cases[2]]]), /cover every/)
  assert.throws(() => assertCompletePartition([...cases, `${prefix}test_future`], [cases]), /cover every/)
})
