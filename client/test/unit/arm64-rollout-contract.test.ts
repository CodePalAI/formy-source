import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

// ARM64 (Graviton): every service runs on ARM64 and the images are built for
// linux/arm64 only. The image builds and the task definitions still switch
// independently, and the terraform job refuses to apply a task definition
// whose image lacks its architecture. See "ARM64 / Graviton" in
// infra/README.md.

const repoRoot = resolve(__dirname, '../../..')
const workflow = readFileSync(join(repoRoot, '.github/workflows/deploy-prod.yml'), 'utf8')
const guardScript = join(repoRoot, 'scripts/ci/check-image-architectures.sh')
const terraformDir = join(repoRoot, 'infra/terraform')
const registry = '123456789012.dkr.ecr.us-east-1.amazonaws.com'

function job(name: string) {
  const body = workflow.split(`\n  ${name}:\n`)[1]
  if (!body) throw new Error(`Missing job ${name}`)
  return body.split(/\n {2}[a-z][a-z0-9-]*:\n/)[0]
}

function step(jobBody: string, name: string) {
  const body = jobBody.split(`      - name: ${name}\n`)[1]
  if (!body) throw new Error(`Missing step ${name}`)
  return body.split(/\n {6}- /)[0]
}

function index(platforms: string[]) {
  return JSON.stringify({
    mediaType: 'application/vnd.oci.image.index.v1+json',
    manifests: [
      ...platforms.map(platform => ({ platform: { os: 'linux', architecture: platform } })),
      { platform: { os: 'unknown', architecture: 'unknown' }, annotations: { 'vnd.docker.reference.type': 'attestation-manifest' } },
    ],
  })
}

let sandbox: string

beforeEach(() => {
  sandbox = mkdtempSync(join(tmpdir(), 'formy-arch-guard-'))
  // Fake aws: answers `ecr batch-get-image` from FAKE_ECR ("<repo>@<tag>" ->
  // manifest string, or "__error__" to fail the call) and logs every call.
  writeFileSync(join(sandbox, 'aws'), `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$FAKE_AWS_LOG"
[ "$1 $2" = "ecr batch-get-image" ] || exit 98
repo=
id=
while [ "$#" -gt 0 ]; do
  case "$1" in
    --repository-name) repo="$2"; shift ;;
    --image-ids) id="$2"; shift ;;
  esac
  shift
done
answer="$(jq -r --arg k "$repo@\${id#*=}" '.[$k] // "None"' <<<"$FAKE_ECR")"
[ "$answer" = "__error__" ] && exit 255
printf '%s\\n' "$answer"
`)
  chmodSync(join(sandbox, 'aws'), 0o755)
})

afterEach(() => rmSync(sandbox, { recursive: true, force: true }))

function runGuard(summary: unknown, ecr: Record<string, string>, env: Record<string, string> = {}) {
  const log = join(sandbox, 'aws.log')
  writeFileSync(log, '')
  const result = spawnSync('bash', [guardScript], {
    encoding: 'utf8',
    input: typeof summary === 'string' ? summary : JSON.stringify(summary),
    timeout: 10000,
    env: {
      ...process.env,
      PATH: `${sandbox}:${process.env.PATH}`,
      FAKE_AWS_LOG: log,
      FAKE_ECR: JSON.stringify(ecr),
      ECR_REGISTRY: registry,
      IMAGE_TAG: 'abc123',
      IMAGE_PLATFORMS: 'linux/amd64',
      ...env,
    },
  })
  return { ...result, calls: readFileSync(log, 'utf8').split('\n').filter(Boolean) }
}

const x86 = (name: string, repo: string) => ({ name, arch: 'X86_64', images: [`${registry}/${repo}:abc123`] })
const arm = (name: string, repo: string) => ({ name, arch: 'ARM64', images: [`${registry}/${repo}:abc123`] })

