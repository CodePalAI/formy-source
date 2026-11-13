import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

/**
 * The native entitlement authority generation production runs: the committed
 * default of `native_entitlement_authority_generation` in infra/terraform. A
 * deploy cannot change it (the seal gate in scripts/native-entitlement-seal.sh
 * stops a release whose generation differs from the one production runs), so
 * the default is what production runs from the commit that follows the drained
 * activation in docs/development/mcp-generation-one-activation.mdx.
 *
 * At 0 the MCP connector's draft authoring, publishing, trashing and
 * cancellation tools are hidden, and every page says the connector reads and
 * exports only. The commit that sets 1 rewrites that copy in the same change.
 */
export function productionAuthorityGeneration(): 0 | 1 {
  const variables = readFileSync(resolve(repoRoot, 'infra/terraform/variables.tf'), 'utf8')
  const block = variables.match(/variable "native_entitlement_authority_generation" \{([\s\S]*?)\n\}/)
  const value = block?.[1].match(/^\s*default\s*=\s*([01])\s*$/m)?.[1]
  if (value === undefined) {
    throw new Error('infra/terraform/variables.tf has no 0 or 1 default for native_entitlement_authority_generation')
  }
  const environment = readFileSync(resolve(repoRoot, 'infra/terraform/service_common.tf'), 'utf8')
  if (!environment.includes('{ name = "FORMY_NATIVE_ENTITLEMENT_AUTHORITY_GENERATION", value = tostring(var.native_entitlement_authority_generation) }')) {
    throw new Error('infra/terraform/service_common.tf no longer passes native_entitlement_authority_generation to the PHP tasks')
  }
  return value === '1' ? 1 : 0
}
