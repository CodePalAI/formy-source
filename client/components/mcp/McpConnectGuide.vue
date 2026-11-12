<template>
  <section :aria-labelledby="embedded ? undefined : headingId">
    <div v-if="!embedded" class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h2 :id="headingId" class="text-lg font-semibold text-ink-950">{{ first ? t('mcp.empty_title') : t('mcp.connect.title_more') }}</h2>
      <p class="text-sm text-ink-600">{{ t('mcp.connect.time') }}</p>
    </div>

    <fieldset :class="embedded ? 'mt-1' : 'mt-5'">
      <legend class="text-sm font-medium text-ink-700">{{ t('mcp.connect.choose') }}</legend>
      <div class="mt-2.5 grid auto-rows-fr grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        <label
          v-for="id in MCP_VENDORS"
          :key="id"
          class="relative flex min-h-16 cursor-pointer items-center gap-3 rounded-xl border border-ink-200 bg-white px-3 py-2.5 transition-[border-color,background-color,box-shadow] duration-150 hover:border-ink-300 has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50/70 has-[:checked]:shadow-[inset_0_0_0_1px_var(--color-brand-600)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-600"
        >
          <input v-model="vendor" type="radio" class="sr-only" :name="radioName" :value="id">
          <McpVendorLogo :vendor="id" class="size-7 shrink-0" />
          <span class="min-w-0">
            <span class="block text-sm font-semibold leading-5 text-ink-950"><bdi>{{ NAMES[id] }}</bdi></span>
            <span class="block text-xs leading-4 text-ink-500">{{ t(`mcp.connect.caption.${id}`) }}</span>
          </span>
        </label>
      </div>
    </fieldset>

    <div class="mt-4 rounded-2xl border border-ink-200 bg-white">
      <div class="flex items-start gap-4 border-b border-ink-100 px-5 py-5 sm:px-6">
        <span class="flex size-12 shrink-0 items-center justify-center rounded-xl border border-ink-100 bg-ink-50/60">
          <McpVendorLogo :vendor="vendor" class="size-7" />
        </span>
        <div class="min-w-0">
          <h3 class="text-base font-semibold text-ink-950">{{ t('mcp.connect.heading', { name: NAMES[vendor] }) }}</h3>
          <p class="mt-1 max-w-[65ch] text-sm leading-relaxed text-ink-600">{{ t(`mcp.connect.${key}_req`) }}</p>
        </div>
      </div>

      <div v-if="handheld && DESKTOP_ONLY.includes(vendor)" class="mx-5 mt-5 rounded-lg bg-amber-50 px-4 py-3 sm:mx-6">
        <p class="text-sm leading-relaxed text-amber-950">{{ t('mcp.connect.desktop_only', { name: NAMES[vendor] }) }}</p>
        <McpCopyField class="mt-2" :value="pageUrl" :label="t('mcp.connect.page_label')" />
      </div>
      <ol class="space-y-5 px-5 py-6 sm:px-6">
        <li v-for="(step, index) in steps" :key="vendor + index" class="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3">
          <span class="flex size-8 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold tabular-nums text-brand-700" aria-hidden="true">{{ index + 1 }}</span>
          <div class="min-w-0 pt-1">
            <p class="text-[0.9375rem] leading-relaxed text-ink-800">
              <template v-for="(part, p) in withUi(`mcp.connect.${key}_${index + 1}`, step.ui)" :key="p">
                <bdi v-if="part.ui" dir="ltr" class="whitespace-nowrap font-semibold text-ink-950">{{ part.ui }}</bdi>
                <template v-else>{{ part.text }}</template>
              </template>
            </p>
            <UButton
              v-if="step.action && !(step.action.install && handheld)"
              :to="step.action.href"
              external
              :target="step.action.install ? undefined : '_blank'"
              :rel="step.action.install ? undefined : 'noopener noreferrer'"
              class="mt-3 min-h-11"
              :color="step.action.install ? 'primary' : 'neutral'"
              :variant="step.action.install ? 'solid' : 'outline'"
              :trailing-icon="step.action.install ? undefined : 'i-heroicons-arrow-top-right-on-square'"
            >
              <McpVendorLogo v-if="step.action.install" :vendor="vendor" class="size-4 !text-white" />
              {{ t(`mcp.connect.${step.action.label}`) }}
              <span v-if="!step.action.install" class="sr-only">{{ t('mcp.connect.opens_new_tab') }}</span>
            </UButton>
            <McpCopyField v-if="step.copy === 'url'" class="mt-3 max-w-xl" :value="serverUrl" :label="t('mcp.connect.address_label')" />
            <McpCopyField v-else-if="step.copy === 'command'" class="mt-3" wrap :value="step.value" :label="t('mcp.connect.command_label')" />
          </div>
        </li>
      </ol>

      <p v-if="waiting" class="mx-5 mb-6 flex items-center gap-2.5 rounded-lg bg-brand-50/60 px-4 py-3 text-sm text-brand-900 sm:mx-6" role="status">
        <span class="relative flex size-2.5 shrink-0" aria-hidden="true">
          <span class="absolute inline-flex size-full animate-ping rounded-full bg-brand-400 opacity-60 motion-reduce:hidden" />
          <span class="relative inline-flex size-2.5 rounded-full bg-brand-500" />
        </span>
        {{ t('mcp.connect.waiting') }}
      </p>

      <div v-if="extra" class="border-t border-ink-100 px-5 py-4 sm:px-6">
        <p v-if="extra.note" class="max-w-[70ch] text-sm leading-relaxed text-ink-600">
          <template v-for="(part, p) in withUi(`mcp.connect.${key}_note`, extra.ui || [])" :key="p">
            <bdi v-if="part.ui" dir="ltr" class="whitespace-nowrap font-semibold text-ink-800">{{ part.ui }}</bdi>
            <template v-else>{{ part.text }}</template>
          </template>
        </p>
        <a
          v-if="extra.href"
          :href="extra.href"
          target="_blank"
          rel="noopener noreferrer"
          class="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800 focus-visible:outline-2 focus-visible:outline-brand-600"
        >
          {{ t(`mcp.connect.${extra.label}`) }}
          <Icon name="i-heroicons-arrow-top-right-on-square" class="size-4" aria-hidden="true" />
          <span class="sr-only">{{ t('mcp.connect.opens_new_tab') }}</span>
        </a>
        <details v-if="extra.fallback" class="group">
          <summary class="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium text-ink-700 hover:text-ink-950 focus-visible:outline-2 focus-visible:outline-brand-600 [&::-webkit-details-marker]:hidden">
            <Icon name="i-heroicons-chevron-down" class="size-4 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
            {{ t(`mcp.connect.${key}_fallback`) }}
          </summary>
          <div class="pb-2 pt-1">
            <p class="text-sm text-ink-600">
              <template v-for="(part, p) in withUi(`mcp.connect.${key}_fallback_help`, extra.fallback.path ? [extra.fallback.path] : [])" :key="p">
                <bdi v-if="part.ui" dir="ltr" class="font-mono text-[0.8125rem] text-ink-800">{{ part.ui }}</bdi>
                <template v-else>{{ part.text }}</template>
              </template>
            </p>
            <McpCopyField class="mt-2" :block="extra.fallback.block" :wrap="!extra.fallback.block" :value="extra.fallback.value" :label="t(extra.fallback.label)" />
          </div>
        </details>
      </div>

    </div>

    <McpTryPrompts v-if="first" class="mt-7" :authoring="authoring" />
  </section>
