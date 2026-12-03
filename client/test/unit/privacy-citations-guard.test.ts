import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ANCHORS, DOCUMENT, checkPrivacyCitations, parseCitation } from '../../../scripts/check-privacy-citations.mjs'
import { withoutCheckoutAttempt, workflowJob, workflowStep } from '../utils/workflow'

const repoRoot = resolve(__dirname, '../../..')
const baseline = checkPrivacyCitations(repoRoot)
const fixtures: string[] = []
const forms = 'api/app/Http/Controllers/Admin/Backoffice/FormController.php'
const workspaceLog = 'api/app/Http/Controllers/Audit/WorkspaceActivityLogController.php'
const privacy = 'api/app/Service/Privacy/FormPrivacyPolicy.php'
const impersonation = 'api/app/Http/Middleware/ImpersonationMiddleware.php'
const submissions = 'api/app/Jobs/Form/StoreFormSubmissionJob.php'
const wrapper = 'scripts/check-privacy-citations.sh'

afterEach(() => {
  for (const fixture of fixtures.splice(0)) rmSync(fixture, { recursive: true, force: true })
})

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'formy-privacy-citations-'))
  fixtures.push(root)
  for (const directory of ['api', 'client', 'infra', 'scripts', 'docs']) mkdirSync(join(root, directory))
  for (const path of new Set([...baseline.files, wrapper, 'scripts/check-privacy-citations.mjs'])) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    copyFileSync(join(repoRoot, path), join(root, path))
  }
  return root
}

function replace(root: string, path: string, before: string, after: string) {
  const source = readFileSync(join(root, path), 'utf8')
  expect(source, `fixture replacement not found in ${path}`).toContain(before)
  writeFileSync(join(root, path), source.replace(before, after))
}

function cite(root: string, reference: string) {
  const document = readFileSync(join(root, DOCUMENT), 'utf8')
  writeFileSync(join(root, DOCUMENT), `${document}\nEvidence: \`${reference}\`\n`)
}

function failures(root: string) {
  return checkPrivacyCitations(root).violations.join('\n')
}

function run(root: string, args: string[] = []) {
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: `${dirname(process.execPath)}:${process.env.PATH}` }
  delete env.NODE_OPTIONS
  return spawnSync('bash', [join(root, wrapper), ...args], {
    cwd: tmpdir(), env, encoding: 'utf8', timeout: 5000,
  })
}

