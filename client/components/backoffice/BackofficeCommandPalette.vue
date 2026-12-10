<template>
  <UModal
    v-model:open="isOpen"
    :ui="{ content: 'sm:max-w-2xl' }"
    :aria-label="t('admin.backoffice.palette.title')"
  >
    <template #content>
      <UCommandPalette
        v-model:search-term="term"
        :groups="groups"
        :loading="isPending"
        :placeholder="t('admin.backoffice.palette.placeholder')"
        :fuse="{ resultLimit: 8 }"
        :close="{ 'aria-label': t('admin.backoffice.palette.close') }"
        data-testid="backoffice-palette"
        @update:open="isOpen = $event"
      >
        <template #empty>
          <div class="px-4 py-8 text-center">
            <UIcon
              :name="hasTerm ? 'i-heroicons-magnifying-glass' : 'i-heroicons-command-line'"
              class="mx-auto size-7 text-neutral-300 dark:text-neutral-600"
              aria-hidden="true"
            />
            <p class="mt-3 text-sm text-neutral-500">
              {{ hasTerm ? t('admin.backoffice.palette.no_results', { term }) : t('admin.backoffice.palette.hint') }}
            </p>
            <p
              v-if="!hasTerm"
              class="mt-1 text-xs text-neutral-400"
            >
              {{ t('admin.backoffice.palette.min_chars', { count: BACKOFFICE_SEARCH_MIN_LENGTH }) }}
            </p>
          </div>
        </template>
      </UCommandPalette>
    </template>
  </UModal>
</template>

<script setup>
import { joinIdentity, userPhoneDisplay } from '~/lib/backoffice/phone.js'
import { computed, ref, watch } from 'vue'
import { BACKOFFICE_SEARCH_MIN_LENGTH, useBackofficeSearch } from '~/composables/query/useBackoffice.js'

/**
 * `Cmd/Ctrl+K` console-wide jump bar.
 *
 * Three things make this more than a search box. It reaches across entities —
 * one term returns users, forms and workspaces together, so an operator holding
 * only an email does not have to guess which tab owns the answer. It remembers
 * where you have been, because support work is repetitive and the same handful
 * of records get re-opened all day. And when nothing matches exactly it still
 * offers to run the term as a filter on a full tab, so the palette is never a
 * dead end.
 *
 * Server-backed groups are marked `ignoreFilter` so the palette renders exactly
 * what the API ranked; re-filtering already-filtered results client-side with
 * Fuse would silently drop valid matches (an email search for "co.il" fails
 * Fuse's threshold even though the server matched it).
 */
const props = defineProps({
  tabs: {
    type: Array,
    default: () => [],
  },
})

const { t } = useI18n()
const router = useRouter()
const { isOpen, close } = useBackofficeCommandPalette()
const { recents, load: loadRecents, remember, clear: clearRecents } = useBackofficeRecents()

const term = ref('')
const debouncedTerm = ref('')
let debounceTimer = null

const hasTerm = computed(() => term.value.trim().length >= BACKOFFICE_SEARCH_MIN_LENGTH)

watch(term, (value) => {
  if (debounceTimer) clearTimeout(debounceTimer)
  const next = String(value || '').trim()

  // Clearing is applied immediately: waiting 200ms to *stop* searching leaves a
  // stale result set on screen under an empty input.
  if (next.length < BACKOFFICE_SEARCH_MIN_LENGTH) {
    debouncedTerm.value = ''
    return
  }

  debounceTimer = setTimeout(() => {
    debouncedTerm.value = next
  }, 200)
})

const { data: results, isFetching } = useBackofficeSearch(debouncedTerm)

// `isFetching` alone would spin while a cached result is being revalidated.
// Only show the loader when there is nothing to display for the current term.
const isPending = computed(() => isFetching.value && debouncedTerm.value !== (results.value?.query || ''))

// Reset between openings so the palette always starts from a clean slate, and
// pull the persisted recents in on first open (never during SSR).
watch(isOpen, (open) => {
  if (open) {
    loadRecents()
    return
  }
  term.value = ''
  debouncedTerm.value = ''
  if (debounceTimer) clearTimeout(debounceTimer)
})

function go(to, entry) {
  if (entry) remember(entry)
  close()
  router.push(to)
}

const navigationItems = computed(() => props.tabs.map((tab) => ({
  id: `nav-${tab.to}`,
  label: tab.label,
  icon: tab.icon,
  suffix: t('admin.backoffice.palette.suffix_tab'),
  onSelect: () => go(tab.to),
})))

const recentItems = computed(() => recents.value.map((entry) => ({
  id: `recent-${entry.id}`,
  label: entry.label,
  suffix: entry.suffix,
  icon: entry.icon || 'i-heroicons-clock',
  onSelect: () => go(entry.to, entry),
})))

