<template>
  <div data-testid="studio-profile">
    <header class="mb-5">
      <h1 class="sr-only">{{ t('studio.profile.title') }}</h1>
      <p class="max-w-2xl text-sm leading-6 text-ink-600 text-balance">{{ t('studio.profile.subtitle') }}</p>
    </header>

    <div v-if="query.isLoading.value" class="space-y-4" aria-busy="true">
      <USkeleton v-for="index in 3" :key="index" class="h-40 w-full rounded-2xl" />
    </div>

    <DashboardErrorState
      v-else-if="!data"
      :title="t('studio.profile.load_error')"
      :loading="query.isFetching.value"
      @retry="query.refetch()"
    />

    <form v-else class="space-y-4" novalidate data-testid="studio-profile-form" @submit.prevent="submit">
      <UAlert
        v-if="!canEdit"
        icon="i-heroicons-lock-closed"
        color="neutral"
        variant="soft"
        :title="t('studio.profile.read_only.title')"
        :description="t('studio.profile.read_only.body')"
        data-testid="studio-profile-read-only"
      />

      <section
        v-for="list in LISTS"
        :key="list"
        class="rounded-2xl border border-ink-100 bg-white p-5"
        :data-testid="`studio-profile-${list}`"
      >
        <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h2 class="text-base font-semibold text-ink-900">
            <label :for="`studio-profile-${list}-input`">{{ t(`studio.profile.lists.${list}.title`) }}</label>
          </h2>
          <span
            class="text-xs tabular-nums"
            :class="checks[list].tooMany ? 'font-medium text-red-600' : 'text-ink-500'"
            :data-testid="`studio-profile-${list}-count`"
          >
            {{ t('studio.profile.count', { count: formatCount(entries[list].length), max: formatCount(limit(list)) }) }}
          </span>
        </div>
        <p :id="`studio-profile-${list}-help`" class="mt-1 max-w-2xl text-sm leading-6 text-ink-600 text-pretty">
          {{ t(`studio.profile.lists.${list}.help`) }}
        </p>

        <UTextarea
          v-if="canEdit"
          :id="`studio-profile-${list}-input`"
          v-model="drafts[list]"
          :dir="fieldDir(drafts[list])"
          class="mt-3 w-full"
          :rows="list === 'examples' ? 4 : 5"
          autoresize
          :maxrows="16"
          :color="checks[list].message ? 'error' : undefined"
          :highlight="Boolean(checks[list].message)"
          :aria-invalid="checks[list].message ? 'true' : undefined"
          :aria-describedby="`studio-profile-${list}-help studio-profile-${list}-hint`"
          :data-testid="`studio-profile-${list}-input`"
        />
        <ul
          v-else-if="entries[list].length"
          :id="`studio-profile-${list}-input`"
          class="mt-3 space-y-1.5 text-sm text-ink-800"
          :data-testid="`studio-profile-${list}-list`"
        >
          <li v-for="(entry, index) in entries[list]" :key="index" class="rounded-lg bg-ink-50 px-3 py-1.5">{{ entry }}</li>
        </ul>

        <p v-if="checks[list].message" class="mt-1.5 text-sm text-red-600" role="alert" :data-testid="`studio-profile-${list}-error`">
          {{ checks[list].message }}
        </p>

        <div :id="`studio-profile-${list}-hint`" class="mt-2 text-xs leading-5 text-ink-500">
          <template v-if="canEdit">{{ t('studio.profile.one_per_line', { max: formatCount(lengthLimit) }) }}</template>
          <template v-if="!entries[list].length">
            <p :class="{ 'mt-1': canEdit }" :data-testid="`studio-profile-${list}-empty`">{{ emptyNote(list) }}</p>
            <ul v-if="list === 'examples' && defaults.length" class="mt-1 list-disc space-y-0.5 ps-5">
              <li v-for="example in defaults" :key="example">{{ example }}</li>
            </ul>
          </template>
        </div>
      </section>

      <section class="rounded-2xl border border-ink-100 bg-white p-5" data-testid="studio-profile-emblem">
        <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h2 class="text-base font-semibold text-ink-900">{{ t('studio.profile.emblem.title') }}</h2>
          <UBadge
            :color="data.profile.has_logo ? 'success' : 'neutral'"
            variant="subtle"
            :label="data.profile.has_logo ? t('studio.profile.emblem.set') : t('studio.profile.emblem.not_set')"
          />
        </div>
        <p class="mt-1 max-w-2xl text-sm leading-6 text-ink-600 text-pretty">{{ t('studio.profile.emblem.help') }}</p>
        <p v-if="data.profile.has_logo && data.profile.logo_alt_he" class="mt-2 text-sm text-ink-800">
          {{ t('studio.profile.emblem.alt', { alt: data.profile.logo_alt_he }) }}
        </p>
      </section>

      <div
        v-if="canEdit"
        class="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center justify-end gap-2 border-t border-ink-100 bg-white/95 px-1 py-3 backdrop-blur"
      >
        <p v-if="dirty" class="me-auto text-sm text-ink-600" aria-live="polite" data-testid="studio-profile-dirty">
          {{ t('studio.profile.unsaved') }}
        </p>
        <UButton
          v-if="dirty"
          color="neutral"
          variant="ghost"
          :label="t('studio.profile.discard')"
          :disabled="save.isPending.value"
          data-testid="studio-profile-discard"
          @click="reset"
        />
        <UButton
          type="submit"
          icon="i-heroicons-check"
          :label="t('studio.profile.save')"
          :loading="save.isPending.value"
          :disabled="!dirty || invalid"
          data-testid="studio-profile-save"
        />
      </div>
    </form>
  </div>
