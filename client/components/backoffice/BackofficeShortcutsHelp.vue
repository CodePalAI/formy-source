<template>
  <UModal
    v-model:open="open"
    :title="t('admin.backoffice.shortcuts.title')"
    :description="t('admin.backoffice.shortcuts.description')"
    :ui="{ content: 'sm:max-w-lg' }"
  >
    <template #body>
      <div class="space-y-5">
        <section
          v-for="section in sections"
          :key="section.id"
        >
          <h3 class="mb-2 text-xs font-semibold tracking-wide text-neutral-500 uppercase">
            {{ section.label }}
          </h3>
          <ul class="divide-y divide-neutral-100 dark:divide-neutral-800">
            <li
              v-for="row in section.rows"
              :key="row.label"
              class="flex items-center justify-between gap-4 py-2"
            >
              <span class="min-w-0 text-sm text-neutral-700 dark:text-neutral-200">
                {{ row.label }}
              </span>
              <span
                class="flex shrink-0 items-center gap-1"
                dir="ltr"
              >
                <template
                  v-for="(key, index) in row.keys"
                  :key="index"
                >
                  <span
                    v-if="key === 'then'"
                    class="text-xs text-neutral-400"
                  >{{ t('admin.backoffice.shortcuts.then') }}</span>
                  <UKbd
                    v-else
                    :value="key"
                  />
                </template>
              </span>
            </li>
          </ul>
        </section>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { computed } from 'vue'

/**
 * The `?` cheatsheet. Discoverability is the whole point of shortcuts: a
 * binding nobody knows about is dead weight, so the console advertises them
 * here and via the hint in the header.
 *
 * Key glyphs render LTR even under the Hebrew (RTL) UI — `⌘ K` reversed to
 * `K ⌘` reads as a different chord.
 */
const open = defineModel('open', { type: Boolean, default: false })

const { t } = useI18n()

// `⌘` on Apple platforms, `Ctrl` elsewhere. Falls back to Ctrl during SSR,
// where there is no navigator to ask.
const isApple = computed(() => {
  if (!import.meta.client) return false
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '')
})

const modifier = computed(() => (isApple.value ? '⌘' : 'Ctrl'))

const sections = computed(() => [
  {
    id: 'general',
    label: t('admin.backoffice.shortcuts.section_general'),
    rows: [
      { label: t('admin.backoffice.shortcuts.palette'), keys: [modifier.value, 'K'] },
      { label: t('admin.backoffice.shortcuts.search'), keys: ['/'] },
      { label: t('admin.backoffice.shortcuts.refresh'), keys: ['R'] },
      { label: t('admin.backoffice.shortcuts.help'), keys: ['?'] },
    ],
  },
  {
    id: 'navigation',
    label: t('admin.backoffice.shortcuts.section_navigation'),
    rows: [
      { label: t('admin.backoffice.nav.overview'), keys: ['G', 'then', 'O'] },
      { label: t('admin.backoffice.nav.analytics'), keys: ['G', 'then', 'A'] },
      { label: t('admin.backoffice.nav.users'), keys: ['G', 'then', 'U'] },
      { label: t('admin.backoffice.nav.subscriptions'), keys: ['G', 'then', 'S'] },
      { label: t('admin.backoffice.nav.workspaces'), keys: ['G', 'then', 'W'] },
      { label: t('admin.backoffice.nav.forms'), keys: ['G', 'then', 'F'] },
      { label: t('admin.backoffice.nav.audit'), keys: ['G', 'then', 'D'] },
      { label: t('admin.backoffice.nav.alerts'), keys: ['G', 'then', 'R'] },
      { label: t('admin.backoffice.nav.lookup'), keys: ['G', 'then', 'L'] },
    ],
  },
])
</script>
