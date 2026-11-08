#!/usr/bin/env node

import { execFileSync } from 'node:child_process'

const DEFAULT_BASE = 'c2982e638c777ee0bbfcbf00a6ec185d4b7260c3'
const DEFAULT_TARGET = '8a78231ffc7439d0ad6347e1d30ba2504c0658b3'
const DEFAULT_HEAD = '63a3530f26dd70b6bfdd2af85b8366d83d6d6914'

const args = new Map(
  process.argv.slice(2).map((argument) => {
    const [key, ...value] = argument.split('=')
    return [key, value.join('=')]
  }),
)

const base = args.get('--base') || DEFAULT_BASE
const target = args.get('--target') || DEFAULT_TARGET
const head = args.get('--head') || DEFAULT_HEAD
const format = args.get('--format') || 'summary'

const enterprisePatterns = [
  /^api\/app\/Enterprise\//,
  /^api\/tests\/(Feature|Unit)\/Enterprise\//,
  /^api\/tests\/TestHelpers\/OidcTestHelpers\.php$/,
  /^api\/app\/Models\/(IdentityConnection|UserIdentity)\.php$/,
  /^api\/database\/factories\/(IdentityConnection|UserIdentity)Factory\.php$/,
  /^api\/database\/migrations\/2025_11_17_10520[25]_create_(identity_connections|user_identities)_table\.php$/,
  /^client\/pages\/enterprise\.vue$/,
  /^client\/public\/img\/pages\/enterprise\//,
  /^docs\/deployment\/enterprise-features\//,
]

