<template>
  <UModal
    :open="open"
    :title="t('admin.backoffice.enterprise.studio.profile.title', { name: workspace?.name ?? '' })"
    :description="t('admin.backoffice.enterprise.studio.profile.description')"
    @update:open="emit('update:open', $event)"
  >
    <template #body>
      <div
        v-if="query.isLoading.value"
        class="space-y-3"
        aria-busy="true"
      >
        <USkeleton
          v-for="index in 4"
          :key="index"
          class="h-20 w-full"
        />
      </div>
      <UAlert
        v-else-if="query.isError.value"
        color="error"
        variant="subtle"
        icon="i-heroicons-exclamation-triangle"
        :title="t('admin.backoffice.enterprise.studio.profile.load_error')"
      />
      <form
        v-else
        class="space-y-4"
        data-testid="enterprise-studio-profile-form"
        @submit.prevent="submit"
      >
        <UFormField
          v-for="list in PROFILE_LISTS"
          :key="list"
          :label="t(`studio.profile.lists.${list}.title`)"
          :hint="t('studio.profile.count', { count: number(entries[list].length, locale), max: number(limit(list), locale) })"
          :description="list === 'protected_phrases' && protectionOff ? t('admin.backoffice.enterprise.studio.profile.protection_off') : undefined"
          :help="t('admin.backoffice.enterprise.studio.profile.one_per_line')"
          :error="problemMessage(list)"
        >
          <UTextarea
            v-model="form[list]"
            :dir="fieldDir(form[list])"
            :rows="3"
            autoresize
            :maxrows="10"
            :placeholder="list === 'examples' ? defaultExamples : undefined"
            class="w-full"
            :data-testid="`enterprise-studio-profile-${list}`"
          />
        </UFormField>

        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField :label="t('studio.profile.emblem.title')">
            <USelect
              v-model="form.logo"
              :items="logoItems"
              value-key="value"
              class="w-full"
              data-testid="enterprise-studio-profile-logo"
            />
          </UFormField>
          <UFormField
            :label="t('admin.backoffice.enterprise.studio.profile.logo_alt')"
            :help="t('admin.backoffice.enterprise.studio.profile.logo_alt_help')"
          >
            <UInput
              v-model="form.logo_alt_he"
              :dir="fieldDir(form.logo_alt_he)"
              class="w-full"
              :disabled="form.logo === NONE"
              data-testid="enterprise-studio-profile-logo-alt"
            />
          </UFormField>
        </div>

        <section
          v-if="equivalents.length"
          class="space-y-1"
          aria-labelledby="enterprise-studio-profile-equivalents-title"
          data-testid="enterprise-studio-profile-equivalents"
        >
          <h3
            id="enterprise-studio-profile-equivalents-title"
            class="text-sm font-medium text-neutral-900 dark:text-neutral-100"
          >
            {{ t('admin.backoffice.enterprise.studio.profile.equivalents_title') }}
          </h3>
          <p class="text-xs text-neutral-500">
            {{ t('admin.backoffice.enterprise.studio.profile.equivalents_help') }}
          </p>
          <ul class="divide-y divide-neutral-100 rounded-md border border-neutral-200 text-sm dark:divide-neutral-800 dark:border-neutral-800">
            <li
              v-for="pair in equivalents"
              :key="`${pair.he}|${pair.ar}`"
              class="flex flex-wrap items-baseline gap-x-2 px-3 py-1.5 [overflow-wrap:anywhere]"
            >
              <bdi lang="he">{{ pair.he }}</bdi>
              <span
                class="text-neutral-400"
                aria-hidden="true"
              >·</span>
              <bdi lang="ar">{{ pair.ar }}</bdi>
            </li>
          </ul>
        </section>

        <UAlert
          v-if="submitError"
          color="error"
          variant="subtle"
          :title="submitError"
        />
      </form>
    </template>

    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton
          color="neutral"
          variant="ghost"
          @click="emit('update:open', false)"
        >
          {{ t('admin.backoffice.enterprise.actions.cancel') }}
        </UButton>
        <UButton
          :loading="saving"
          :disabled="!canSubmit"
          data-testid="enterprise-studio-profile-save"
          @click="submit"
        >
          {{ t('admin.backoffice.enterprise.studio.profile.save') }}
        </UButton>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import {
  useBackofficeEnterpriseMutations,
  useBackofficeEnterpriseStudioProfile,
} from '~/composables/query/useBackofficeEnterprise.js'
import { number } from '~/lib/backoffice/enterprise.js'
import { fieldDir } from '~/lib/bidi.js'
import { PROFILE_LISTS, profileLines, profileListProblem, profileText, sameProfileList } from '~/lib/studio/profile'