</template>

<script setup>
import { useLocalStorage, useMediaQuery } from '@vueuse/core'
import {
  CHATGPT_PLUGINS_URL, CHATGPT_URL, CLAUDE_CONNECTORS_URL, CLAUDE_ORG_CONNECTORS_URL, MCP_VENDORS,
  claudeCodeCommand, cursorConfig, cursorInstallUrl, mcpServerUrl, normalizeMcpVendor, vscodeCommand, vscodeInstallUrl,
} from '~/lib/mcp/vendors.js'

defineProps({
  first: { type: Boolean, default: false },
  waiting: { type: Boolean, default: false },
  embedded: { type: Boolean, default: false },
  authoring: { type: Boolean, default: false },
})

const DESKTOP_ONLY = ['cursor', 'vscode', 'claude-code']
const NAMES = { 'claude': 'Claude', 'chatgpt': 'ChatGPT', 'cursor': 'Cursor', 'vscode': 'VS Code', 'claude-code': 'Claude Code' }

const { t } = useI18n()
const config = useRuntimeConfig()
const headingId = useId()
const radioName = useId()
const serverUrl = computed(() => mcpServerUrl(config.public.mcp?.resource, import.meta.client ? window.location.origin : ''))
const stored = useLocalStorage('formy:mcp:connect-vendor', MCP_VENDORS[0])
const vendor = computed({
  get: () => normalizeMcpVendor(stored.value),
  set: value => { stored.value = normalizeMcpVendor(value) },
})
const key = computed(() => vendor.value.replace('-', '_'))
const handheld = useMediaQuery('(hover: none) and (pointer: coarse)')
const pageUrl = computed(() => (import.meta.client ? window.location.origin : '') + '/settings/mcp')