const formyWinsPatterns = [
  /^api\/app\/Console\/Commands\/Billing\//,
  /^api\/app\/Events\/Billing\//,
  /^api\/app\/Jobs\/Billing\//,
  /^api\/app\/Listeners\/Billing\//,
  /^api\/app\/Models\/Billing\//,
  /^api\/app\/Models\/License(Activation|CheckoutSession|Key)\.php$/,
  /^api\/app\/Notifications\/Subscription\//,
  /^api\/app\/Http\/Controllers\/(Billing|SubscriptionController\.php)/,
  /^api\/app\/Http\/Controllers\/(CloudApi|Settings)\/LicenseController\.php$/,
  /^api\/app\/Http\/Controllers\/Webhook\/StripeController\.php$/,
  /^api\/app\/Service\/Billing\//,
  /^api\/app\/Service\/BillingHelper\.php$/,
  /^api\/app\/Service\/License\//,
  /^api\/app\/Console\/Commands\/Tax\/(CollectStripeExportDatasetChunk|GenerateDesXmlExport|GenerateTaxExport)\.php$/,
  /^api\/app\/Services\/Tax\/Stripe/,
  /^api\/app\/Http\/Controllers\/Content\/PlansController\.php$/,
  /^api\/app\/Http\/Controllers\/Auth\/SsoController\.php$/,
  /^api\/app\/Http\/Middleware\/(RequirePlan|RequireProPlan)\.php$/,
  /^api\/app\/Http\/Middleware\/RequireFeature\.php$/,
  /^api\/app\/Http\/Middleware\/Form\/ProForm\.php$/,
  /^api\/app\/Service\/Plan\//,
  /^api\/app\/Service\/Branding\/BrandingPolicy\.php$/,
  /^api\/config\/(plans|pricing)\.php$/,
  /^api\/config\/billing_state\.php$/,
  /^api\/tests\/(Feature|Unit)\/(Billing|SelfHosted|Subscriptions)\//,
  /^api\/tests\/Feature\/(Console\/ProvisionStripePricingCommandTest|Content\/PlansControllerTest)\.php$/,
  /^api\/tests\/Unit\/Service\/(BillingStateResolver|PlanAccessService|PlanOverrideResolver|PlanService|StripePricingProvisioner)Test\.php$/,
  /^client\/api\/(billing|license)\.js$/,
  /^client\/components\/app\/PlanTag\.vue$/,
  /^client\/components\/pages\/pricing\/(CustomPlan|FeatureComparison|MonthlyYearlySelector|PricingTable)\.vue$/,
  /^client\/components\/pages\/pricing\/SubscriptionModal\.vue$/,
  /^client\/components\/users\/settings\/License\.vue$/,
  /^client\/composables\/use(BillingUpsell|InstanceLicense|LicenseUpgradeModal)\.js$/,
  /^client\/composables\/use(PlanCatalog|PlanFeatures|StripeCheckout)\.js$/,
  /^client\/pages\/pricing\.vue$/,
  /^client\/pages\/redirect\/checkout\.vue$/,
  /^client\/pages\/self-hosted\/checkout\/(canceled|success)\.vue$/,
  /^client\/plugins\/plan-catalog\.(client|server)\.js$/,
  /^client\/pages\/self-hosted\/license\.vue$/,
  /^client\/pages\/subscriptions\/(error|success)\.vue$/,
  /^client\/test\/unit\/usePlanFeatures\.test\.ts$/,
  /^client\/test\/.*(billing|license|subscription)/i,
  /^api\/app\/Models\/Version\.php$/,
  /^api\/app\/Contracts\/VersionableNestedDiff\.php$/,
  /^api\/app\/Http\/(Controllers\/VersionController|Resources\/VersionResource)\.php$/,
  /^api\/database\/migrations\/202(5_11_10_092441_create_versions_table|6_01_06_000000_add_composite_index_to_versions_table)\.php$/,
  /^api\/tests\/Feature\/(Forms\/VersionTest|VersionControllerTest)\.php$/,
  /^client\/api\/versions\.js$/,
  /^client\/components\/open\/components\/SubmissionHistory\.vue$/,
  /^client\/components\/open\/editors\/FormHistory\.vue$/,
  /^client\/test\/nuxt\/form-history\.spec\.ts$/,
  /^api\/app\/Exceptions\/PdfNotSupportedException\.php$/,
  /^api\/app\/Http\/(Controllers|Requests)\/Pdf\//,
  /^api\/app\/Models\/PdfTemplate\.php$/,
  /^api\/app\/Rules\/PdfZoneMappingsRule\.php$/,
  /^api\/app\/Service\/Pdf\//,
  /^api\/tests\/(Feature\/Integrations|Unit\/Service)\/Pdf\//,
  /^api\/database\/migrations\/2026_(01_20_092957_create_pdf_templates_table|01_20_093043_add_pdf_download_fields_to_forms_table|03_01_200000_add_page_manifest_to_pdf_templates_table)\.php$/,
  /^client\/components\/open\/(components\/DownloadPdf|integrations\/components\/PdfZoneEditor)\.vue$/,
  /^client\/components\/open\/pdf-editor\//,
  /^client\/composables\/query\/forms\/usePdfTemplates\.js$/,
  /^client\/pages\/forms\/.*\/(pdf-editor\/.*|show\/pdf-templates)\.vue$/,
  /^client\/stores\/working_pdf\.js$/,
  /^client\/test\/.*pdf/i,
  /^api\/app\/Rules\/ComputedVariablesRule\.php$/,
  /^api\/app\/Service\/Formulas\//,
  /^api\/tests\/Feature\/Forms\/ComputedVariablesTest\.php$/,
  /^api\/tests\/Unit\/Service\/Formulas\//,
  /^api\/tests\/fixtures\/formula-parity-tests\.json$/,
  /^api\/database\/migrations\/2026_01_04_000000_add_computed_variables_to_forms_table\.php$/,
  /^client\/components\/open\/forms\/components\/computed-variables\//,
  /^client\/composables\/useFormEditorPreviewData\.js$/,
  /^client\/components\/workspaces\/settings\/sso\/Saml\.vue$/,
  /^client\/composables\/forms\/useComputedVariables\.js$/,
  /^client\/composables\/forms\/useFormulaDependencies\.js$/,
  /^client\/data\/live-demo-scenarios\.js$/,
  /^client\/lib\/forms\/conditionInputConfig\.js$/,
  /^client\/lib\/formulas\//,
  /^client\/test\/fixtures\/formula-parity-tests\.json$/,
  /^client\/test\/unit\/formulas\//,
  /^client\/test\/.*computed-variables/i,
  /^client\/test\/nuxt\/(column-condition\.component|condition-editor\.integration)\.spec\.ts$/,
  /^client\/test\/unit\/conditionInputConfig\.test\.ts$/,
  /^docs\/features\/computed-variables\.mdx$/,
  /^client\/public\/img\/pages\/welcome\/(product-cover|step-[123])\.jpg$/,
  /^client\/lib\/file-uploads\.js$/,
  /^client\/test\/unit\/file-uploads\.test\.ts$/,
  /^api\/database\/migrations\/2026_02_13_.*plan_overrides.*\.php$/,
  /^api\/database\/migrations\/2026_02_14_000000_grandfather_legacy_pro_workspaces\.php$/,
  /^api\/database\/migrations\/2026_03_03_.*license.*\.php$/,
  /^api\/database\/migrations\/2026_07_14_000000_add_custom_code_to_self_hosted_license_features\.php$/,
  /^api\/config\/oidc\.php$/,
  /^api\/app\/Http\/Controllers\/(Auth|Settings)\/.*Oidc/i,
  /^client\/.*(\/|^)(oidc|Oidc)/,
  /^docs\/configuration\/oidc-sso\.mdx$/,
  /^docs\/deployment\/.*license.*\.mdx$/,
]

