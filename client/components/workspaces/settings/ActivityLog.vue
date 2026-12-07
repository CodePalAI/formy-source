<template>
  <div class="space-y-4">
    <div>
      <h3 class="text-lg font-medium text-neutral-900">
        {{ t('workspaces.settings.activity_log.title') }}
      </h3>
      <p class="mt-1 text-sm text-neutral-500">
        {{ t('workspaces.settings.activity_log.description') }}
      </p>
    </div>

    <!--
      Deliberately shown above the rows rather than tucked into a tooltip. The
      log is read by people deciding whether Formy is safe for sensitive
      answers, and the honest boundaries of it — no answer content, no record
      of reads — are what they are actually asking about. Burying that would
      let the screen imply an access log we do not have.
    -->
    <UAlert
      icon="i-heroicons-information-circle"
      color="neutral"
      variant="soft"
      :description="t('workspaces.settings.activity_log.scope_note')"
    />

    <UAlert
      v-if="error"
      icon="i-heroicons-exclamation-triangle"
      color="error"
      variant="soft"
      :description="t('workspaces.settings.activity_log.load_failed')"
    />

    <div
      v-if="loading && !entries.length"
      class="py-8 flex justify-center"
    >
      <Loader class="h-5 w-5 text-neutral-400" />
    </div>

    <p
      v-else-if="!entries.length && !error"
      class="py-8 text-center text-sm text-neutral-500"
    >
      {{ t('workspaces.settings.activity_log.empty') }}
    </p>

    <ul
      v-else
      class="divide-y divide-neutral-200 border border-neutral-200 rounded-lg overflow-hidden"
    >
      <li
        v-for="entry in entries"
        :key="entry.id"
        class="px-4 py-3 flex items-start justify-between gap-4 bg-white"
      >
        <div class="min-w-0">
          <p class="text-sm font-medium text-neutral-900">
            {{ actionLabel(entry) }}
          </p>
          <p
            v-if="entry.context?.form_title"
            class="text-sm text-neutral-500 truncate"
          >
            {{ entry.context.form_title }}
          </p>
        </div>

        <div class="shrink-0 text-end">
          <p class="text-sm text-neutral-700">
            {{ actorLabel(entry) }}
          </p>
          <time
            class="text-xs text-neutral-400"
            :datetime="entry.occurred_at"
          >
            {{ formatDate(entry.occurred_at) }}
          </time>
        </div>
      </li>
    </ul>

    <div
      v-if="nextPage"
      class="flex justify-center"
    >
      <UButton
        variant="outline"
        color="neutral"
        :loading="loading"
        @click="load(nextPage)"
      >
        {{ t('workspaces.settings.activity_log.load_more') }}
      </UButton>
    </div>
  </div>
</template>

<script setup>
import { formatDateTime } from '~/lib/utils.js'
import { isPathSegment, pathSegment } from '~/lib/api/path-segment.js'
import { ltr } from '~/lib/bidi.js'
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import Loader from '~/components/global/Loader.vue'

const { t, te, locale } = useI18n()
const { current: workspace } = useCurrentWorkspace()

const entries = ref([])
const loading = ref(false)
const error = ref(false)
const nextPage = ref(null)

/**
 * The server sends an action key, never a rendered sentence, so the log reads
 * in the viewer's language rather than in the English the observers write for
 * operators. An unknown key falls back to the key itself: a new action showing
 * up untranslated is a visible bug, whereas silently dropping the row would
 * hide activity from the person the log exists for.
 */
function actionLabel(entry) {
  const key = `workspaces.settings.activity_log.actions.${entry.action}`
  return te(key) ? t(key) : entry.action
}

/**
 * `member` is the only actor the API names. The other three arrive as
 * categories precisely so this screen cannot render an identity it was never
 * given — see ActivityLogResource.
 */
function actorLabel(entry) {
  const actor = entry.actor ?? {}

  if (actor.type === 'member' && actor.name) {
    return actor.name
  }

  return t(`workspaces.settings.activity_log.actor.${actor.type ?? 'system'}`)
}

function formatDate(value) {
  if (!value) return ''

  // A timestamp is a left-to-right run. Dropped into the Hebrew log it would
  // otherwise reorder around the surrounding text, so isolate it like the
  // other date columns in the app do.
  return ltr(
    formatDateTime(value, locale.value === 'he' ? 'he-IL' : 'en-GB', {
      dateStyle: 'short',
      timeStyle: 'short',
    }),
  )
}

function load(page = 1) {
  if (!isPathSegment(workspace.value?.id)) return

  loading.value = true
  error.value = false

  opnFetch(`/open/workspaces/${pathSegment(workspace.value.id)}/activity-log`, {
    query: { page },
  })
    .then((response) => {
      const rows = response?.data ?? []
      entries.value = page === 1 ? rows : [...entries.value, ...rows]

      const meta = response?.meta ?? {}
      nextPage.value = meta.current_page < meta.last_page ? meta.current_page + 1 : null
    })
    .catch(() => {
      error.value = true
    })
    .finally(() => {
      loading.value = false
    })
}

watch(
  () => workspace.value?.id,
  (id) => {
    if (id) {
      entries.value = []
      load(1)
    }
  },
  { immediate: true },
)
</script>
