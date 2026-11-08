<template>
  <section class="space-y-6" :aria-labelledby="headingId" data-testid="employees-settings-messages">
    <div>
      <h2 :id="headingId" class="text-lg font-semibold text-ink-900">{{ t('employees.settings.section.messages') }}</h2>
      <p class="mt-1 text-sm text-ink-600">{{ t('employees.settings.messages_lede') }}</p>
    </div>

    <div v-if="loading" class="space-y-4" aria-hidden="true">
      <span class="block h-9 w-80 max-w-full animate-pulse rounded-xl bg-ink-50" />
      <span class="block h-40 animate-pulse rounded-xl bg-ink-50" />
    </div>

    <form v-else class="space-y-5" @submit.prevent="save">
      <div role="radiogroup" :aria-label="t('employees.settings.template_choose')" class="flex flex-wrap gap-1.5">
        <button
          v-for="group in GROUPS"
          :key="group.id"
          type="button"
          role="radio"
          :aria-checked="active === group.id"
          class="emp-chip rounded-full px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
          :class="active === group.id ? 'bg-ink-900 text-white' : 'bg-ink-50 text-ink-700 hover:bg-ink-100'"
          @click="active = group.id"
        >
          {{ t(`employees.settings.template.${group.id}`) }}
        </button>
      </div>

      <div class="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div class="min-w-0 space-y-4">
          <p class="text-sm text-ink-600">{{ t(`employees.settings.template_help.${active}`) }}</p>

          <UFormField v-if="currentGroup.subject" :label="t('employees.settings.email_subject')" :error="errorFor(currentGroup.subject)">
            <UInput
              :ref="(el) => bindField(currentGroup.subject, el)"
              v-model="form[currentGroup.subject]"
              :dir="fieldDir(form[currentGroup.subject])"
              class="w-full"
              maxlength="200"
              @focus="lastField = currentGroup.subject"
            />
          </UFormField>

          <UFormField :label="currentGroup.subject ? t('employees.settings.email_body') : t('employees.settings.sms_body')" :error="errorFor(currentGroup.body)">
            <UTextarea
              :ref="(el) => bindField(currentGroup.body, el)"
              v-model="form[currentGroup.body]"
              :dir="fieldDir(form[currentGroup.body])"
              class="w-full"
              :rows="currentGroup.subject ? 8 : 4"
              autoresize
              :maxlength="currentGroup.subject ? 5000 : 600"
              @focus="lastField = currentGroup.body"
            />
          </UFormField>

          <div class="flex flex-wrap items-center gap-2">
            <span class="text-xs font-medium text-ink-500">{{ t('employees.settings.insert_token') }}</span>
            <button
              v-for="(token, id) in TEMPLATE_TOKENS"
              :key="id"
              type="button"
              class="emp-chip inline-flex items-center gap-1 rounded-md bg-primary-50 px-2 py-1 text-xs font-medium text-primary-700 hover:bg-primary-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
              :aria-label="t('employees.settings.insert_token_aria', { name: t(`employees.settings.token.${id}`) })"
              @mousedown.prevent
              @click="insert(token)"
            >
              <bdi>{{ token }}</bdi>
              <span class="text-primary-600/80">· {{ t(`employees.settings.token.${id}`) }}</span>
            </button>
          </div>

          <p v-if="unknown.length" class="text-sm text-[var(--color-state-review-ink)]" role="status">
            {{ t('employees.settings.unknown_tokens', { tokens: unknown.join(' ') }) }}
          </p>
        </div>

        <!-- What the hire receives, with sample values. -->
        <div class="min-w-0" aria-live="polite">
          <div class="mb-2 flex items-baseline justify-between gap-2">
            <p class="text-xs font-medium text-ink-500">{{ t('employees.new.preview_title') }}</p>
            <p v-if="!currentGroup.subject && sms.length" class="text-xs tabular-nums text-ink-500">
              {{ t('employees.settings.sms_count', { n: sms.length, parts: sms.segments }) }}
            </p>
          </div>
          <div v-if="currentGroup.subject" class="rounded-xl border border-ink-200 bg-white text-sm">
            <p class="border-b border-ink-100 px-3.5 py-2 font-medium text-ink-900">{{ preview.subject }}</p>
            <p class="whitespace-pre-line px-3.5 py-3 leading-6 text-ink-700">{{ preview.body }}</p>
          </div>
          <div v-else class="emp-bubble max-w-sm whitespace-pre-line rounded-2xl rounded-ss-md px-3.5 py-2.5 text-sm leading-6">
            {{ preview.body }}
          </div>
          <UButton
            v-if="isChanged(currentGroup)"
            color="neutral"
            variant="link"
            size="xs"
            class="mt-2 px-0"
            :label="t('employees.settings.template_revert')"
            @click="revert(currentGroup)"
          />
        </div>
      </div>

      <div class="flex items-center gap-3 border-t border-ink-100 pt-4">
        <UButton type="submit" :label="t('common.save')" :loading="state === 'saving'" data-testid="employees-settings-messages-save" />
        <EmployeesSaveState :state="state" :error-text="errorText" />
      </div>
    </form>
  </section>