describe('privacy evidence survives source movement without weakening the claims', () => {
  it('checks the actual repository and all registered references', () => {
    expect(baseline.violations).toEqual([])
    expect(baseline.anchors).toBe(ANCHORS.length)
    expect(baseline.citations).toBeGreaterThan(ANCHORS.length)
  })

  it('keeps the shell entry point independent of the caller working directory', () => {
    const result = run(fixture())
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain('check-privacy-citations: OK')
  })

  it('runs the check when the checkout is reached through a symlink', () => {
    const root = fixture()
    const parent = mkdtempSync(join(tmpdir(), 'formy-privacy-linked-'))
    fixtures.push(parent)
    const linked = join(parent, 'checkout')
    symlinkSync(root, linked, 'dir')
    const passing = run(linked)
    expect(passing.status, passing.stderr).toBe(0)
    expect(passing.stdout).toContain('check-privacy-citations: OK')
    rmSync(join(root, DOCUMENT))
    const failing = run(linked)
    expect(failing.status).toBe(1)
    expect(failing.stderr).toContain(DOCUMENT)
  })

  it.each([
    [forms, '<?php', '<?php\n// Unrelated imports and declarations can move the method.\n\n'],
    ['api/config/plans.php', '<?php', '<?php\n// Extra plan documentation.\n\n'],
    ['infra/terraform/variables.tf', 'variable "region"', '# An unrelated comment.\n\nvariable "region"'],
    ['infra/terraform/rds.tf', 'resource "aws_db_instance"', '# An unrelated comment.\n\nresource "aws_db_instance"'],
    ['infra/terraform/alb.tf', 'resource "aws_lb_listener" "https"', '# An unrelated comment.\n\nresource "aws_lb_listener" "https"'],
    ['.github/workflows/deploy-prod.yml', 'env:\n', '# An unrelated comment.\n\nenv:\n'],
    ['client/components/workspaces/settings/Members.vue', 'const roleOptions', '// An unrelated comment.\n\nconst roleOptions'],
  ])('accepts shifted evidence in %s', (path, before, after) => {
    const root = fixture()
    replace(root, path, before, after)
    expect(failures(root)).toBe('')
  })

  it('accepts CRLF line endings without changing the evidence', () => {
    const root = fixture()
    for (const path of new Set(ANCHORS.map(anchor => anchor.path))) {
      const source = readFileSync(join(root, path), 'utf8')
      writeFileSync(join(root, path), source.replace(/\r?\n/g, '\r\n'))
    }
    expect(failures(root)).toBe('')
  })

  it('ignores braces and comment markers inside strings when finding method boundaries', () => {
    const root = fixture()
    const declaration = 'public function index(Request $request)\n    {'
    replace(root, forms, declaration, `${declaration}\n        $example = "} /* [ //";\n        /* } */`)
    expect(failures(root)).toBe('')
  })

  it.each([
    [workspaceLog, 'index', '$workspace->hasFeature(self::FEATURE)', '$workspace->hasFeature("different_feature")'],
    [workspaceLog, 'index', "->whereIn('action', self::VISIBLE_ACTIONS)", "->whereNotIn('action', self::VISIBLE_ACTIONS)"],
    ['api/config/plans.php', 'tiers', "'activity_log' => false,", "'activity_log' => true,"],
    ['api/app/Http/Resources/Workspace/ActivityLogResource.php', 'actorPayload',
      "return ['type' => 'staff', 'name' => null];", "return ['type' => 'staff', 'name' => $this->actor_name];"],
    [privacy, 'storesRespondentIp', "&& $form->hasFeature('ip_tracking')", "|| $form->hasFeature('ip_tracking')"],
    ['api/app/Observers/Audit/FormSubmissionAuditObserver.php', 'created',
      "'without_respondent_identity' => self::withoutRespondentIdentity($submission)", "'without_respondent_identity' => false"],
    ['api/app/Service/Audit/AuditLogger.php', 'snapshot',
      "'user_agent', 'session_id'] as $field", "'user_agent'] as $field"],
    ['infra/terraform/variables.tf', 'region', 'default = "us-east-1"', 'default = "us-west-2"'],
    ['.github/workflows/deploy-prod.yml', 'env', 'AWS_REGION: us-east-1', 'AWS_REGION: us-west-2'],
    ['api/config/evidence.php', 'enabled', "env('FORMY_EVIDENCE_ENABLED', false)", "env('FORMY_EVIDENCE_ENABLED', true)"],
    ['infra/terraform/variables.tf', 'evidence_plane_role_arns', 'default     = []',
      'default     = ["arn:aws:iam::111111111111:role/formy-evidence-app-capture"]'],
    ['.github/workflows/deploy-prod.yml', 'evidence_plane', "vars.EVIDENCE_PLANE_ROLE_ARNS || '[]'",
      `vars.EVIDENCE_PLANE_ROLE_ARNS || '["arn:aws:iam::111111111111:role/formy-evidence-app-capture"]'`],
    ['.github/workflows/deploy-prod.yml', 'evidence_plane', "vars.EVIDENCE_APP_ENV || '{}'",
      `vars.EVIDENCE_APP_ENV || '{"FORMY_EVIDENCE_ENABLED":"true"}'`],
    ['infra/terraform/rds.tf', 'aws_db_instance.this', 'storage_encrypted      = true', 'storage_encrypted      = false'],
    ['infra/terraform/rds.tf', 'aws_db_instance.this', 'backup_retention_period      = 7', 'backup_retention_period      = 14'],
    ['infra/terraform/alb.tf', 'aws_lb_listener.https', 'ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"',
      'ssl_policy        = "ELBSecurityPolicy-2016-08"'],
    ['infra/terraform/alb.tf', 'aws_lb_listener.https', 'port              = 443\n  protocol          = "HTTPS"',
      'port              = 443\n  protocol          = "HTTP"'],
    ['client/components/workspaces/settings/Members.vue', 'roleOptions', "value: 'readonly'", "value: 'reader'"],
    [forms, 'index', "->withCount(['submissions as submissions_count'", "->withCount(['submissions as archived_count'"],
    ['api/app/Http/Resources/Admin/Backoffice/FormSummaryResource.php', 'toArray',
      "'submissions_count' => $submissions,", "'answers' => $this->submissions,"],
    ['api/app/Http/Controllers/Admin/ImpersonationController.php', 'impersonate',
      "AdminController::log('Impersonation started'", "AdminController::log('Unrelated event'"],
    [impersonation, 'LOG_ROUTES', "'open.forms.submissions.export',", "'open.forms.unrelated',"],
    [impersonation, 'LOG_PAYLOAD_ROUTES', 'public const LOG_PAYLOAD_ROUTES = [',
      "public const LOG_PAYLOAD_ROUTES = [\n        'open.forms.submissions.export',"],
    [submissions, 'storeSubmission',
      '$this->applySignatureEvidence($submission, $formData, $preserveCompletedSignatureEvidence);', '/* Signature evidence removed. */'],
    [submissions, 'storeSubmission', "$existingMeta['attribution'] = $this->attribution;", "$existingMeta['attribution'] = null;"],
    ['api/app/Integrations/Handlers/AbstractIntegrationHandler.php', '__construct',
      '$this->integrationData = FormPrivacyPolicy::maskIntegrationData(', '$this->integrationData = FormPrivacyPolicy::unmaskedData('],
    [privacy, 'MASKED_INTEGRATION_SETTINGS', "'include_submission_data' => false,", "'include_submission_data' => true,"],
    ['api/app/Http/Controllers/Admin/Backoffice/AuditLogController.php', '__construct',
      "$this->middleware(['auth:api', 'admin']);", "$this->middleware(['auth:api']);"],
  ])('rejects changed evidence in %s#%s (%s)', (path, name, before, after) => {
    const root = fixture()
    replace(root, path, before, after)
    expect(failures(root)).toContain(`${path}#${name}`)
  })

  it('checks later plan tiers, not only the first matching false flag', () => {
    const root = fixture()
    const path = 'api/config/plans.php'
    const source = readFileSync(join(root, path), 'utf8')
    const index = source.lastIndexOf("'activity_log' => false,")
    expect(index).toBeGreaterThan(0)
    writeFileSync(join(root, path), source.slice(0, index) + source.slice(index).replace('false', 'true'))
    expect(failures(root)).toContain(`${path}#tiers`)
  })

  it.each(['line comment', 'block comment', 'quoted string'])('does not accept evidence kept in a %s', (kind) => {
    const root = fixture()
    const path = 'api/app/Http/Controllers/Admin/ImpersonationController.php'
    const statement = "AdminController::log('Impersonation started', ["
    const decoy = kind === 'line comment' ? `// ${statement}`
      : kind === 'block comment' ? `/* ${statement} */`
        : `$example = "${statement}";`
    replace(root, path, statement, `${decoy}\n        unrelated([`)
    expect(failures(root)).toContain(`${path}#impersonate`)
  })

  it('does not fall back to other methods when the named method disappears', () => {
    const root = fixture()
    replace(root, forms, 'public function index(', 'public function renamedIndex(')
    expect(failures(root)).toContain(`${forms}#index: expected one scope, found 0`)
  })

  it('rejects duplicate scopes instead of choosing the first', () => {
    const root = fixture()
    const source = readFileSync(join(root, forms), 'utf8')
    writeFileSync(join(root, forms), `${source}\nclass AnotherController {\n    public function index() {}\n}\n`)
    expect(failures(root)).toContain('expected one scope, found 2')
  })

  it('does not resolve example declarations inside comments or strings', () => {
    const root = fixture()
    replace(root, forms, 'public function index(', 'public function renamedIndex(')
    const source = readFileSync(join(root, forms), 'utf8')
    writeFileSync(join(root, forms), `${source}\n/*\npublic function index() {}\n*/\n$example = "\npublic function index() {}\n";\n`)
    expect(failures(root)).toContain(`${forms}#index: expected one scope, found 0`)
  })

  it('rejects unterminated source rather than searching beyond a broken scope', () => {
    const root = fixture()
    writeFileSync(join(root, forms), '<?php\nclass FormController {\npublic function index() {\n')
    expect(failures(root)).toContain('source scope has no closing')
    writeFileSync(join(root, forms), "<?php\n'")
    expect(failures(root)).toContain('Unterminated quoted string')
  })
})