/**
 * One linked workspace's studio profile, as Formy's staff set it: the three
 * lists its admins can also edit, and the emblem only staff choose (one the
 * studio ships). An emptied list goes back to the default there.
 */
const props = defineProps({
  open: { type: Boolean, default: false },
  customerSlug: { type: String, required: true },
  workspace: { type: Object, default: null },
})
const emit = defineEmits(['update:open'])

const NONE = '__none'

const { t, locale } = useI18n()
const alert = useAlert()
const saving = ref(false)
const submitError = ref('')

const query = useBackofficeEnterpriseStudioProfile(
  computed(() => props.customerSlug),
  computed(() => (props.open ? props.workspace?.workspace_id : null)),
)
const { updateStudioProfile } = useBackofficeEnterpriseMutations()

const form = reactive({ examples: '', protected_phrases: '', terms: '', logo: NONE, logo_alt_he: '' })
const stored = computed(() => query.data.value?.profile ?? null)
/** Switched off from the command line: an empty list stored, not a missing one. */
const protectionOff = computed(() => Array.isArray(stored.value?.protected_phrases) && stored.value.protected_phrases.length === 0)
const defaultExamples = computed(() => profileText(query.data.value?.defaults?.examples))
/** The names in Hebrew and Arabic, set from the command line: shown, never sent from here. */
const equivalents = computed(() => (Array.isArray(query.data.value?.equivalents) ? query.data.value.equivalents : []))

function reset() {
  const profile = stored.value
  for (const list of PROFILE_LISTS) form[list] = profileText(profile?.[list])
  form.logo = profile?.logo ?? NONE
  form.logo_alt_he = profile?.logo_alt_he ?? ''
  submitError.value = ''
}

watch([() => props.open, stored], ([isOpen]) => {
  if (isOpen) reset()
}, { immediate: true })

const entries = computed(() => Object.fromEntries(PROFILE_LISTS.map(list => [list, profileLines(form[list])])))
const lengthLimit = computed(() => Number(query.data.value?.limits?.length ?? 200))

function limit(list) {
  return Number(query.data.value?.limits?.[list] ?? 0)
}

const problems = computed(() => Object.fromEntries(PROFILE_LISTS.map(list => [
  list,
  profileListProblem(entries.value[list], limit(list), lengthLimit.value),
])))

function problemMessage(list) {
  const problem = problems.value[list]
  if (problem?.kind === 'too_many') return t('studio.profile.errors.too_many', { max: number(problem.max, locale.value) })
  if (problem?.kind === 'too_long') return t('studio.profile.errors.too_long', { line: number(problem.line, locale.value), max: number(problem.max, locale.value) })
  return undefined
}

/** The emblems the studio ships, by name; one added server-side shows its key until it is named here. */
const LOGO_LABELS = {
  'builtin:btl_emblem': 'admin.backoffice.enterprise.studio.profile.logos.btl_emblem',
}

const logoItems = computed(() => [
  { value: NONE, label: t('admin.backoffice.enterprise.studio.profile.no_logo') },
  ...(query.data.value?.logos ?? []).map(key => ({ value: key, label: LOGO_LABELS[key] ? t(LOGO_LABELS[key]) : key })),
])

/** Only what changed is sent, so a list nobody touched keeps the default it may be on. */
const changes = computed(() => {
  const profile = stored.value
  const result = {}
  for (const list of PROFILE_LISTS) {
    if (!sameProfileList(entries.value[list], profile?.[list])) result[list] = entries.value[list]
  }
  const logo = form.logo === NONE ? null : form.logo
  if (logo !== (profile?.logo ?? null)) result.logo = logo
  const alt = logo === null ? null : (form.logo_alt_he.trim() || null)
  if (alt !== (profile?.logo_alt_he ?? null)) result.logo_alt_he = alt
  return result
})

const canSubmit = computed(() => Boolean(stored.value)
  && !saving.value
  && Object.keys(changes.value).length > 0
  && PROFILE_LISTS.every(list => problems.value[list] === null))

function submit() {
  if (!canSubmit.value) return
  saving.value = true
  submitError.value = ''
  updateStudioProfile.mutateAsync({ slug: props.customerSlug, workspaceId: props.workspace.workspace_id, data: changes.value })
    .then(() => {
      alert.success(t('admin.backoffice.enterprise.studio.profile.saved'))
      emit('update:open', false)
    })
    .catch((error) => {
      const errors = error?.data?.errors
      const first = errors ? Object.values(errors).flat()[0] : null
      submitError.value = String(first || error?.data?.message || t('admin.backoffice.enterprise.studio.profile.save_failed'))
    })
    .finally(() => { saving.value = false })
}
</script>
