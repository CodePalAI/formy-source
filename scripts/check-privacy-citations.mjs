#!/usr/bin/env node
import { readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { basename, isAbsolute, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

export const DOCUMENT = 'docs/security/respondent-data-privacy.md'
const ROOT = fileURLToPath(new URL('../', import.meta.url))
const SEARCH_ROOTS = ['api', 'client', 'infra', 'scripts', 'docs']
const EXCLUDED_DIRS = new Set(['.git', 'node_modules', 'vendor', '.nuxt', '.output', '.terraform'])
// The separate Israeli evidence plane is the only stack that may name a second
// region or provision a WAF. The document discloses it, and the evidence-plane
// references below fail as soon as the application is connected to it by default.
const EVIDENCE_PLANE_DIR = 'infra/evidence-plane/'
const EVIDENCE_PLANE_REGION = 'il-central-1'

function block(path, name, start, claim, required, forbidden = []) {
  return { path, name, scope: { kind: 'block', start }, claim, required, forbidden }
}

function method(path, name, claim, required, forbidden = []) {
  const anchor = block(path, name, new RegExp(
    `^[ \\t]*(?:final\\s+)?(?:public|protected|private)\\s+(?:static\\s+)?function\\s+${name}\\s*\\([^{};]*\\)\\s*(?::\\s*[\\w\\\\|?&]+)?\\s*\\{`, 'm',
  ), claim, required, forbidden)
  anchor.scope.structural = true
  return anchor
}

function constant(path, name, claim, required, forbidden = []) {
  return block(path, name, new RegExp(
    `^[ \\t]*(?:public|protected|private)\\s+const\\s+${name}\\s*=\\s*\\[`, 'm',
  ), claim, required, forbidden)
}

// References name real methods, constants or configuration blocks, not source
// offsets. Every registered reference must also appear in the document.
export const ANCHORS = [
  method('api/app/Http/Controllers/Audit/WorkspaceActivityLogController.php', 'index',
    'The customer activity log requires the feature and filters to an action allowlist in SQL', [
      /abort_unless\(\s*\$workspace->hasFeature\(self::FEATURE\)\s*,\s*403\s*,/,
      /->whereIn\(\s*'action'\s*,\s*self::VISIBLE_ACTIONS\s*\)/,
    ]),
  block('api/config/plans.php', 'tiers', /^[ \t]*'tiers'\s*=>\s*\[/m,
    'No plan tier grants the activity log during rollout, so the account flag is the only way in',
    [/'activity_log'\s*=>\s*false\s*,/],
    [/'activity_log'\s*=>\s*(?!false\b)\S/]),
  method('api/app/Http/Resources/Workspace/ActivityLogResource.php', 'actorPayload',
    'Staff activity is reported to the customer as a role, never as a named employee', [
      /if\s*\(\$this->actor_role\s*!==\s*null\s*\|\|\s*\$this->impersonator_id\s*!==\s*null\)\s*\{\s*return\s*\['type'\s*=>\s*'staff',\s*'name'\s*=>\s*null\]\s*;/,
    ]),
  method('api/app/Service/Privacy/FormPrivacyPolicy.php', 'storesRespondentIp',
    'Whether a form may keep the respondent IP is decided by both the form setting and plan gate', [
      /return\s*\(bool\)\s*\$form->enable_ip_tracking\s*&&\s*\$form->hasFeature\('ip_tracking'\)\s*;/,
    ]),
  method('api/app/Observers/Audit/FormSubmissionAuditObserver.php', 'created',
    'The audit trail drops respondent identity on forms that may not keep the IP', [
      /'without_respondent_identity'\s*=>\s*self::withoutRespondentIdentity\(\$submission\)/,
    ]),
  method('api/app/Service/Audit/AuditLogger.php', 'snapshot',
    'Suppressing respondent identity removes the session correlation key too', [
      /if\s*\(!empty\(\$options\['without_respondent_identity'\]\)\)\s*\{\s*foreach\s*\(\['ip',\s*'country',\s*'device',\s*'browser',\s*'platform',\s*'user_agent',\s*'session_id'\]\s*as\s*\$field\)\s*\{\s*\$attributes\[\$field\]\s*=\s*null\s*;/,
    ]),
  method('api/app/Service/Audit/AuditLogger.php', 'resolveActor',
    'Inside a respondent request the audit trail takes no actor from the sign-in token', [
      /if\s*\(RespondentRequest::active\(\)\)\s*\{\s*return\s+null\s*;\s*\}/,
    ]),
  method('api/app/Jobs/Form/StoreFormSubmissionJob.php', 'handle',
    'A respondent\'s answer is stored inside the respondent scope; only owner writes keep their actor', [
      /if\s*\(\$this->ownerActor\s*===\s*null\)\s*\{\s*RespondentRequest::run\(fn\s*\(\)\s*=>\s*\$this->process\(\)\)\s*;\s*return\s*;\s*\}/,
    ]),
  method('api/app/Http/Controllers/Forms/PublicFormController.php', 'view',
    'A protected questionnaire\'s view is a bare count; elsewhere the country is looked up only where the form may keep the IP', [
      /\$meta\s*=\s*FormPrivacyPolicy::isProtected\(\$form\)\s*\?\s*null\s*:\s*\(new\s+UserAgentHelper\(\$request\)\)->getMetadata\(FormPrivacyPolicy::storesRespondentIp\(\$form\)\)\s*;/,
      /\$form->views\(\)->create\(\['meta'\s*=>\s*\$meta\]\)\s*;/,
    ]),
  method('api/app/Service/Forms/Analytics/UserAgentHelper.php', 'getMetadata',
    'View metadata keeps no IP, plain or hashed, and a country only when the caller asks for one', [
      /if\s*\(\$withCountry\)\s*\{\s*\$metadata\['country'\]\s*=/,
    ],
    [/'ip'\s*=>/, /\bhash\s*\(/, /->ip\s*\(/]),
  block('infra/terraform/variables.tf', 'region', /^variable\s+"region"\s*\{/m,
    'Answers are stored in AWS us-east-1, in the United States', [
      /^[ \t]*default\s*=\s*"us-east-1"[ \t]*$/m,
    ]),
  {
    path: '.github/workflows/deploy-prod.yml', name: 'env', scope: { kind: 'yaml', key: 'env' },
    claim: 'Production deploys to us-east-1 and nowhere else',
    required: [/^[ \t]+AWS_REGION:[ \t]*us-east-1[ \t]*$/m], forbidden: [],
  },
  block('api/config/evidence.php', 'enabled', /^return\s*\[/m,
    'Protected signing evidence is off unless FORMY_EVIDENCE_ENABLED is set', [
      /^[ \t]*'enabled'\s*=>\s*\(bool\)\s*env\('FORMY_EVIDENCE_ENABLED',\s*false\)\s*,/m,
    ]),
  block('infra/terraform/variables.tf', 'evidence_plane_role_arns', /^variable\s+"evidence_plane_role_arns"\s*\{/m,
    'By default the application has no permission to call the Israeli evidence plane', [
      /^[ \t]*default\s*=\s*\[\][ \t]*$/m,
    ]),
  {
    path: '.github/workflows/deploy-prod.yml', name: 'evidence_plane', scope: { kind: 'yaml', key: 'env' },
    claim: 'Production connects to the evidence plane only through repository variables that are empty by default',
    required: [
      /^[ \t]+TF_VAR_evidence_plane_role_arns:[ \t]*\$\{\{\s*vars\.EVIDENCE_PLANE_ROLE_ARNS\s*\|\|\s*'\[\]'\s*\}\}[ \t]*$/m,
      /^[ \t]+TF_VAR_evidence_env:[ \t]*\$\{\{\s*vars\.EVIDENCE_APP_ENV\s*\|\|\s*'\{\}'\s*\}\}[ \t]*$/m,
    ],
    forbidden: [],
  },
  block('infra/terraform/rds.tf', 'aws_db_instance.this', /^resource\s+"aws_db_instance"\s+"this"\s*\{/m,
    'The database is encrypted at rest and backups are kept for seven days', [
      /^[ \t]*storage_encrypted\s*=\s*true[ \t]*$/m,
      /^[ \t]*backup_retention_period\s*=\s*7[ \t]*$/m,
    ]),
  block('infra/terraform/alb.tf', 'aws_lb_listener.https', /^resource\s+"aws_lb_listener"\s+"https"\s*\{/m,
    'Browsers reach Formy over HTTPS on 443, with TLS 1.2 and 1.3 only', [
      /^[ \t]*port\s*=\s*443[ \t]*$/m,
      /^[ \t]*protocol\s*=\s*"HTTPS"[ \t]*$/m,
      /^[ \t]*ssl_policy\s*=\s*"ELBSecurityPolicy-TLS13-1-2-2021-06"[ \t]*$/m,
    ]),
  block('client/components/workspaces/settings/Members.vue', 'roleOptions',
    /\bconst\s+roleOptions\s*=\s*computed\(\s*\(\)\s*=>\s*\[/,
    'Workspace access is by role: admin, user, readonly', [
      /value:\s*'admin'\s*}/, /value:\s*'user'\s*}/, /value:\s*'readonly'\s*}/,
    ]),
  method('api/app/Http/Controllers/Admin/Backoffice/FormController.php', 'index',
    'The backoffice forms list selects completed-submission counts and returns a summary resource', [
      /->withCount\(\[\s*'submissions as submissions_count'\s*=>\s*fn\s*\(\$submissions\)\s*=>\s*\$submissions\s*->where\('status',\s*FormSubmission::STATUS_COMPLETED\)\s*\]\)/,
      /FormSummaryResource::collection\(\$paginator\)/,
    ]),
  method('api/app/Http/Resources/Admin/Backoffice/FormSummaryResource.php', 'toArray',
    'The backoffice form summary exposes submission counts, not answer content',
    [/'submissions_count'\s*=>\s*\$submissions\s*,/],
    [/'(?:data|answers|submissions)'\s*=>/, /\$this->submissions\b/]),
  method('api/app/Http/Controllers/Admin/ImpersonationController.php', 'impersonate',
    'Support signing into an account is written to the admin audit log', [
      /AdminController::log\('Impersonation started',\s*\[/,
    ]),
  constant('api/app/Http/Middleware/ImpersonationMiddleware.php', 'LOG_ROUTES',
    'Support reading or exporting answers under impersonation is logged', [
      /'forms\.fetchSubmission'\s*,/, /'open\.forms\.submissions\.index'\s*,/,
      /'open\.forms\.submissions\.file'\s*,/, /'open\.forms\.submissions\.export'\s*,/,
      /'open\.forms\.pdf-templates\.download'\s*,/,
    ]),
  constant('api/app/Http/Middleware/ImpersonationMiddleware.php', 'LOG_PAYLOAD_ROUTES',
    'Only form-write routes record a request body, so answers never enter the log', [
      /^\[\s*'open\.forms\.store',\s*'open\.forms\.update',\s*'open\.forms\.duplicate',\s*'open\.forms\.regenerate-link',?\s*\]$/,
    ]),
  method('api/app/Jobs/Form/StoreFormSubmissionJob.php', 'storeSubmission',
    'Signature evidence and first-touch attribution are stored independently of the dashboard IP toggle', [
      /\$this->applySignatureEvidence\(\$submission,\s*\$formData,\s*\$preserveCompletedSignatureEvidence\)\s*;/,
      /if\s*\(FormPrivacyPolicy::storesRespondentIp\(\$this->form\)\s*&&\s*\$this->submitterIp\)\s*\{/,
      /if\s*\(\s*!empty\(\$this->attribution\)\s*&&\s*empty\(\$existingMeta\['attribution'\]\)\s*&&\s*!\$wasCompletedBeforeThisRequest\s*\)\s*\{\s*\$existingMeta\['attribution'\]\s*=\s*\$this->attribution\s*;/,
    ]),
  method('api/app/Integrations/Handlers/AbstractIntegrationHandler.php', '__construct',
    'Every integration handler resolves its settings through the privacy mask', [
      /\$this->integrationData\s*=\s*FormPrivacyPolicy::maskIntegrationData\(\s*\$this->form,\s*\$formIntegration->data\s*\)\s*;/,
    ]),
  constant('api/app/Service/Privacy/FormPrivacyPolicy.php', 'MASKED_INTEGRATION_SETTINGS',
    'The protected preset neutralises notification content, not the data pipes', [
      /'include_submission_data'\s*=>\s*false\s*,/,
      /'include_hidden_fields_submission_data'\s*=>\s*false\s*,/,
      /'attach_pdf'\s*=>\s*false\s*,/,
    ]),
  method('api/app/Http/Controllers/Admin/Backoffice/AuditLogController.php', '__construct',
    'The admin audit log is staff-only, so a customer cannot review or export it', [
      /\$this->middleware\(\s*\[\s*'auth:api',\s*'admin'\s*\]\s*\)\s*;/,
    ]),
]

function matches(pattern, text) {
  return [...text.matchAll(new RegExp(pattern.source, `${pattern.flags}g`))]
}

function validateRegistry(anchors) {
  if (!Array.isArray(anchors) || anchors.length === 0) throw new Error('The evidence registry is empty.')
  const keys = new Set()
  for (const anchor of anchors) {
    const key = `${anchor.path}#${anchor.name}`
    const citation = parseCitation(key)
    if (!citation?.anchor || !anchor.path.includes('/') || !anchor.claim?.trim()) {
      throw new Error(`Malformed evidence definition: ${key}`)
    }
    if (keys.has(key)) throw new Error(`Duplicate evidence definition: ${key}`)
    keys.add(key)
    if (!['block', 'yaml'].includes(anchor.scope?.kind)
      || (anchor.scope.kind === 'yaml' && !/^[a-zA-Z_][\w-]*$/.test(anchor.scope.key ?? ''))
      || !Array.isArray(anchor.required) || anchor.required.length === 0
      || !Array.isArray(anchor.forbidden)) {
      throw new Error(`Malformed evidence definition: ${key}`)
    }
    const patterns = [...anchor.required, ...anchor.forbidden]
    if (anchor.scope.kind === 'block') patterns.push(anchor.scope.start)
    for (const pattern of patterns) {
      if (!(pattern instanceof RegExp) || pattern.global || pattern.sticky || pattern.test('')) {
        throw new Error(`Invalid or empty evidence pattern for ${key}`)
      }
    }
  }
}

export function parseCitation(value) {
  const match = /^([a-zA-Z0-9_./-]+\.(?:json|php|vue|m?js|ts|tf|yml|mdx?|sh))(.*)$/.exec(value)
  if (!match) return null
  const [, path, suffix] = match
  if (isAbsolute(path) || path.split('/').some(part => !part || part === '.' || part === '..')) {
    throw new Error(`Citation must stay inside the repository: ${value}`)
  }
  if (!suffix) return { path }
  if (/^#[a-zA-Z_][\w.-]*$/.test(suffix)) return { path, anchor: suffix.slice(1) }
  if (/^:\d+(?:-\d+)?$/.test(suffix)) {
    const [start, end = start] = suffix.slice(1).split('-').map(Number)
    if (Number.isSafeInteger(start) && Number.isSafeInteger(end) && start > 0 && end >= start) {
      return { path, start, end }
    }
  }
  throw new Error(`Malformed citation: ${value}`)
}

const blank = text => text.replace(/[^\r\n]/g, ' ')

// Keep source offsets while removing comments. A second view also masks quoted
// strings, so their braces or example declarations cannot delimit a code scope.
function sourceViews(source, path) {
  let input = source
  if (path.endsWith('.vue')) {
    const scripts = matches(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/, source)
    input = blank(source)
    for (const script of scripts) {
      const start = script.index + script[0].indexOf('>') + 1
      input = input.slice(0, start) + script[1] + input.slice(start + script[1].length)
    }
  }
  const code = input.split('')
  const structure = input.split('')
  const yaml = path.endsWith('.yml')
  const hashComments = yaml || /\.(?:php|tf|tfvars)$/.test(path)
  const mask = (start, end, comment) => {
    for (let i = start; i < end; i++) {
      if (input[i] !== '\n' && input[i] !== '\r') {
        structure[i] = ' '
        if (comment) code[i] = ' '
      }
    }
  }
  for (let i = 0; i < input.length;) {
    const char = input[i]
    if (char === '"' || char === "'" || char === '`') {
      let end = i + 1
      let closed = false
      while (end < input.length) {
        if (input[end] === '\\') { end += 2; continue }
        if (input[end++] === char) { closed = true; break }
      }
      if (!closed) {
        throw new Error(`Unterminated quoted string in ${path}`)
      }
      mask(i, end, false)
      i = end
    } else if ((!yaml && input.startsWith('//', i))
      || (hashComments && char === '#' && !input.startsWith('#[', i))) {
      const newline = input.indexOf('\n', i)
      const end = newline < 0 ? input.length : newline
      mask(i, end, true)
      i = end
    } else if (!yaml && input.startsWith('/*', i)) {
      const close = input.indexOf('*/', i + 2)
      if (close < 0) throw new Error(`Unterminated block comment in ${path}`)
      mask(i, close + 2, true)
      i = close + 2
    } else {
      i++
    }
  }
  return { code: code.join(''), structure: structure.join('') }
}

function sourceScope(source, anchor) {
  source = source.replace(/\r\n/g, '\n')
  const key = `${anchor.path}#${anchor.name}`
  let start
  let end
  let views
  if (anchor.scope.kind === 'yaml') {
    const candidates = matches(new RegExp(`^${anchor.scope.key}:[ \\t]*(?:#.*)?$`, 'm'), source)
    if (candidates.length !== 1) throw new Error(`${key}: expected one scope, found ${candidates.length}.`)
    start = candidates[0].index
    const after = start + candidates[0][0].length
    const next = /^[^\s#]/m.exec(source.slice(after))
    end = next ? after + next.index : source.length
    views = sourceViews(source.slice(start, end), anchor.path)
  } else {
    const all = sourceViews(source, anchor.path)
    const candidates = matches(anchor.scope.start, anchor.scope.structural ? all.structure : all.code)
      .filter(match => ['[', '{'].includes(all.structure[match.index + match[0].length - 1]))
    if (candidates.length !== 1) throw new Error(`${key}: expected one scope, found ${candidates.length}.`)
    start = candidates[0].index + candidates[0][0].length - 1
    const open = all.structure[start]
    const close = open === '[' ? ']' : '}'
    let depth = 1
    for (end = start + 1; end < all.structure.length && depth > 0; end++) {
      if (all.structure[end] === open) depth++
      if (all.structure[end] === close) depth--
    }
    if (depth !== 0) throw new Error(`${key}: the source scope has no closing ${close}.`)
    views = { code: all.code.slice(start, end), structure: all.structure.slice(start, end) }
  }
  return {
    ...views,
    location: `${anchor.path}:${source.slice(0, start).split('\n').length}-${source.slice(0, end).split('\n').length}`,
  }
}

function hasEvidence(pattern, scope) {
  return matches(pattern, scope.code).some(match =>
    /\S/.test(scope.structure.slice(match.index, match.index + match[0].length)))
}

export function checkPrivacyCitations(root = ROOT, anchors = ANCHORS) {
  validateRegistry(anchors)
  root = realpathSync(root)
  const violations = []
  const contents = new Map()
  const trees = new Map()
  const read = path => {
    if (contents.has(path)) return contents.get(path)
    const target = realpathSync(join(root, path))
    const resolved = relative(root, target)
    if (isAbsolute(resolved) || resolved === '..' || resolved.startsWith('../')) {
      throw new Error(`Source path escapes the repository: ${path}`)
    }
    if (!statSync(target).isFile()) throw new Error(`Not a source file: ${path}`)
    const content = readFileSync(target, 'utf8')
    contents.set(path, content)
    return content
  }
  const walk = directory => {
    if (trees.has(directory)) return trees.get(directory)
    const files = []
    for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
      const path = `${directory}/${entry.name}`
      if (entry.isDirectory() && !EXCLUDED_DIRS.has(entry.name)) files.push(...walk(path))
      else if (entry.isFile() || entry.isSymbolicLink()) files.push(path)
    }
    files.sort()
    trees.set(directory, files)
    return files
  }
  const resolvePath = path => {
    if (path.includes('/')) { read(path); return path }
    try {
      read(path)
      return path
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    const found = SEARCH_ROOTS.flatMap(walk).filter(file => basename(file) === path)
    if (found.length !== 1) {
      throw new Error(`${path}: ${found.length ? 'ambiguous bare filename; cite a full path' : 'cited file does not exist'}.`)
    }
    read(found[0])
    return found[0]
  }

  const document = read(DOCUMENT)
  const registered = new Set(anchors.map(anchor => `${anchor.path}#${anchor.name}`))
  const cited = new Set()
  const citations = new Set()
  for (const [, value] of document.matchAll(/`([^`\r\n]+)`/g)) {
    try {
      const citation = parseCitation(value)
      if (!citation) continue
      citations.add(value)
      const path = resolvePath(citation.path)
      if (citation.anchor) {
        const key = `${path}#${citation.anchor}`
        if (!registered.has(key)) throw new Error(`Unknown evidence reference: ${value}`)
        cited.add(key)
      } else if (citation.end !== undefined) {
        const source = read(path)
        const total = source ? source.split('\n').length - Number(source.endsWith('\n')) : 0
        if (citation.end > total) throw new Error(`${value}: ${path} is only ${total} lines long.`)
      }
    } catch (error) {
      violations.push(`${DOCUMENT}: ${error.message}`)
    }
  }
  if (citations.size === 0) violations.push(`${DOCUMENT} no longer contains any file citations.`)

  for (const anchor of anchors) {
    const key = `${anchor.path}#${anchor.name}`
    if (!cited.has(key)) violations.push(`Missing required evidence reference: ${key}\nClaim: ${anchor.claim}`)
    try {
      const scope = sourceScope(read(anchor.path), anchor)
      for (const pattern of anchor.required) {
        if (!hasEvidence(pattern, scope)) {
          violations.push(`${key} (${scope.location}): required evidence no longer matches ${pattern}.\nClaim: ${anchor.claim}`)
        }
      }
      for (const pattern of anchor.forbidden) {
        if (hasEvidence(pattern, scope)) {
          violations.push(`${key} (${scope.location}): forbidden evidence matches ${pattern}.\nClaim: ${anchor.claim}`)
        }
      }
    } catch (error) {
      violations.push(`${key}: ${error.message}\nClaim: ${anchor.claim}`)
    }
  }

  for (const path of walk('infra')) {
    const source = read(path)
    if (source.includes('enable_execute_command')) {
      violations.push(`${path} references ECS Exec; the document says production has no shell.`)
    }
    if (/\.(?:tf|tfvars)$/.test(path)) {
      const regions = source.match(/\b(?:af|ap|ca|eu|il|me|mx|sa|us)(?:-gov)?-(?:central|west|east|north|south|northeast|southeast)-\d+\b/g) ?? []
      const evidencePlane = path.startsWith(EVIDENCE_PLANE_DIR)
      for (const region of new Set(regions.filter(region => region !== 'us-east-1'))) {
        if (evidencePlane && region === EVIDENCE_PLANE_REGION) continue
        violations.push(`${path} references ${region}; the document promises a single region, us-east-1.`)
      }
      if (!evidencePlane && /aws_waf(?:v2|regional)?_/.test(source)) {
        violations.push(`${path} provisions a WAF; remove the obsolete "no WAF" disclosure after re-verifying it.`)
      }
    }
  }
  const packageJson = read('client/package.json')
  JSON.parse(packageJson)
  if (/"(libsodium[a-z-]*|tweetnacl[a-z-]*|sodium-plus|openpgp)"\s*:/.test(packageJson)) {
    violations.push('client/package.json includes a client-side encryption library; re-verify the no end-to-end encryption claim.')
  }
  for (const path of walk('docs')) {
    if (/dpa|data-processing-agreement/i.test(basename(path))) {
      violations.push(`${path} may be a DPA; the document says no signed DPA exists in the repository.`)
    }
  }
  return { violations, citations: citations.size, anchors: anchors.length, files: [...contents.keys()] }
}

// A symlinked checkout (including macOS /var) must not silently skip the CLI.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    if (process.argv.length !== 2) throw new Error('This check takes no arguments; run it from the intended checkout.')
    const result = checkPrivacyCitations()
    if (result.violations.length) {
      console.error('check-privacy-citations: FAIL - the privacy document no longer matches its evidence:\n')
      console.error(result.violations.join('\n\n'))
      console.error(`\nRe-verify each claim against the source before updating ${DOCUMENT} or its evidence definitions.`)
      process.exitCode = 1
    } else {
      console.log(`check-privacy-citations: OK - ${result.citations} citations resolve, ${result.anchors} scoped evidence references match.`)
    }
  } catch (error) {
    console.error(`check-privacy-citations: FAIL - ${error.message}`)
    process.exitCode = 1
  }
}