describe('images are built for linux/arm64 only unless FORMY_IMAGE_PLATFORMS says otherwise', () => {
  it('defaults both switches to the arm64-only deploy', () => {
    expect(workflow).toContain("  IMAGE_PLATFORMS: ${{ vars.FORMY_IMAGE_PLATFORMS || 'linux/arm64' }}\n")
    expect(workflow).toContain("  TF_VAR_arm64_services: ${{ vars.FORMY_ARM64_SERVICES != 'none' && (vars.FORMY_ARM64_SERVICES || 'api,client,queue,scheduler,docs,queue_documents') || '' }}\n")
  })

  it('lets FORMY_ARM64_SERVICES name the ARM64 services, or none of them', () => {
    const expression = workflow.match(/^ {2}TF_VAR_arm64_services: \$\{\{ (.+) \}\}$/m)?.[1]
    expect(expression).toBeDefined()
    // An unset repo variable reads as ''; `&&` and `||` return operands as in JavaScript.
    const services = (variable: string) =>
      new Function(`return (${expression!.replaceAll('vars.FORMY_ARM64_SERVICES', JSON.stringify(variable))})`)()
    expect(services('')).toBe('api,client,queue,scheduler,docs,queue_documents')
    expect(services('api,client,queue')).toBe('api,client,queue')
    expect(services('none')).toBe('')
  })

  it('feeds every build attempt the same platform list', () => {
    const platforms = [...workflow.matchAll(/^ {10}platforms: (.*)$/gm)].map(match => match[1])
    expect(platforms.filter(value => value === '${{ env.IMAGE_PLATFORMS }}')).toHaveLength(9)
    // QEMU emulates whichever architecture the runner lacks.
    expect(platforms.filter(value => value !== '${{ env.IMAGE_PLATFORMS }}')).toEqual(Array(3).fill("${{ runner.arch == 'ARM64' && 'amd64' || 'arm64' }}"))
    expect(workflow.match(/uses: docker\/build-push-action@[0-9a-f]{40} # v7\./g)).toHaveLength(9)
    // The client's dependency-layer warm-up builds the same platforms as the image it feeds.
    expect(step(job('build-client'), 'Warm the client dependency layers')).toContain('platforms: ${{ env.IMAGE_PLATFORMS }}')
  })

  it('installs QEMU before buildx whenever a platform the runner lacks is requested, and keeps the longer timeouts on the default', () => {
    for (const name of ['build-client', 'build-api', 'build-docs']) {
      const body = job(name)
      const qemu = body.search(/uses: docker\/setup-qemu-action@[0-9a-f]{40} # v4\./)
      expect(qemu).toBeGreaterThan(0)
      expect(qemu).toBeLessThan(body.search(/uses: docker\/setup-buildx-action@[0-9a-f]{40} # v4\./))
      expect(step(body, 'Set up QEMU for cross-platform image builds')).toContain("(runner.arch != 'ARM64' && contains(env.IMAGE_PLATFORMS, 'linux/arm64')) || (runner.arch == 'ARM64' && contains(env.IMAGE_PLATFORMS, 'linux/amd64'))")
    }
    for (const name of ['build-client', 'build-api']) {
      // Job-level timeouts cannot read `env`, so they repeat the default.
      expect(job(name)).toMatch(/timeout-minutes: \$\{\{ contains\(vars\.FORMY_IMAGE_PLATFORMS \|\| 'linux\/arm64', 'linux\/arm64'\) && \d+ \|\| (45|30) \}\}/)
    }
  })

  it('bounds both docs engine build attempts inside the job, so a slow build cannot hold up the release', () => {
    const body = job('build-docs')
    const jobTimeout = Number(body.match(/^ {4}timeout-minutes: (\d+)$/m)?.[1])
    const attempts = ['Build & push docs engine', 'Build & push docs engine (retry)'].map(name => step(body, name))
    for (const attempt of attempts) {
      expect(attempt).toContain('continue-on-error: true')
      expect(attempt).toContain('platforms: ${{ env.IMAGE_PLATFORMS }}')
    }
    const stepTimeouts = attempts.map(attempt => Number(attempt.match(/^ {8}timeout-minutes: (\d+)$/m)?.[1]))
    expect(stepTimeouts.every(minutes => minutes > 0)).toBe(true)
    expect(stepTimeouts.reduce((total, minutes) => total + minutes, 0)).toBeLessThan(jobTimeout - 5)
  })

  it('takes the public tree from a platform the build produced, and never pulls the client image', () => {
    const client = job('build-client')
    const extract = step(client, 'Extract the public asset tree')
    expect(extract).toContain('platforms="${IMAGE_PLATFORMS// /}"')
    expect(extract).toContain('platform="${platforms%%,*}"')
    // Several platforms export a directory each, named like linux_arm64.
    expect(extract).toContain('tree="${platform//\\//_}/$tree"')
    for (const name of ['Build & push formy-client', 'Build & push formy-client (retry)']) {
      expect(step(client, name)).toContain('outputs: type=tar,dest=${{ runner.temp }}/formy-client-rootfs.tar')
    }
    for (const name of ['publish-assets', 'publish-build-manifest']) {
      expect(job(name)).not.toContain('amazon-ecr-login')
    }
    expect(workflow).not.toMatch(/docker (pull|create|cp)\b/)
    const derive = (value: string) => spawnSync('bash', ['-c', 'platforms="${IMAGE_PLATFORMS// /}"; platform="${platforms%%,*}"; printf %s "${platform//\\//_}"'], {
      encoding: 'utf8',
      env: { ...process.env, IMAGE_PLATFORMS: value },
    }).stdout
    expect(derive('linux/arm64')).toBe('linux_arm64')
    expect(derive('linux/amd64,linux/arm64')).toBe('linux_amd64')
    expect(derive(' linux/arm64 , linux/amd64')).toBe('linux_arm64')
  })

  it('builds the heavy stages natively and fails a cross build that would ship native addons', () => {
    const api = readFileSync(join(repoRoot, 'docker/Dockerfile.api'), 'utf8')
    const client = readFileSync(join(repoRoot, 'docker/Dockerfile.client'), 'utf8')
    expect(api).toContain('FROM --platform=$BUILDPLATFORM php:8.3-cli AS builder')
    expect(client).toContain('FROM --platform=$BUILDPLATFORM node:24-alpine AS javascript-deps')
    expect(client).toContain('FROM javascript-deps AS javascript-builder')
    const stages = client.split(/^FROM /m)
    expect(stages).toHaveLength(4)
    const runtime = stages[3]
    expect(runtime).toContain('ARG BUILDARCH')
    expect(runtime).toContain('ARG TARGETARCH')
    expect(runtime).toContain('if [ "$TARGETARCH" != "$BUILDARCH" ]')
    expect(runtime).toContain("-name '*.node' -o -name '*.so' -o -name '*.so.*'")
    // The builder must not depend on the target, or it would run once per platform.
    expect(stages[1]).not.toContain('TARGET')
    expect(stages[2]).not.toContain('TARGET')
  })
})

describe('task definitions only run on ARM64 when listed', () => {
  const definitions = readdirSync(terraformDir)
    .filter(file => file.endsWith('.tf'))
    .flatMap((file) => {
      const source = readFileSync(join(terraformDir, file), 'utf8')
      return [...source.matchAll(/^resource "aws_ecs_task_definition" "(\w+)" \{\n([\s\S]*?)^\}/gm)]
        .map(match => ({ name: match[1], body: match[2] }))
    })
  const locals = readFileSync(join(terraformDir, 'locals.tf'), 'utf8')
  const repoOfLocal = Object.fromEntries([...locals.matchAll(/^ {2}(image_\w+)\s+= "\$\{local\.ecr_prefix\}\/([a-z-]+):/gm)]
    .map(match => [match[1], match[2]]))
  const script = readFileSync(guardScript, 'utf8')

  it('covers exactly the services the variable accepts', () => {
    const variables = readFileSync(join(terraformDir, 'variables.tf'), 'utf8')
    const accepted = variables.split('variable "arm64_services"')[1].match(/contains\(\[([^\]]+)\]/)?.[1]
    expect(definitions.map(definition => definition.name).sort()).toEqual(['api', 'client', 'docs', 'queue', 'queue_documents', 'scheduler'])
    expect(accepted?.split(',').map(value => value.trim().replace(/"/g, '')).sort()).toEqual(['api', 'client', 'docs', 'queue', 'queue_documents', 'scheduler'])
  })

  it('adds the ARM64 runtime platform per service and nothing otherwise', () => {
    for (const { name, body } of definitions) {
      expect(body).toContain(`  dynamic "runtime_platform" {\n    for_each = contains(local.arm64_services, "${name}") ? [1] : []\n    content {\n      operating_system_family = "LINUX"\n      cpu_architecture        = "ARM64"\n    }\n  }\n`)
      expect(body.match(/runtime_platform/g)).toHaveLength(1)
    }
  })

  it('keeps the guard fallback image mapping in step with the task definitions', () => {
    for (const { name, body } of definitions) {
      const imageLocal = body.match(/^ {4}image\s+= local\.(image_\w+)$/m)?.[1]
      expect(imageLocal, name).toBeDefined()
      const repo = repoOfLocal[imageLocal!]
      expect(repo, imageLocal).toBeDefined()
      const pattern = new RegExp(`^ {4}(?:[a-z]+ \\| )*${name}(?: \\| [a-z]+)*\\) echo ${repo} ;;$`, 'm')
      expect(script).toMatch(pattern)
    }
  })
})

describe('the terraform job checks planned architectures against ECR before apply', () => {
  const terraform = job('terraform')
  const guard = step(terraform, 'verify image architectures match the planned task definitions')

  it('runs between plan and apply unless no service is on ARM64 and amd64 was built', () => {
    const plan = terraform.indexOf('      - name: terraform plan\n')
    const check = terraform.indexOf('      - name: verify image architectures match the planned task definitions\n')
    const apply = terraform.indexOf('      - name: terraform apply\n')
    expect(plan).toBeGreaterThan(0)
    expect(check).toBeGreaterThan(plan)
    expect(apply).toBeGreaterThan(check)
    expect(guard).toContain("if: env.TF_VAR_arm64_services != '' || !contains(env.IMAGE_PLATFORMS, 'linux/amd64')")
    expect(guard).toContain('IMAGE_TAG: ${{ github.sha }}')
    expect(guard).toContain('terraform show -json tfplan')
    expect(guard).toContain('| bash ../../scripts/ci/check-image-architectures.sh')
  })

  it('summarises the saved plan the way the guard expects', () => {
    const filter = guard.match(/\| jq -c '([^']+)'/)?.[1]
    expect(filter).toBeDefined()
    const plan = {
      resource_changes: [
        { type: 'aws_ecs_task_definition', name: 'api', change: { after: { runtime_platform: [{ cpu_architecture: 'ARM64', operating_system_family: 'LINUX' }], container_definitions: JSON.stringify([{ image: `${registry}/formy-api-web:abc123` }]) } } },
        { type: 'aws_ecs_task_definition', name: 'client', change: { after: { runtime_platform: [], container_definitions: null } } },
        { type: 'aws_ecs_task_definition', name: 'queue', change: { after: { container_definitions: JSON.stringify([{ image: `${registry}/formy-api:abc123` }]) } } },
        { type: 'aws_ecs_task_definition', name: 'gone', change: { after: null } },
        { type: 'aws_ecs_service', name: 'api', change: { after: {} } },
      ],
    }
    const result = spawnSync('jq', ['-c', filter!], { encoding: 'utf8', input: JSON.stringify(plan) })
    expect(result.status).toBe(0)
    expect(JSON.parse(result.stdout)).toEqual([
      { name: 'api', arch: 'ARM64', images: [`${registry}/formy-api-web:abc123`] },
      { name: 'client', arch: 'X86_64', images: null },
      { name: 'queue', arch: 'X86_64', images: [`${registry}/formy-api:abc123`] },
    ])
  })
})

describe('check-image-architectures.sh', () => {
  const amd64Only = {
    'formy-api@abc123': index(['amd64']),
    'formy-api-web@abc123': index(['amd64']),
    'formy-client@abc123': index(['amd64']),
  }
  const multiArch = {
    'formy-api@abc123': index(['amd64', 'arm64']),
    'formy-api-web@abc123': index(['amd64', 'arm64']),
    'formy-client@abc123': index(['amd64', 'arm64']),
  }
  const allX86 = [x86('api', 'formy-api-web'), x86('client', 'formy-client'), x86('queue', 'formy-api'), x86('scheduler', 'formy-api')]

  it('makes no AWS call when no service is on ARM64 and amd64 was built', () => {
    const result = runGuard(allX86, {})
    expect(result.status).toBe(0)
    expect(result.calls).toEqual([])
  })

  it('accepts the arm64-only default: every service on ARM64, every image arm64-only', () => {
    const arm64Only = {
      'formy-api@abc123': index(['arm64']),
      'formy-api-web@abc123': index(['arm64']),
      'formy-client@abc123': index(['arm64']),
    }
    const result = runGuard([arm('api', 'formy-api-web'), arm('client', 'formy-client'), arm('queue', 'formy-api'), arm('scheduler', 'formy-api')], arm64Only, {
      IMAGE_PLATFORMS: 'linux/arm64',
    })
    expect(result.status).toBe(0)
    expect(result.calls).toHaveLength(4)
    expect(result.stdout).toContain('client: ARM64 task definition, ')
    expect(result.stdout).toContain('All 4 planned task definition image(s) provide their planned CPU architecture.')
  })

  it('accepts ARM64 services whose images provide linux/arm64', () => {
    const result = runGuard([arm('api', 'formy-api-web'), x86('client', 'formy-client'), arm('queue', 'formy-api'), arm('scheduler', 'formy-api')], multiArch, {
      IMAGE_PLATFORMS: 'linux/amd64,linux/arm64',
    })
    expect(result.status).toBe(0)
    expect(result.calls).toHaveLength(4)
    expect(result.calls.every(call => call.startsWith('ecr batch-get-image --repository-name formy-'))).toBe(true)
    expect(result.stdout).toContain('All 4 planned task definition image(s) provide their planned CPU architecture.')
  })

  it('refuses an ARM64 service whose image is amd64-only', () => {
    const result = runGuard([x86('api', 'formy-api-web'), arm('queue', 'formy-api')], amd64Only)
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('::error::Task definition queue is planned on ARM64')
    expect(result.stdout).toContain('only provides linux/amd64')
  })

  it('refuses X86_64 services once amd64 is no longer built for their image', () => {
    const result = runGuard([x86('client', 'formy-client')], { 'formy-client@abc123': index(['arm64']) }, { IMAGE_PLATFORMS: 'linux/arm64' })
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('::error::Task definition client is planned on X86_64')
  })

  it('falls back to the service image when the plan cannot show it', () => {
    const result = runGuard([{ name: 'scheduler', arch: 'ARM64', images: null }], multiArch)
    expect(result.status).toBe(0)
    expect(result.calls).toEqual([expect.stringContaining('--repository-name formy-api --image-ids imageTag=abc123 ')])
  })

  it('falls back to the docs engine image under its source tag, not the commit', () => {
    const ecr = { 'formy-python@src-0123456789abcdef0123-arm64': index(['arm64']) }
    const result = runGuard([{ name: 'docs', arch: 'ARM64', images: null }], ecr, {
      IMAGE_PLATFORMS: 'linux/arm64',
      DOCS_IMAGE_TAG: 'src-0123456789abcdef0123-arm64',
    })
    expect(result.status).toBe(0)
    expect(result.calls).toEqual([expect.stringContaining('--repository-name formy-python --image-ids imageTag=src-0123456789abcdef0123-arm64 ')])
    const untagged = runGuard([{ name: 'docs', arch: 'ARM64', images: null }], ecr, { IMAGE_PLATFORMS: 'linux/arm64' })
    expect(untagged.status).toBe(1)
    expect(untagged.stdout).toContain('::error::Cannot tell which image task definition docs will run')
  })

  it.each([
    ['a missing image', { 'formy-api@abc123': 'None' }, 'was not found in ECR'],
    ['an ECR error', { 'formy-api@abc123': '__error__' }, 'was not found in ECR'],
    ['a single-platform manifest', { 'formy-api@abc123': JSON.stringify({ mediaType: 'application/vnd.oci.image.manifest.v1+json', config: {} }) }, 'is not a multi-platform index'],
  ])('fails closed on %s', (_, ecr, message) => {
    const result = runGuard([arm('queue', 'formy-api')], ecr)
    expect(result.status).toBe(1)
    expect(result.stdout).toContain(message)
  })

  it.each([
    ['unreadable input', 'not json'],
    ['an unknown architecture', [{ name: 'api', arch: 'RISCV', images: [`${registry}/formy-api-web:abc123`] }]],
    ['an unknown service without an image', [{ name: 'worker', arch: 'ARM64', images: null }]],
  ])('fails closed on %s', (_, summary) => {
    const result = runGuard(summary, multiArch)
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('::error::')
  })
})
