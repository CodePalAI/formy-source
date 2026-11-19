<template>
  <details
    class="group rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900"
    data-testid="whatsapp-send-settings"
  >
    <summary class="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2.5 text-sm font-semibold text-neutral-900 sm:px-5 dark:text-neutral-100">
      <span>{{ t('admin.backoffice.whatsapp.settings.title') }}</span>
      <span class="flex items-center gap-2 text-xs font-normal text-neutral-500 dark:text-neutral-400">
        {{ summary }}
        <UIcon
          name="i-heroicons-chevron-down"
          class="size-4 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
          aria-hidden="true"
        />
      </span>
    </summary>

    <form
      class="grid gap-4 border-t border-neutral-200 px-4 py-4 sm:grid-cols-2 sm:px-5 lg:grid-cols-4 dark:border-neutral-800"
      @submit.prevent="save"
    >
      <UFormField
        :label="t('admin.backoffice.whatsapp.settings.delay')"
        :error="errors.delay_seconds"
      >
        <UInput
          v-model.number="draft.delay_seconds"
          type="number"
          min="0"
          max="86400"
          dir="ltr"
          class="w-full"
          data-testid="whatsapp-setting-delay"
        />
      </UFormField>
      <UFormField
        :label="t('admin.backoffice.whatsapp.settings.hourly_cap')"
        :error="errors.hourly_cap"
      >
        <UInput
          v-model.number="draft.hourly_cap"
          type="number"
          min="1"
          max="500"
          dir="ltr"
          class="w-full"
        />
      </UFormField>
      <UFormField
        :label="t('admin.backoffice.whatsapp.settings.daily_cap')"
        :error="errors.daily_cap"
      >
        <UInput
          v-model.number="draft.daily_cap"
          type="number"
          min="1"
          max="5000"
          dir="ltr"
          class="w-full"
        />
      </UFormField>
      <UFormField
        :label="t('admin.backoffice.whatsapp.settings.dedupe_days')"
        :error="errors.dedupe_days"
      >
        <UInput
          v-model.number="draft.dedupe_days"
          type="number"
          min="0"
          max="365"
          dir="ltr"
          class="w-full"
        />
      </UFormField>

      <UFormField
        class="sm:col-span-2"
        :label="t('admin.backoffice.whatsapp.settings.countries')"
        :description="t('admin.backoffice.whatsapp.settings.countries_hint')"
        :error="errors.allowed_countries"
      >
        <UInput
          v-model="draft.countries"
          dir="ltr"
          autocomplete="off"
          class="w-full"
          :placeholder="t('admin.backoffice.whatsapp.settings.countries_placeholder')"
          data-testid="whatsapp-setting-countries"
        />
      </UFormField>

      <fieldset class="flex flex-col gap-3 sm:col-span-2">
        <legend class="text-sm font-medium text-neutral-800 dark:text-neutral-200">
          {{ t('admin.backoffice.whatsapp.settings.quiet_hours') }}
        </legend>
        <p class="text-xs text-neutral-500 dark:text-neutral-400">
          {{ t('admin.backoffice.whatsapp.settings.quiet_hint', { timezone: draft.quiet.timezone }) }}
        </p>
        <USwitch
          v-model="draft.quiet.enabled"
          :label="t('admin.backoffice.whatsapp.settings.quiet_enabled')"
        />
        <div
          v-if="draft.quiet.enabled"
          class="flex flex-wrap items-end gap-3"
        >
          <UFormField :label="t('admin.backoffice.whatsapp.settings.night_from')">
            <UInput
              v-model="draft.quiet.night_start"
              type="time"
              dir="ltr"
            />
          </UFormField>
          <UFormField :label="t('admin.backoffice.whatsapp.settings.night_to')">
            <UInput
              v-model="draft.quiet.night_end"
              type="time"
              dir="ltr"
            />
          </UFormField>
        </div>
        <div
          v-if="draft.quiet.enabled"
          class="flex flex-wrap items-end gap-3"
        >
          <USwitch
            v-model="draft.quiet.shabbat"
            class="self-center"
            :label="t('admin.backoffice.whatsapp.settings.shabbat')"
          />
          <template v-if="draft.quiet.shabbat">
            <UFormField :label="t('admin.backoffice.whatsapp.settings.shabbat_from')">
              <UInput
                v-model="draft.quiet.shabbat_start"
                type="time"
                dir="ltr"
              />
            </UFormField>
            <UFormField :label="t('admin.backoffice.whatsapp.settings.shabbat_to')">
              <UInput
                v-model="draft.quiet.shabbat_end"
                type="time"
                dir="ltr"
              />
            </UFormField>
          </template>
        </div>
      </fieldset>

      <div class="flex items-center justify-end gap-3 sm:col-span-2 lg:col-span-4">
        <p
          v-if="failed"
          class="text-sm text-rose-700 dark:text-rose-300"
          role="alert"
        >
          {{ t('admin.backoffice.whatsapp.settings.failed') }}
        </p>
        <UButton
          type="submit"
          color="primary"
          size="sm"
          :loading="saving"
          :disabled="!dirty"
          data-testid="whatsapp-settings-save"
        >
          {{ t('admin.backoffice.whatsapp.settings.save') }}
        </UButton>
      </div>
    </form>
  </details>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { parseCountries } from '~/lib/backoffice/whatsapp-welcome.js'

const props = defineProps({
  settings: { type: Object, default: null },
  saving: { type: Boolean, default: false },
  failed: { type: Boolean, default: false },
  serverErrors: { type: Object, default: () => ({}) },
})

const emit = defineEmits(['save'])
const { t } = useI18n()

const draft = reactive({
  delay_seconds: 60,
  hourly_cap: 60,
  daily_cap: 300,
  dedupe_days: 30,
  countries: '',
  quiet: { enabled: true, timezone: 'Asia/Jerusalem', night_start: '21:00', night_end: '08:00', shabbat: true, shabbat_start: '16:00', shabbat_end: '20:00' },
})
const baseline = ref('')

function snapshot() {
  return JSON.stringify(payload())
}

function payload() {
  return {
    delay_seconds: Number(draft.delay_seconds),
    hourly_cap: Number(draft.hourly_cap),
    daily_cap: Number(draft.daily_cap),
    dedupe_days: Number(draft.dedupe_days),
    allowed_countries: parseCountries(draft.countries),
    quiet_hours: {
      enabled: draft.quiet.enabled,
      night_start: draft.quiet.night_start,
      night_end: draft.quiet.night_end,
      shabbat: draft.quiet.shabbat,
      shabbat_start: draft.quiet.shabbat_start,
      shabbat_end: draft.quiet.shabbat_end,
    },
  }
}

watch(() => props.settings, (settings) => {
  if (!settings) return
  draft.delay_seconds = settings.delay_seconds
  draft.hourly_cap = settings.hourly_cap
  draft.daily_cap = settings.daily_cap
  draft.dedupe_days = settings.dedupe_days
  draft.countries = (settings.allowed_countries || []).join(', ')
  Object.assign(draft.quiet, settings.quiet_hours || {})
  baseline.value = snapshot()
}, { immediate: true })

const dirty = computed(() => snapshot() !== baseline.value)

const errors = computed(() => Object.fromEntries(Object.entries(props.serverErrors || {})
  .map(([key, messages]) => [key.split('.')[0], Array.isArray(messages) ? messages[0] : messages])))

const summary = computed(() => t('admin.backoffice.whatsapp.settings.summary', {
  hourly: props.settings?.hourly_cap ?? 60,
  daily: props.settings?.daily_cap ?? 300,
}))

function save() {
  emit('save', payload())
}
</script>
