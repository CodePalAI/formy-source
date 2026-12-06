#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { INDEXABLE_STATIC_MARKETING_PATHS, PUBLISHED_INTEGRATION_PATHS } from '../lib/seo/indexability-contract.js'
import { solutionPages } from '../data/seo/solution-pages.js'
import { comparisonPages } from '../data/seo/comparison-pages.js'
import { blogPosts } from '../data/seo/blog-posts.js'
import { ownTemplateHeContent, readTemplateContentFiles } from '../lib/templates/template-content-files.mjs'
import {
  buildRevenueOpportunityReport, evidenceTimestamp, OpportunityReportError, requireEvidence, unavailable,
} from '../lib/seo/revenue-opportunity-report.js'
import { describeExtraction, makeClient, replayCapture, shiftDate } from './seo-gsc-pull.mjs'

const clientRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = path.resolve(clientRoot, '..')
const MAX_BYTES = 32 * 1024 * 1024
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')

function readSource(file) {
  const stat = statSync(file)
  requireEvidence(stat.isFile() && stat.size <= MAX_BYTES, 'Input must be a regular file of at most 32 MiB.')
  return readFileSync(file)
}

function readJson(file) {
  return JSON.parse(readSource(file).toString('utf8'))
}

export function loadPublicPaths() {
  const paths = new Set([...INDEXABLE_STATIC_MARKETING_PATHS, ...PUBLISHED_INTEGRATION_PATHS])
  for (const [prefix, entries] of [['solutions', solutionPages], ['compare', comparisonPages], ['blog', blogPosts]]) {
    for (const entry of entries) paths.add(`/${prefix}/${entry.slug}`)
  }
  for (const slug of Object.keys(ownTemplateHeContent(readTemplateContentFiles()))) paths.add(`/templates/${slug}`)
  for (const [prefix, file] of [['templates/types', 'types.json'], ['templates/industries', 'industries.json']]) {
    for (const slug of Object.keys(readJson(path.join(clientRoot, 'data/forms/templates', file)))) paths.add(`/${prefix}/${slug}`)
  }
  paths.delete('/templates/my-templates')
  return paths
}

function searchScope(property, request, expectedDimensions) {
  requireEvidence(property === 'sc-domain:formy.co.il', 'Only the Formy search property is supported.')
  const allowedKeys = ['startDate', 'endDate', 'type', 'dataState', 'dimensionFilterGroups', 'dimensions', 'aggregationType', 'startRow', 'rowLimit']
  requireEvidence(request && Object.keys(request).every((key) => allowedKeys.includes(key)), 'Unsupported search request fields.')
  requireEvidence(JSON.stringify(request.dimensions ?? []) === JSON.stringify(expectedDimensions), 'Search dimensions differ from the declared dataset.')
  shiftDate(request.startDate, 0)
  shiftDate(request.endDate, 0)
  requireEvidence(request.startDate <= request.endDate, 'Invalid search date order.')
  requireEvidence(['web', 'image', 'video', 'news', 'discover', 'googleNews'].includes(request.type)
    && ['final', 'all'].includes(request.dataState), 'Explicit search type and data state are required.')
  const groups = request.dimensionFilterGroups ?? []
  const filters = groups[0]?.filters
  requireEvidence(groups.length === 0 || (groups.length === 1
    && Object.keys(groups[0]).every((key) => ['groupType', 'filters'].includes(key))
    && (groups[0].groupType === undefined || groups[0].groupType === 'and')
    && Array.isArray(filters) && filters.length === 1
    && Object.keys(filters[0]).every((key) => ['dimension', 'operator', 'expression'].includes(key))
    && filters[0].dimension === 'country' && filters[0].operator === 'equals'
    && /^[a-z]{3}$/.test(filters[0].expression)),
  'Only an optional exact country filter is supported; private/arbitrary filter expressions are not emitted.')
  const expectedAggregation = expectedDimensions.includes('page') || ['discover', 'googleNews'].includes(request.type) ? 'byPage' : 'byProperty'
  requireEvidence(request.aggregationType === expectedAggregation, 'Explicit matching search aggregation is required.')
  return {
    property, startDate: request.startDate, endDate: request.endDate,
    searchType: request.type, dataState: request.dataState, country: filters?.[0]?.expression ?? null,
    dateSemantics: 'inclusive_America_Los_Angeles_dates',
  }
}

