<template>
  <UPopover
    v-if="visible"
    v-model:open="open"
    :content="{ side: 'bottom', align: 'start' }"
  >
    <button
      type="button"
      class="inline-flex max-w-full items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium text-ink-700 t-fast hover:bg-ink-50 hover:text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
      :aria-label="t('studio.switcher.aria', { name: workspace?.name ?? '' })"
      data-testid="studio-workspace-switcher"
    >
      <WorkspaceIcon
        v-if="workspace"
        :workspace="workspace"
        size="size-5"
      />
      <bdi class="max-w-48 truncate">{{ workspace?.name }}</bdi>
      <UIcon
        name="i-heroicons-chevron-up-down"
        class="h-4 w-4 shrink-0 text-ink-400"
        aria-hidden="true"
      />
    </button>

    <template #content>
      <div
        class="w-[min(18rem,calc(100vw-2rem))] p-1"
        data-testid="studio-workspace-switcher-menu"
      >
        <p class="px-2 pb-1 pt-1.5 text-xs font-medium text-ink-500">
          {{ t('studio.switcher.title') }}
        </p>
        <ul class="max-h-72 overflow-y-auto overscroll-contain">
          <li
            v-for="item in listed"
            :key="item.id"
          >
            <button
              type="button"
              class="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-start text-sm text-ink-800 t-fast hover:bg-ink-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
              :aria-current="item.id === workspace?.id ? 'true' : undefined"
              :data-testid="`studio-workspace-option-${item.id}`"
              @click="switchTo(item)"
            >
              <WorkspaceIcon
                :workspace="item"
                size="size-5"
              />
              <bdi class="min-w-0 flex-1 truncate">{{ item.name }}</bdi>
              <UIcon
                v-if="item.id === workspace?.id"
                name="i-heroicons-check"
                class="h-4 w-4 shrink-0 text-brand-600"
                aria-hidden="true"
              />
            </button>
          </li>
        </ul>
        <p
          v-if="pending"
          class="flex items-center gap-2 px-2 py-1.5 text-xs text-ink-500"
          role="status"
          data-testid="studio-workspace-switcher-checking"
        >
          <UIcon
            name="i-heroicons-arrow-path"
            class="h-3.5 w-3.5 shrink-0 animate-spin motion-reduce:animate-none"
            aria-hidden="true"
          />
          {{ t('studio.switcher.checking') }}
        </p>
        <p
          v-else-if="listed.length < 2"
          class="px-2 py-1.5 text-xs text-ink-500"
          data-testid="studio-workspace-switcher-none"
        >
          {{ t('studio.switcher.none') }}
        </p>
      </div>
    </template>
  </UPopover>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useQueries } from '@tanstack/vue-query'
import WorkspaceIcon from '~/components/workspaces/WorkspaceIcon.vue'
import { studioApi } from '~/api/studio'
import { useAppStore } from '~/stores/app'
import { useCurrentWorkspace } from '~/composables/query/useCurrentWorkspace'
import { useWorkspaces } from '~/composables/query/useWorkspaces.js'
import { studioSectionFor } from '~/lib/studio/sections'

/**
 * The studio's own workspace switch: the other workspaces where the studio
 * is open to this person, and a switch that stays in the studio, on the same
 * section, rather than going back to the dashboard as the sidebar's does.
 *
 * Which workspaces have the studio is the same per-workspace access answer
 * the gate keeps for the session. A handful are asked up front, so the switch
 * shows only when there is somewhere to go; with many workspaces they are
 * asked when the menu first opens.
 */
const EAGER_LIMIT = 6

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const appStore = useAppStore()
const { current: workspace } = useCurrentWorkspace()
const { data: workspaces } = useWorkspaces().list()

const open = ref(false)
const all = computed(() => workspaces.value ?? [])
const others = computed(() => all.value.filter(item => item.id !== workspace.value?.id))
const eager = computed(() => all.value.length <= EAGER_LIMIT)

const checks = useQueries({
  queries: computed(() => others.value.map(item => ({
    queryKey: ['studio', item.id, 'access'],
    queryFn: ({ signal }) => studioApi.access(item.id, { signal }),
    enabled: import.meta.client && (eager.value || open.value),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: Number.POSITIVE_INFINITY,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  }))),
})

const enabledOthers = computed(() => others.value.filter((item, index) => checks.value[index]?.data?.enabled === true))
const pending = computed(() => checks.value.some(check => check.isPending && check.fetchStatus !== 'idle'))
const listed = computed(() => (workspace.value ? [workspace.value, ...enabledOthers.value] : enabledOthers.value))

// Up front, only once another workspace is known to have the studio; asked on
// opening, whenever there are others to ask about.
const visible = computed(() => Boolean(workspace.value) && others.value.length > 0
  && (eager.value ? enabledOthers.value.length > 0 : true))

function switchTo(target) {
  open.value = false
  if (!workspace.value || target.id === workspace.value.id) return
  const destination = studioSectionFor(String(route.name ?? ''), target)
  appStore.setCurrentId(target.id)
  if (router.resolve(destination).fullPath !== route.fullPath) router.push(destination)
}
</script>