const gatedPatterns = [
  /^client\/components\/forms\/heavy\/MaskInput\.vue$/,
  /^client\/composables\/useInputMask\.js$/,
  /^client\/composables\/useEditorEmbedBridge\.js$/,
  /^client\/components\/open\/forms\/fields\/components\/InputMaskOptions\.vue$/,
  /^api\/app\/Rules\/InputMaskRule\.php$/,
  /^client\/components\/open\/forms\/fields\/components\/SelectOptionEditor\.vue$/,
  /^client\/lib\/sdk\//,
  /^client\/public\/widgets\/opnform-local\.js$/,
  /^client\/public\/widgets\/opnform-sdk(\.min)?\.js$/,
  /^client\/plugins\/overlayscrollbars-global\.client\.js$/,
  /^client\/test\/.*(input-mask|select-option|sdk-bridge|editor-embed-bridge|opnform-sdk|overlayscrollbars)/,
  /^docs\/.*(input-mask|javascript-sdk|computed-variables)/,
]

function gitLines(...gitArgs) {
  const output = execFileSync('git', gitArgs, { encoding: 'utf8' }).trim()
  return output === '' ? [] : output.split('\n')
}

function assertCommit(reference, label) {
  try {
    execFileSync('git', ['cat-file', '-e', `${reference}^{commit}`], { stdio: 'ignore' })
  } catch {
    throw new Error(`${label} commit is unavailable: ${reference}`)
  }
}

function matchesAny(path, patterns) {
  return patterns.some((pattern) => pattern.test(path))
}

function classify(path, changedByFormy) {
  if (matchesAny(path, enterprisePatterns)) return 'Enterprise-delete'
  if (matchesAny(path, formyWinsPatterns)) return 'Formy-wins'
  if (matchesAny(path, gatedPatterns)) return 'gated'
  return changedByFormy ? 'three-way-merge' : 'accept'
}

assertCommit(base, 'Base')
assertCommit(target, 'Target')
assertCommit(head, 'Formy head')

const formyPaths = new Set(gitLines('diff', '--name-only', base, head))
const upstreamChanges = gitLines('diff', '--name-status', '--find-renames', base, target)
  .map((line) => {
    const [status, firstPath, secondPath] = line.split('\t')
    const path = secondPath || firstPath
    const changedByFormy = formyPaths.has(path)

    return {
      status,
      path,
      changedByFormy,
      disposition: classify(path, changedByFormy),
    }
  })
  .sort((left, right) => left.path.localeCompare(right.path))

if (format === 'tsv') {
  console.log('status\tformy_changed\tdisposition\tpath')
  for (const change of upstreamChanges) {
    console.log([
      change.status,
      change.changedByFormy ? 'yes' : 'no',
      change.disposition,
      change.path,
    ].join('\t'))
  }
  process.exit(0)
}

if (format !== 'summary') {
  throw new Error(`Unsupported format: ${format}`)
}

const dispositionCounts = upstreamChanges.reduce((counts, change) => {
  counts[change.disposition] = (counts[change.disposition] || 0) + 1
  return counts
}, {})
const overlapCount = upstreamChanges.filter((change) => change.changedByFormy).length

console.log(`base=${base}`)
console.log(`target=${target}`)
console.log(`head=${head}`)
console.log(`upstream_changed=${upstreamChanges.length}`)
console.log(`formy_overlap=${overlapCount}`)
for (const disposition of ['accept', 'three-way-merge', 'Formy-wins', 'gated', 'Enterprise-delete']) {
  console.log(`${disposition}=${dispositionCounts[disposition] || 0}`)
}