function safeExtraction(pull, property) {
  const described = describeExtraction(pull)
  let scope
  const datasets = {}
  for (const [name, dimensions] of [['totals', []], ['pages', ['page']], ['queryPages', ['query', 'page']]]) {
    // The upstream pull always requests totals; this opt-in consumer need not.
    if (!pull.extraction?.[name]) {
      requireEvidence(pull[name] === null || pull[name] === undefined, 'Search rows without request provenance are unsupported.')
      datasets[name] = { availability: 'not_requested', requests: [], pagination: null, responseAggregationType: null }
      continue
    }
    const dataset = described.datasets[name]
    const rows = name === 'totals' ? (pull.totals ? [pull.totals] : []) : pull[name]
    requireEvidence(rows.every((row) => [row.clicks, row.impressions].every((value) => Number.isSafeInteger(value) && value >= 0)
      && row.clicks <= row.impressions), 'Search counts must be nonnegative safe integers with clicks <= impressions.')
    const requests = []
    for (const record of dataset.requests) {
      const current = searchScope(property, record.request, dimensions)
      if (scope) requireEvidence(JSON.stringify(scope) === JSON.stringify(current), 'Search datasets have conflicting windows or filters.')
      scope ??= current
      requests.push({
        dimensions,
        requested_aggregation: record.request.aggregationType,
        response_aggregation: record.responseAggregationType ?? null,
        start_row: record.request.startRow, row_limit: record.request.rowLimit,
        returned_rows: record.returnedRows,
      })
    }
    requireEvidence(dataset.availability === 'not_requested' || requests.length > 0, 'Search rows without request provenance are unsupported.')
    datasets[name] = {
      availability: dataset.availability, requests, pagination: dataset.pagination,
      responseAggregationType: dataset.responseAggregationType,
    }
  }
  return {
    scope: scope ?? unavailable('no_search_dataset_supplied'),
    datasets,
    comparisons: Object.fromEntries(['pages', 'queryPages'].map((name) => [name, described.comparisons[name]])),
    property_totals: pull.totals ? { clicks: pull.totals.clicks, impressions: pull.totals.impressions } : unavailable('no_property_total_returned'),
  }
}

function readRetainedDataset(file, dimensions) {
  const bytes = readSource(file)
  const saved = JSON.parse(bytes.toString('utf8'))
  searchScope(saved.property, saved.request, dimensions)
  evidenceTimestamp(saved.fetchedAt)
  requireEvidence(saved.response && typeof saved.response === 'object' && !Array.isArray(saved.response)
    && !Object.hasOwn(saved.response, 'error'), 'A successful retained search response is required.')
  let consumed = false
  const reader = makeClient({
    token: '', property: saved.property,
    fetchImpl: (_url, options) => {
      requireEvidence(!consumed && JSON.stringify(JSON.parse(options.body)) === JSON.stringify(saved.request),
        'Retained search response lacks required pagination; no network fallback is allowed.')
      consumed = true
      return Promise.resolve(new Response(JSON.stringify(saved.response), { status: 200 }))
    },
  })
  return reader(saved.request).then((dataset) => ({
    dataset, sha256: hash(bytes), fetched_at: evidenceTimestamp(saved.fetchedAt),
  }))
}

function loadSearch(input, resolveFile) {
  if (!input) return Promise.resolve({ pull: { pages: null, queryPages: null, totals: null, extraction: {} }, evidence: [] })
  requireEvidence(Boolean(input.capture_directory) !== Boolean(input.records), 'Choose one search input mode: byte capture or retained records.')
  if (input.capture_directory) {
    requireEvidence(['7d', '28d', '90d', '28d-prev'].includes(input.window), 'Select exactly one search capture window.')
    return replayCapture(resolveFile(input.capture_directory)).then(({ pulls, opts }) => {
      const pull = pulls.find((entry) => entry.window.label === input.window)
      requireEvidence(pull, 'The requested search window is absent from the capture.')
      return {
        pull, property: opts.property,
        evidence: [{ mode: 'verified_byte_capture_replay', capture_manifest_sha256: hash(readSource(path.join(resolveFile(input.capture_directory), 'capture.json'))) }],
      }
    })
  }
  requireEvidence(input.records && Object.keys(input.records).every((key) => ['totals', 'pages', 'queryPages'].includes(key)), 'Unknown search dataset.')
  const pull = { pages: null, queryPages: null, totals: null, extraction: {} }
  const evidence = []
  // Replay serially so every captured response has an explicit, bounded consumer.
  return Object.entries(input.records).reduce((promise, [name, file]) => promise.then(() =>
    readRetainedDataset(resolveFile(file), { totals: [], pages: ['page'], queryPages: ['query', 'page'] }[name])
      .then(({ dataset, sha256, fetched_at }) => {
        pull.extraction[name] = dataset
        pull[name] = name === 'totals' ? dataset.rows[0] ?? null : dataset.rows
        evidence.push({
          dataset: name, mode: 'retained_json_object_not_original_wire_bytes',
          original_http_status: unavailable('not_retained_by_source'), sha256, fetched_at,
        })
      })), Promise.resolve()).then(() => ({ pull, property: 'sc-domain:formy.co.il', evidence }))
}