describe('citations and definitions fail explicitly when incomplete or malformed', () => {
  it.each(['json', 'js', 'mjs', 'md', 'mdx', 'php', 'vue', 'tf', 'yml', 'sh', 'ts'])('parses the full .%s extension', (extension) => {
    expect(parseCitation(`path/file.${extension}`)).toEqual({ path: `path/file.${extension}` })
    expect(parseCitation(`path/file.${extension}#scope`)).toEqual({ path: `path/file.${extension}`, anchor: 'scope' })
  })

  it.each([':0', ':5-4', ':-1', ':one', ':1-', ':1-2x', ':999999999999999999999', '#', '#bad#name'])('rejects malformed suffix %s', (suffix) => {
    expect(() => parseCitation(`path/file.php${suffix}`)).toThrow('Malformed citation')
  })

  it.each(['../outside.php', '/outside.php', 'api/../outside.php'])('rejects a citation escaping the checkout: %s', (path) => {
    expect(() => parseCitation(path)).toThrow('inside the repository')
  })

  it('accepts a valid final line without a trailing newline and rejects an out-of-bounds range', () => {
    const root = fixture()
    writeFileSync(join(root, 'docs/example.php'), '<?php')
    cite(root, 'docs/example.php:1-1')
    expect(failures(root)).toBe('')
    cite(root, 'docs/example.php:1-2')
    expect(failures(root)).toContain('only 1 lines long')
  })

  it('rejects unknown anchors even when the file exists', () => {
    const root = fixture()
    cite(root, `${forms}#unknown`)
    expect(failures(root)).toContain('Unknown evidence reference')
  })

  it('cannot silently drop a malformed citation from an otherwise valid document', () => {
    const root = fixture()
    cite(root, `${forms}:abc`)
    expect(failures(root)).toContain('Malformed citation')
  })

  it('requires every registered evidence reference, not merely some file citations', () => {
    const root = fixture()
    replace(root, DOCUMENT, `${forms}#index`, forms)
    expect(failures(root)).toContain(`Missing required evidence reference: ${forms}#index`)
  })

  it('rejects a document with no citations', () => {
    const root = fixture()
    writeFileSync(join(root, DOCUMENT), 'Unsupported privacy promises.\n')
    expect(failures(root)).toContain('no longer contains any file citations')
  })

  it('resolves bare filenames only when unambiguous', () => {
    const root = fixture()
    writeFileSync(join(root, 'docs/UniqueReference.php'), '<?php\n')
    cite(root, 'UniqueReference.php')
    expect(failures(root)).toBe('')
    writeFileSync(join(root, 'api/UniqueReference.php'), '<?php\n')
    expect(failures(root)).toContain('ambiguous bare filename')
  })

  it('rejects missing files and directories presented as citations', () => {
    const root = fixture()
    cite(root, 'docs/missing.php')
    expect(failures(root)).toContain('missing.php')
    mkdirSync(join(root, 'docs/missing.php'))
    expect(failures(root)).toContain('Not a source file')
  })

  it('does not follow a citation symlink out of the checkout', () => {
    const root = fixture()
    const outside = mkdtempSync(join(tmpdir(), 'formy-privacy-outside-'))
    fixtures.push(outside)
    writeFileSync(join(outside, 'example.php'), '<?php\n')
    symlinkSync(join(outside, 'example.php'), join(root, 'docs/example.php'))
    cite(root, 'docs/example.php')
    expect(failures(root)).toContain('Source path escapes the repository')
  })

  it('rejects an empty, duplicate, or vacuous evidence registry', () => {
    const root = fixture()
    expect(() => checkPrivacyCitations(root, [])).toThrow('registry is empty')
    expect(() => checkPrivacyCitations(root, [...ANCHORS, ANCHORS[0]])).toThrow('Duplicate evidence definition')
    expect(() => checkPrivacyCitations(root, [{ ...ANCHORS[0], required: [/(?:)/] }])).toThrow('Invalid or empty evidence pattern')
    expect(() => checkPrivacyCitations(root, [{ ...ANCHORS[0], claim: '' }])).toThrow('Malformed evidence definition')
  })

  it('returns a failing CLI status without a success message when a required input is missing', () => {
    const root = fixture()
    rmSync(join(root, DOCUMENT))
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(DOCUMENT)
    expect(result.stdout).not.toContain('OK')
  })

  it('rejects CLI arguments instead of checking a different tree or silently ignoring them', () => {
    const result = run(fixture(), ['--skip-checks'])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('takes no arguments')
  })
})

