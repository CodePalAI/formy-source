import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createStorage } from 'unstorage'
import lruCacheDriver from 'unstorage/drivers/lru-cache'

/**
 * Origin crawl-health guard.
 *
 * On 2026-07-30 a crawl of all 512 sitemap URLs produced 122 ALB 502s inside a
 * single minute (CloudWatch `HTTPCode_ELB_502_Count`, 09:35-09:36 IDT), while a
 * sequential re-request of every one of those URLs returned 200. The cause was
 * not concurrency, it was URL cardinality:
 *
 *   - ~500 marketing routes carry `swr: 3600` route rules.
 *   - Nitro's node-server preset mounts no `cache` storage driver in
 *     production (nitropack only defaults `devStorage.cache` to `fs`), so every
 *     rendered response landed in unstorage's in-memory root storage, which
 *     never evicts.
 *   - ECS `MemoryUtilization` for formy-client therefore climbed monotonically
 *     with each distinct URL visited — 32% -> 45% -> 75% -> 96% of its 1024 MB
 *     limit over three minutes — until the container was killed. With
 *     `client_desired_count = 1` that kill is a total origin outage, and the
 *     ALB answers every request with 502 until a replacement task registers.
 *
 * Googlebot lowers crawl rate when it sees 5xx, and it is the one client we
 * cannot ask to slow down (our own nightly smoke was already throttled to
 * `--max-urls 80 --concurrency 1` to dodge this, see .github/workflows/
 * seo-nightly.yml). Both halves of the fix — the bounded cache and the memory
 * headroom it lives in — are one-line values that are easy to revert by
 * accident, so they are asserted here rather than left to a code comment.
 */

const read = (relativePath: string) =>
  readFileSync(resolve(__dirname, relativePath), 'utf8')

const nuxtConfig = read('../../nuxt.config.ts')

// scripts/build-public-source-archive.sh strips infra/ from the published
// open-source mirror, so these assertions describe the deployment this repo
// owns and are reported as skipped anywhere infra/ is absent — never silently
// passed.
const terraformVariablesPath = resolve(__dirname, '../../../infra/terraform/variables.tf')
const hasTerraform = existsSync(terraformVariablesPath)
const itInfra = hasTerraform ? it : it.skip

const numericTerraformDefault = (variableName: string) => {
  const terraformVariables = readFileSync(terraformVariablesPath, 'utf8')
  const block = new RegExp(
    `variable\\s+"${variableName}"\\s*\\{[^}]*default\\s*=\\s*(\\d+)`,
  ).exec(terraformVariables)
  expect(block, `variable "${variableName}" must declare a numeric default`).not.toBeNull()
  return Number(block![1])
}