</template>

<script setup>
/** The words the hire receives, by SMS and by email, with the three placeholders. */
import { computed, nextTick, reactive, ref, useId, watch } from 'vue'
import { employeesApi } from '~/api/employees'
import { readableServerMessage } from '~/lib/server-message'
import { fieldDir } from '~/lib/bidi.js'
import { TEMPLATE_TOKENS, fillTemplate, smsSegments, unknownTokens, isolateLtr } from '~/lib/employees/format'
import EmployeesSaveState from '~/components/employees/console/settings/EmployeesSaveState.vue'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'
import { useEmployeesCache } from '~/composables/employees/useEmployeesQueries'
import { fieldErrors } from '~/composables/employees/serverErrors'

const GROUPS = [
  { id: 'invite_sms', body: 'invite_sms' },
  { id: 'invite_email', subject: 'invite_email_subject', body: 'invite_email_body' },
  { id: 'reminder_sms', body: 'reminder_sms' },
  { id: 'fix_sms', body: 'fix_sms' },
]
const KEYS = ['invite_sms', 'invite_email_subject', 'invite_email_body', 'reminder_sms', 'fix_sms']

const props = defineProps({
  settings: { type: Object, default: null },
  loading: { type: Boolean, default: false },
})

const { t, locale } = useI18n()
const { workspaceId } = useEmployeesGate()
const cache = useEmployeesCache()
const headingId = `emp-set-msg-${useId()}`

const active = ref('invite_sms')
const form = reactive(Object.fromEntries(KEYS.map((key) => [key, ''])))
const errors = ref({})
const state = ref('idle')
const errorText = ref('')
const lastField = ref(null)
const fieldEls = new Map()

const currentGroup = computed(() => GROUPS.find((group) => group.id === active.value) ?? GROUPS[0])
const saved = computed(() => props.settings?.message_templates ?? {})

watch(saved, (templates) => {
  if (state.value === 'saving') return
  for (const key of KEYS) form[key] = templates[key] ?? ''
}, { immediate: true })

const values = computed(() => ({
  name: t('employees.new.preview_name'),
  org: props.settings?.org_name || t('employees.new.preview_org'),
  link: isolateLtr(t('employees.new.preview_link')),
}))

const preview = computed(() => ({
  subject: fillTemplate(form[currentGroup.value.subject], values.value),
  body: fillTemplate(form[currentGroup.value.body], values.value),
}))

// Counted without the isolate marks, which only shape the preview.
const sms = computed(() => smsSegments(preview.value.body.replace(/[\u2066-\u2069]/g, '')))

const unknown = computed(() => unknownTokens(`${form[currentGroup.value.subject] ?? ''} ${form[currentGroup.value.body]}`))

function errorFor(key) {
  return errors.value[`message_templates.${key}`] || undefined
}

function isChanged(group) {
  return [group.subject, group.body].filter(Boolean).some((key) => (form[key] ?? '') !== (saved.value[key] ?? ''))
}

function revert(group) {
  for (const key of [group.subject, group.body].filter(Boolean)) form[key] = saved.value[key] ?? ''
}

function bindField(key, component) {
  if (!component) return
  fieldEls.set(key, component)
}

function elementFor(key) {
  const component = fieldEls.get(key)
  return component?.textareaRef ?? component?.inputRef ?? null
}

/** Puts the placeholder where the caret is, in the field last typed in. */
function insert(token) {
  const key = lastField.value && [currentGroup.value.subject, currentGroup.value.body].includes(lastField.value)
    ? lastField.value
    : currentGroup.value.body
  const el = elementFor(key)
  const value = form[key] ?? ''
  const start = el?.selectionStart ?? value.length
  const end = el?.selectionEnd ?? value.length
  form[key] = value.slice(0, start) + token + value.slice(end)
  nextTick(() => {
    if (!el) return
    el.focus()
    const caret = start + token.length
    el.setSelectionRange(caret, caret)
  })
}

function save() {
  errors.value = {}
  state.value = 'saving'
  employeesApi.settings.update(workspaceId.value, {
    message_templates: Object.fromEntries(KEYS.map((key) => [key, form[key]?.trim() ? form[key] : null])),
  })
    .then(() => {
      state.value = 'saved'
      return cache.settingsChanged()
    })
    .catch((error) => {
      const fields = fieldErrors(error, { locale: locale.value })
      errors.value = fields
      const failed = GROUPS.find((group) => [group.subject, group.body].some((key) => fields[`message_templates.${key}`]))
      if (failed) active.value = failed.id
      errorText.value = Object.keys(fields).length ? '' : (readableServerMessage(error, { locale: locale.value }) ?? '')
      state.value = 'error'
    })
}
</script>

<style scoped>
.emp-bubble {
  background: var(--color-ink-100);
  color: var(--color-ink-900);
}

.emp-chip {
  transition: transform 90ms var(--ease-out), background-color var(--dur) var(--ease-out);
}

.emp-chip:active {
  transform: scale(0.97);
}

@media (prefers-reduced-motion: reduce) {
  .emp-chip:active {
    transform: none;
  }
}
</style>