</template>

<script setup>
/**
 * The organisation profile the studio works with, for the admins of a
 * workspace an enterprise contract covers: the example questions under the
 * request bar, the statutory phrases a change of names keeps and the names
 * counted in every request. Each list is one entry per line; an empty list
 * goes back to the default. Everyone else with the studio reads it. The
 * emblem is Formy's staff's to set, so here it is only named.
 */
import { computed, reactive, watch } from 'vue'
import DashboardErrorState from '~/components/dashboard/states/DashboardErrorState.vue'
import { useStudioGate } from '~/composables/studio/useStudioGate'
import { useStudioProfile } from '~/composables/studio/useStudioProfile'
import { count as formatNumberLocal } from '~/lib/studio/format'
import { fieldDir } from '~/lib/bidi.js'
import { readableMessage, readableServerMessage } from '~/lib/server-message'
import { PROFILE_LISTS as LISTS, profileLines, profileListProblem, profileText, sameProfileList } from '~/lib/studio/profile'

definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

const { t, locale } = useI18n()
const { workspaceId } = useStudioGate()
const { query, data, canEdit, save } = useStudioProfile(workspaceId)

useChildBreadcrumbs(() => [{ label: t('studio.profile.title') }])
useOpnSeoMeta({ title: () => `${t('studio.profile.title')} · ${t('studio.title')}` })

const drafts = reactive({ examples: '', protected_phrases: '', terms: '' })
const serverErrors = reactive({ examples: '', protected_phrases: '', terms: '' })

function stored(list) {
  const value = data.value?.profile?.[list]
  return Array.isArray(value) ? value : []
}

function reset() {
  for (const list of LISTS) {
    drafts[list] = profileText(stored(list))
    serverErrors[list] = ''
  }
}

watch(data, reset, { immediate: true })

const entries = computed(() => Object.fromEntries(LISTS.map(list => [
  list,
  canEdit.value ? profileLines(drafts[list]) : stored(list),
])))

const defaults = computed(() => data.value?.defaults?.examples ?? [])
const lengthLimit = computed(() => Number(data.value?.limits?.length ?? 200))

function limit(list) {
  return Number(data.value?.limits?.[list] ?? 0)
}

const checks = computed(() => Object.fromEntries(LISTS.map((list) => {
  const problem = canEdit.value ? profileListProblem(entries.value[list], limit(list), lengthLimit.value) : null
  let message = serverErrors[list]
  if (problem?.kind === 'too_many') message = t('studio.profile.errors.too_many', { max: formatCount(problem.max) })
  if (problem?.kind === 'too_long') message = t('studio.profile.errors.too_long', { line: formatCount(problem.line), max: formatCount(problem.max) })
  return [list, { tooMany: problem?.kind === 'too_many', blocking: problem !== null, message }]
})))

const changed = computed(() => LISTS.filter(list => !sameProfileList(entries.value[list], stored(list))))

const dirty = computed(() => canEdit.value && changed.value.length > 0)
const invalid = computed(() => LISTS.some(list => checks.value[list].blocking))

for (const list of LISTS) {
  watch(() => drafts[list], () => { serverErrors[list] = '' })
}

/** What an empty list means. Phrases stored as an empty list (set from the command line) switch the protection off. */
function emptyNote(list) {
  if (list === 'protected_phrases' && Array.isArray(data.value?.profile?.protected_phrases) && !changed.value.includes(list)) {
    return t('studio.profile.lists.protected_phrases.off')
  }
  return t(`studio.profile.lists.${list}.empty`)
}

function formatCount(value) {
  return formatNumberLocal(value, locale.value)
}

function submit() {
  if (!dirty.value || invalid.value || save.isPending.value) return
  const changes = Object.fromEntries(changed.value.map(list => [list, entries.value[list]]))
  save.mutateAsync(changes)
    .then(() => useAlert().success(t('studio.profile.saved')))
    .catch((error) => {
      const errors = error?.data?.errors ?? {}
      let placed = false
      for (const [field, messages] of Object.entries(errors)) {
        const list = field.split('.')[0]
        const message = readableMessage(Array.isArray(messages) ? messages[0] : messages, { locale: locale.value })
        if (LISTS.includes(list) && message && !serverErrors[list]) {
          serverErrors[list] = message
          placed = true
        }
      }
      if (!placed) useAlert().error(readableServerMessage(error, { locale: locale.value }) || t('studio.profile.save_failed'))
    })
}
</script>
