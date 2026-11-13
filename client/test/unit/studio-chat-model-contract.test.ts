import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Document Studio's chat model is set by a repository variable, without a code
// change: FORMY_STUDIO_CHAT_MODEL → TF_VAR_studio_chat_model (deploy-prod.yml)
// → FORMY_STUDIO_CHAT_MODEL on every Laravel task (infra/terraform), which
// api/config/studio.php reads as chat.model. Empty must change nothing, and a
// model must be one the studio has been evaluated on and the app knows: the
// rule StudioAiCalls::models() applies, a model ai_usage.php or review.php
// prices. A model only review.php prices (gpt-6-sol, 2026-10-24) is metered
// with its tokens but no cost until ai_usage.php has its row.
// infra/README.md, "Document Studio" ("Chat model").

const repoRoot = resolve(__dirname, '../../..')
const read = (path: string) => readFileSync(join(repoRoot, path), 'utf8')
const workflow = read('.github/workflows/deploy-prod.yml')
const variables = read('infra/terraform/variables.tf')
const common = read('infra/terraform/service_common.tf')
const studioConfig = read('api/config/studio.php')
const aiUsage = read('api/config/ai_usage.php')
const reviewPrices = read('api/config/review.php')

function variableBlock(name: string) {
  const body = variables.split(`variable "${name}" {`)[1]
  if (!body) throw new Error(`Missing variable ${name}`)
  return body.split(/\n}\n/)[0]
}

function allowedModels() {
  const match = variableBlock('studio_chat_model').match(/contains\(\[([^\]]*)\]/)
  if (!match) throw new Error('studio_chat_model has no allowlist')
  return [...match[1].matchAll(/"([^"]*)"/g)].map(m => m[1])
}

describe('Document Studio chat model wiring', () => {
  it('reads the repository variable, empty by default', () => {
    expect(workflow).toContain("  TF_VAR_studio_chat_model: ${{ vars.FORMY_STUDIO_CHAT_MODEL || '' }}\n")
  })

  it('declares the variable empty by default and accepts only evaluated models', () => {
    const block = variableBlock('studio_chat_model')
    expect(block).toMatch(/default\s+=\s+""/)
    expect(allowedModels()).toEqual(['', 'gpt-6.1-sol', 'gpt-6-sol'])
  })

  it('sets nothing on the tasks when empty, and the model otherwise', () => {
    expect(common).toContain('studio_chat_model_environment = trimspace(var.studio_chat_model) == "" ? [] : [')
    expect(common).toContain('{ name = "FORMY_STUDIO_CHAT_MODEL", value = trimspace(var.studio_chat_model) },')
  })

  it('reaches api, queue, queue-documents and scheduler through api_environment', () => {
    expect(common).toMatch(/\], local\.evidence_environment, local\.sentry_api_environment, local\.studio_power_environment, local\.studio_chat_model_environment\)/)
    for (const task of ['api_environment_web', 'api_environment_queue', 'api_environment_scheduler', 'api_environment_queue_documents']) {
      expect(common).toMatch(new RegExp(`${task}\\s+=\\s+concat\\(local\\.api_environment,`))
    }
  })

  it('is the variable the chat reads, and every allowed model is one the app knows', () => {
    expect(studioConfig).toContain("'model' => env('FORMY_STUDIO_CHAT_MODEL', Prompt::AUTHORING_MODEL),")
    for (const model of allowedModels().filter(Boolean)) {
      const priced = aiUsage.includes(`'${model}' => [`) || reviewPrices.includes(`'${model}' => [`)
      expect(priced, `${model} is priced in neither api/config/ai_usage.php nor api/config/review.php`).toBe(true)
    }
  })
})