export function generateReport(inputFile) {
  const descriptorBytes = readSource(inputFile)
  const input = JSON.parse(descriptorBytes.toString('utf8'))
  requireEvidence(input.schema_version === 1, 'Unsupported report input descriptor.')
  const resolveFile = (file) => {
    requireEvidence(typeof file === 'string' && file.length > 0, 'An explicit source file is required.')
    return path.resolve(path.dirname(inputFile), file)
  }
  const cohortBytes = readSource(resolveFile(input.cohorts_file))
  const queryBytes = readSource(resolveFile(input.cohort_queries_file))
  return loadSearch(input.gsc, resolveFile).then(({ pull, property, evidence }) => {
    const search = safeExtraction(pull, property)
    const publicPaths = loadPublicPaths()
    const report = buildRevenueOpportunityReport({
      scope: input.cohort_scope, cohorts: JSON.parse(cohortBytes.toString('utf8')),
      gsc: pull, publicPaths,
    })
    const pacific = (value) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(value)).map(({ type, value }) => [type, value]))
    const from = pacific(report.cohort_scope.signup_from)
    const to = pacific(report.cohort_scope.signup_to_exclusive)
    const date = (parts) => `${parts.year}-${parts.month}-${parts.day}`
    const midnight = (parts) => parts.hour === '00' && parts.minute === '00' && parts.second === '00'
    search.signup_window_alignment = search.scope.startDate
      ? (midnight(from) && midnight(to) && date(from) === search.scope.startDate
        && date(to) === shiftDate(search.scope.endDate, 1)
          ? 'same_pacific_dates_but_different_populations_and_event_times'
          : 'different_or_partial_windows_do_not_compare')
      : 'unavailable_without_search_scope'
    return {
      ...report,
      search,
      provenance: {
        input_descriptor_sha256: hash(descriptorBytes),
        cohort_export_sha256: hash(cohortBytes),
        cohort_query_definition_sha256: hash(queryBytes),
        public_path_inventory_sha256: hash(JSON.stringify([...publicPaths].sort())),
        search_evidence: evidence,
        operation: 'offline_only_no_database_no_credentials_no_network',
      },
    }
  })
}

export function run(argv) {
  requireEvidence(argv.length === 4 && argv[0] === '--input' && argv[2] === '--out',
    'Usage: node scripts/seo-revenue-opportunities.mjs --input private-input.json --out /private/new-report.json')
  const inputFile = path.resolve(argv[1])
  const outputFile = path.resolve(argv[3])
  const parent = realpathSync(path.dirname(outputFile))
  const relative = path.relative(repoRoot, parent)
  requireEvidence(relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative),
    'Aggregate business reports must be written outside the repository.')
  const resolvedOutput = path.join(parent, path.basename(outputFile))
  return generateReport(inputFile).then((report) => {
    writeFileSync(resolvedOutput, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx', mode: 0o600 })
    return report
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  Promise.resolve().then(() => run(process.argv.slice(2))).then(() => {
    process.stdout.write('Private landing-evidence-v1 report written. No source data was changed.\n')
  }).catch((error) => {
    // Filesystem/parser exceptions can contain private paths or source content.
    process.stderr.write(`${error instanceof OpportunityReportError ? error.message : 'Input/output or replay failure; no usable report was produced. Check the private inputs locally.'}\n`)
    process.exitCode = 1
  })
}