describe('absolute privacy disclosures retain their negative checks', () => {
  it.each([
    ['infra/exec.tf', 'enable_execute_command = true\n', 'ECS Exec'],
    ['infra/region.tfvars', 'region = "eu-west-1"\n', 'eu-west-1'],
    ['infra/region.tfvars', 'region = "us-west-2"\n', 'us-west-2'],
    ['infra/waf.tf', 'resource "aws_wafv2_web_acl" "this" {}\n', 'WAF'],
    ['infra/waf.tf', 'resource "aws_waf_web_acl" "this" {}\n', 'WAF'],
    ['infra/terraform/israel.tf', 'provider "aws" { region = "il-central-1" }\n', 'il-central-1'],
    ['infra/evidence-plane/replica.tf', 'provider "aws" { region = "eu-west-1" }\n', 'eu-west-1'],
    ['docs/signed-dpa.md', '# Signed data processing agreement\n', 'DPA'],
    ['docs/data-processing-agreement.md', '# Data processing agreement\n', 'DPA'],
  ])('detects new evidence in %s (%s)', (path, content, message) => {
    const root = fixture()
    writeFileSync(join(root, path), content)
    expect(failures(root)).toContain(message)
  })

  it('allows the disclosed Israeli region and WAF only inside the separate evidence-plane stack', () => {
    const root = fixture()
    writeFileSync(join(root, 'infra/evidence-plane/extra.tf'),
      'provider "aws" { region = "il-central-1" }\nresource "aws_wafv2_web_acl" "extra" {}\n')
    expect(failures(root)).toBe('')
    writeFileSync(join(root, 'infra/terraform/waf.tf'), 'resource "aws_wafv2_web_acl" "app" {}\n')
    expect(failures(root)).toContain('infra/terraform/waf.tf provisions a WAF')
  })

  it.each(['libsodium-wrappers', 'tweetnacl', 'sodium-plus', 'openpgp'])('detects a new %s dependency', (name) => {
    const root = fixture()
    const path = join(root, 'client/package.json')
    const manifest = JSON.parse(readFileSync(path, 'utf8'))
    manifest.dependencies[name] = '*'
    writeFileSync(path, JSON.stringify(manifest))
    expect(failures(root)).toContain('client-side encryption library')
  })

  it('does not suppress a missing infrastructure tree as if the negative checks passed', () => {
    const root = fixture()
    rmSync(join(root, 'infra'), { recursive: true })
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('infra')
    expect(result.stdout).not.toContain('OK')
  })
})