describe('origin crawl health — Nitro SWR cache is bounded', () => {
  it('mounts an explicit cache storage driver', () => {
    // Without this mount the cache silently falls back to unbounded memory.
    expect(nuxtConfig).toMatch(/storage:\s*\{[\s\S]*?cache:\s*\{/)
    expect(nuxtConfig).toMatch(/driver:\s*'lruCache'/)
  })

  it('caps the number of cached responses', () => {
    const max = /cache:\s*\{[\s\S]*?max:\s*(\d+)/.exec(nuxtConfig)
    expect(max, 'nitro.storage.cache must set a numeric `max`').not.toBeNull()
    const entries = Number(max![1])
    expect(entries).toBeGreaterThan(0)
    // The whole point is that a full-sitemap crawl cannot pin every rendered
    // page in the heap at once. The live sitemap is 512 URLs.
    expect(entries).toBeLessThan(512)
  })

  it('still SWR-caches the marketing surfaces the cap is sized for', () => {
    // A bound is only safe because the hot set is small: 186 URLs earned an
    // Israeli impression in the 90 days to 2026-07-27. If these route rules
    // disappear the sizing rationale above no longer holds.
    expect(nuxtConfig).toMatch(/'\/':\s*\{swr:\s*\d+\}/)
    expect(nuxtConfig).toMatch(/'\/features':\s*\{swr:\s*\d+\}/)
    expect(nuxtConfig).toMatch(/'\/templates':\s*\{swr:\s*\d+\}/)
    expect(nuxtConfig).toMatch(/'\/templates\/types\/\*\*':\s*\{swr:\s*\d+\}/)
    expect(nuxtConfig).toMatch(/'\/templates\/industries\/\*\*':\s*\{swr:\s*\d+\}/)
    expect(nuxtConfig).toMatch(/'\/templates\/israeli-government-forms':\s*\{swr:\s*\d+\}/)
    expect(nuxtConfig).toMatch(/'\/templates\/survey-templates':\s*\{swr:\s*\d+\}/)
  })

  it('leaves potentially private template details outside the shared cache', () => {
    const rule = nuxtConfig.match(/'\/templates\/\*\*':\s*(\{(?:[^{}]|\{[^{}]*\})*\})/)?.[1]
    expect(rule).toBeDefined()
    expect(rule).toMatch(/\bswr:\s*false\b/)
    expect(rule).toMatch(/\bcache:\s*false\b/)
  })

  it('actually evicts once the cap is exceeded', async () => {
    // The source assertions above only prove the config says the right thing.
    // This proves the driver we point it at behaves the way the fix assumes,
    // so an unstorage upgrade that changed the semantics would fail here
    // instead of in production three minutes into a Googlebot crawl.
    const max = Number(/cache:\s*\{[\s\S]*?max:\s*(\d+)/.exec(nuxtConfig)![1])
    const storage = createStorage({ driver: lruCacheDriver({ max }) })
    for (let i = 0; i < max + 50; i++) {
      await storage.setItemRaw(`nitro:handlers:_:route-${i}.json`, { body: 'x' })
    }
    expect(await storage.getKeys()).toHaveLength(max)
    expect(await storage.hasItem('nitro:handlers:_:route-0.json')).toBe(false)
    expect(await storage.hasItem(`nitro:handlers:_:route-${max + 49}.json`)).toBe(true)
  })
})

describe('origin crawl health — the client task has SSR headroom', () => {
  itInfra('keeps at least 2 GB of memory for the Nuxt SSR task', () => {
    // Steady state is ~200 MB; the 1024 MB limit left less headroom than a
    // single sitemap walk consumes.
    expect(numericTerraformDefault('client_memory')).toBeGreaterThanOrEqual(2048)
  })

  itInfra('keeps at least 1 vCPU for the Nuxt SSR task', () => {
    // At 256 (0.25 vCPU) the task sat pegged at 99-100% for the four minutes
    // before it died, and ALB TargetResponseTime rose from 0.01s to 5.85s
    // average — a crawl-rate brake in its own right.
    //
    // 512 survived that but did not fix it. On 2026-09-23 the formy-client
    // target group alone held p90 1.0-6.9s and p99 up to 21.5s all day, while
    // service CPUUtilization averaged 2-12% with Maximum pinned at 100% in
    // exactly the buckets that spiked p99. The task runs a single Node process
    // (docker/Dockerfile.client), so that average hides one saturated thread:
    // at 0.5 vCPU it is throttled to half a core and every CPU-bound render
    // costs ~2x the wall time it needs. One thread cannot use much beyond one
    // core, so 1024 is the ceiling that matters here — further throughput has
    // to come from replicas.
    expect(numericTerraformDefault('client_cpu')).toBeGreaterThanOrEqual(1024)
  })

  itInfra('keeps at least one replica, and that one on-demand', () => {
    // The file header explains why `client_desired_count = 1` turned a single
    // OOM into 122 ALB 502s in one minute: the client target group is the
    // HTTPS listener's default action, so an empty TG is a whole-site outage
    // rather than a degraded page. It is also the render concurrency. Each
    // task is one single-threaded Node process, so N replicas serve N
    // simultaneous SSR renders and queue the rest; the 2026-09-23 p90/p99 tail
    // was that queue, not slow rendering.
    //
    // This asserted two or more until 2026-11-28, when Tomer cut the client
    // to one task while Formy is pre-customer (variables.tf,
    // client_desired_count). The bounded cache and the headroom above are what
    // keep that one task alive through a crawl, and the FARGATE base = 1
    // strategy keeps it off Spot, so a reclaim cannot empty the target group.
    expect(numericTerraformDefault('client_desired_count')).toBeGreaterThanOrEqual(1)
    const service = read('../../../infra/terraform/service_client.tf')
    expect(service).toMatch(/capacity_provider\s*=\s*"FARGATE"\s*\n\s*weight\s*=\s*0\s*\n\s*base\s*=\s*1/)
  })

  itInfra('declares a Fargate-legal cpu/memory pair', () => {
    // Fargate rejects the task definition outright if the pair is invalid,
    // which would fail the deploy at `terraform apply` rather than in review.
    const cpu = numericTerraformDefault('client_cpu')
    const memory = numericTerraformDefault('client_memory')
    const legalMemoryForCpu: Record<number, number[]> = {
      256: [512, 1024, 2048],
      512: [1024, 2048, 3072, 4096],
      1024: [2048, 3072, 4096, 5120, 6144, 7168, 8192],
      // Listed so a future step past one core fails on its own merits rather
      // than on an incomplete table here.
      2048: [4096, 5120, 6144, 7168, 8192, 9216, 10240, 11264, 12288, 13312, 14336, 15360, 16384],
    }
    expect(Object.keys(legalMemoryForCpu).map(Number)).toContain(cpu)
    expect(legalMemoryForCpu[cpu]).toContain(memory)
  })
})