const steps = computed(() => {
  const url = serverUrl.value
  return {
    'claude': [
      { action: { href: CLAUDE_CONNECTORS_URL, label: 'open_claude' } },
      { ui: ['+ Add', 'Add custom connector'] },
      { ui: ['Formy', 'Continue'], copy: 'url' },
      { ui: ['Continue', 'OAuth client', 'Use Claude\'s published identity', 'Add'] },
      { ui: ['Connect'] },
      { ui: ['+', 'Connectors'] },
    ],
    // OpenAI's current Plugins flow needs no developer mode; the note keeps
    // the older path for accounts that still show it.
    'chatgpt': [
      { ui: ['Plugins', '+', 'Add custom MCP server'], action: { href: CHATGPT_PLUGINS_URL, label: 'open_plugins' } },
      { ui: ['Formy', 'Connection', 'OAuth'], copy: 'url' },
      { ui: ['I understand and want to continue', 'Create as a plugin'] },
      {},
      { ui: ['@'] },
    ],
    'cursor': [
      { ui: ['Install'], action: { href: cursorInstallUrl(url), label: 'add_cursor', install: true } },
      { ui: ['Connect'] },
      { ui: ['Agent'] },
    ],
    'vscode': [
      { ui: ['Install'], action: { href: vscodeInstallUrl(url), label: 'add_vscode', install: true } },
      { ui: ['Allow'] },
      { ui: ['Agent'] },
    ],
    'claude-code': [
      { copy: 'command', value: claudeCodeCommand(url) },
      { ui: ['/mcp', 'formy', 'Authenticate'] },
      {},
    ],
  }[vendor.value]
})

const extra = computed(() => ({
  'claude': { note: true, ui: ['Organization settings', 'Connectors', 'Add', 'Custom', 'Web', 'Connect'], href: CLAUDE_ORG_CONNECTORS_URL, label: 'open_claude_org' },
  'chatgpt': { note: true, ui: ['Plugins', 'Settings', 'Apps', 'Advanced settings', 'Developer mode'], href: CHATGPT_URL, label: 'open_chatgpt' },
  'cursor': { fallback: { path: '~/.cursor/mcp.json', value: cursorConfig(serverUrl.value), label: 'mcp.connect.config_label', block: true } },
  'vscode': { fallback: { path: '', value: vscodeCommand(serverUrl.value), label: 'mcp.connect.command_label' } },
  'claude-code': null,
}[vendor.value]))

// Vendor UI labels stay in the vendor's own (English) wording and direction,
// isolated inside the translated sentence.
function withUi(messageKey, labels = []) {
  const marks = Object.fromEntries((labels || []).map((_, i) => [`ui${i}`, `\u0000${i}\u0000`]))
  return t(messageKey, marks).split('\u0000').map((text, i) => (i % 2
    ? { ui: labels[Number(text)] }
    : { text })).filter(part => part.ui || part.text)
}

</script>