describe('both privacy CI paths provision the standalone checker runtime', () => {
  const ci = readFileSync(join(repoRoot, '.github/workflows/formy-ci.yml'), 'utf8')
  const deploy = readFileSync(join(repoRoot, '.github/workflows/deploy-prod.yml'), 'utf8')
  const guardrails = workflowJob(ci, 'guardrails')
  const claims = workflowJob(deploy, 'claims-guard')

  it.each([['regular CI', guardrails], ['docs-only main pushes', claims]])('sets up Node before checking %s', (_, job) => {
    expect(workflowStep(job, 'Set up Node')).toMatch(/uses: actions\/setup-node@[0-9a-f]{40} # v7\./)
    expect(workflowStep(job, 'Set up Node')).toContain('node-version-file: client/.nvmrc')
    expect(job.indexOf('      - name: Set up Node')).toBeLessThan(job.indexOf(`      - name: check-privacy-citations.sh`))
    expect(workflowStep(job, 'check-privacy-citations.sh')).toContain(`run: bash ${wrapper}`)
    expect(withoutCheckoutAttempt(job)).not.toContain('continue-on-error:')
    expect(job).not.toContain('npm ci')
  })

  it('runs the claim guards on every main push, in cloud CI or beside a local preflight', () => {
    expect(claims).toContain("if: needs.changes.outputs.deploy == 'false' || needs.changes.outputs.cloud_ci == 'false'")
    expect(workflowJob(deploy, 'ci')).toContain("if: needs.changes.outputs.deploy == 'true' && needs.changes.outputs.cloud_ci == 'true'")
    expect(workflowJob(deploy, 'ci')).toContain('uses: ./.github/workflows/formy-ci.yml')
  })
})