const userItems = computed(() => (results.value?.users || []).map((user) => ({
  id: `user-${user.id}`,
  label: user.name || user.email,
  // The number is shown because it is often what was typed: a phone search
  // that lists only emails gives no hint why each row matched.
  suffix: joinIdentity(user.email, userPhoneDisplay(user)),
  icon: user.is_blocked
    ? 'i-heroicons-no-symbol'
    : (user.is_verified ? 'i-heroicons-user' : 'i-heroicons-envelope'),
  onSelect: () => go(
    `/admin/lookup?identifier=${encodeURIComponent(user.email)}`,
    {
      id: `user-${user.id}`,
      label: user.name || user.email,
      suffix: user.email,
      icon: 'i-heroicons-user',
      to: `/admin/lookup?identifier=${encodeURIComponent(user.email)}`,
    },
  ),
})))

const formItems = computed(() => (results.value?.forms || []).map((form) => ({
  id: `form-${form.id}`,
  label: form.title || form.slug,
  suffix: form.workspace || form.slug,
  icon: 'i-heroicons-document-text',
  onSelect: () => go(
    `/admin/forms/${encodeURIComponent(form.slug)}`,
    {
      id: `form-${form.id}`,
      label: form.title || form.slug,
      suffix: form.workspace || form.slug,
      icon: 'i-heroicons-document-text',
      to: `/admin/forms/${encodeURIComponent(form.slug)}`,
    },
  ),
})))

const workspaceItems = computed(() => (results.value?.workspaces || []).map((workspace) => ({
  id: `workspace-${workspace.id}`,
  label: workspace.name,
  suffix: t('admin.backoffice.palette.suffix_forms', { count: workspace.forms_count ?? 0 }),
  icon: 'i-heroicons-rectangle-stack',
  onSelect: () => go(`/admin/workspaces?q=${encodeURIComponent(workspace.name)}`),
})))

/**
 * Escape hatches so a term that returned nothing (or too little) still leads
 * somewhere: run it as the corresponding tab's own filter.
 */
const jumpItems = computed(() => {
  if (!hasTerm.value) return []
  const encoded = encodeURIComponent(term.value.trim())

  return [
    {
      id: 'jump-users',
      label: t('admin.backoffice.palette.jump_users', { term: term.value.trim() }),
      icon: 'i-heroicons-users',
      onSelect: () => go(`/admin/users?q=${encoded}`),
    },
    {
      id: 'jump-forms',
      label: t('admin.backoffice.palette.jump_forms', { term: term.value.trim() }),
      icon: 'i-heroicons-document-text',
      onSelect: () => go(`/admin/forms?q=${encoded}`),
    },
    {
      id: 'jump-audit',
      label: t('admin.backoffice.palette.jump_audit', { term: term.value.trim() }),
      icon: 'i-heroicons-clipboard-document-list',
      onSelect: () => go(`/admin/audit?q=${encoded}`),
    },
  ]
})

const groups = computed(() => {
  const list = []

  if (!hasTerm.value && recentItems.value.length) {
    list.push({
      id: 'recent',
      label: t('admin.backoffice.palette.group_recent'),
      items: recentItems.value,
      ignoreFilter: true,
    })
  }

  if (navigationItems.value.length) {
    list.push({
      id: 'navigation',
      label: t('admin.backoffice.palette.group_navigation'),
      items: navigationItems.value,
    })
  }

  if (userItems.value.length) {
    list.push({
      id: 'users',
      label: t('admin.backoffice.palette.group_users'),
      items: userItems.value,
      ignoreFilter: true,
    })
  }

  if (formItems.value.length) {
    list.push({
      id: 'forms',
      label: t('admin.backoffice.palette.group_forms'),
      items: formItems.value,
      ignoreFilter: true,
    })
  }

  if (workspaceItems.value.length) {
    list.push({
      id: 'workspaces',
      label: t('admin.backoffice.palette.group_workspaces'),
      items: workspaceItems.value,
      ignoreFilter: true,
    })
  }

  if (jumpItems.value.length) {
    list.push({
      id: 'jump',
      label: t('admin.backoffice.palette.group_jump'),
      items: jumpItems.value,
      ignoreFilter: true,
    })
  }

  if (!hasTerm.value && recentItems.value.length) {
    list.push({
      id: 'manage',
      label: t('admin.backoffice.palette.group_manage'),
      items: [{
        id: 'clear-recents',
        label: t('admin.backoffice.palette.clear_recents'),
        icon: 'i-heroicons-trash',
        onSelect: () => clearRecents(),
      }],
      ignoreFilter: true,
    })
  }

  return list
})
</script>
