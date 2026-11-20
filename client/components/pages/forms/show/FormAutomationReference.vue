<template>
  <section
    id="automation"
    data-testid="form-automation-reference"
    class="scroll-mt-24 surface-panel overflow-hidden rounded-2xl"
  >
    <!-- Collapsed by default.

         This is developer reference — field ids, a prefill URL, a curl call —
         and it was the tallest thing on a page whose job is "are my
         notifications arriving". Most people who open Integrations never need
         it; the ones who do come here on purpose, usually from the field
         settings deep link, which is why the hash force-opens it below.

         A native <details> rather than v-if: the content stays in the
         document, so the browser's own find-in-page reaches it and no state
         is lost on every toggle. -->
    <details
      class="group"
      :open="isOpen"
      @toggle="isOpen = $event.target.open"
    >
      <summary
        data-testid="form-automation-toggle"
        class="flex cursor-pointer list-none items-center gap-3 px-5 py-4 t-fast hover:bg-surface-sunken/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500 sm:px-6 [&::-webkit-details-marker]:hidden"
      >
        <UIcon
          name="i-heroicons-code-bracket"
          class="size-5 shrink-0 text-ink-500"
          aria-hidden="true"
        />
        <span class="min-w-0 flex-1">
          <span class="block text-sm font-semibold text-ink-900">{{ t('forms.automation.title') }}</span>
          <span class="block truncate text-xs text-ink-500">{{ t('forms.automation.summary_hint') }}</span>
        </span>
        <UIcon
          name="i-heroicons-chevron-down"
          class="size-4 shrink-0 text-ink-400 t-fast group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>

      <div class="border-t border-ink-100 px-5 pb-5 pt-5 sm:px-6">
        <p class="text-sm leading-relaxed text-ink-500">
          {{ t('forms.automation.description') }}
        </p>

        <div
          v-if="fields.length === 0"
          class="mt-4 rounded-xl border border-dashed border-ink-200 px-4 py-6 text-center text-sm text-ink-500"
        >
          {{ t('forms.automation.no_fields') }}
        </div>

        <template v-else>
          <!-- The question that prompted this screen was asked four times in one
               conversation and never answered, because the id lived behind a kebab
               menu on one field at a time: there was nowhere to see the whole list,
               which is what anyone mapping a spreadsheet or an automation step
               actually needs.

               Deliberately a list rather than a table. As a two-column table this
               clipped on a phone: the viewport was 327px, the table wanted 397px,
               and the wrapper hid the overflow — so the id column, the only reason
               anyone opens this card, was off-screen with no way to reach it.
               Stacking the id under its field name below `sm` keeps it visible and
               thumb-sized, and the header row still teaches the term on wider
               screens. -->
          <div class="mt-4 overflow-hidden rounded-xl border border-ink-100">
            <div
              class="hidden bg-ink-50/70 px-3 py-2 text-xs uppercase tracking-wide text-ink-500 sm:flex sm:items-center sm:gap-4"
              aria-hidden="true"
            >
              <span class="flex-1 font-medium">{{ t('forms.automation.column_field') }}</span>
              <span class="w-2/5 font-medium">{{ t('forms.automation.column_id') }}</span>
            </div>
            <ul class="divide-y divide-ink-100">
              <li
                v-for="field in fields"
                :key="field.id"
                data-testid="automation-field-row"
                class="flex flex-col gap-1.5 px-3 py-3 sm:flex-row sm:items-center sm:gap-4 sm:py-2"
              >
                <span class="flex min-w-0 flex-1 items-center gap-2">
                  <UIcon
                    v-if="field.icon"
                    :name="field.icon"
                    class="size-4 shrink-0 text-ink-400"
                    aria-hidden="true"
                  />
                  <span class="min-w-0">
                    <span class="block truncate font-medium text-ink-900">{{ field.name }}</span>
                    <!--
                      The kind of question, in the words the editor uses for it.
                      The raw type is an internal name — "select", "matrix" —
                      and the person matching a spreadsheet column to a field is
                      usually the person who runs the business, not the one who
                      built the form.
                    -->
                    <span class="block truncate text-xs text-ink-500">{{ field.typeLabel }}</span>
                  </span>
                </span>
                <span class="flex min-w-0 items-center gap-1.5 sm:w-2/5">
                  <!--
                    On a phone the header above is hidden, so the chip would be a
                    bare string of characters with nothing saying what it is.
                  -->
                  <span class="shrink-0 text-xs text-ink-500 sm:hidden">{{ t('forms.automation.column_id') }}</span>
                  <button
                    type="button"
                    dir="ltr"
                    data-testid="automation-copy-field-id"
                    class="min-w-0 break-all rounded-md bg-ink-50 px-2 py-1 text-start font-mono text-xs text-ink-700 transition hover:bg-ink-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500"
                    :title="t('forms.automation.copy_id')"
                    @click="copyValue(field.id)"
                  >
                    {{ field.id }}
                  </button>
                </span>
              </li>
            </ul>
          </div>

          <!-- A worked example rather than a description of one. The customer who
               needed this had already been told what prefilling is; what they could
               not get was a URL with their own field ids in it. -->
          <div class="mt-5 flex flex-col gap-2">
            <h3 class="text-sm font-medium text-ink-900">
              {{ t('forms.automation.prefill_title') }}
            </h3>
            <p class="text-sm leading-relaxed text-ink-500">
              {{ t('forms.automation.prefill_description') }}
            </p>
            <CopyContent
              :content="prefillExample"
              :label="t('forms.automation.copy_url')"
              tracking-event="automation_copy_prefill_url"
              :tracking-properties="{ form_id: form?.id }"
            />
          </div>

          <div class="mt-5 flex flex-col gap-2">
            <h3 class="text-sm font-medium text-ink-900">
              {{ t('forms.automation.api_title') }}
            </h3>
            <p class="text-sm leading-relaxed text-ink-500">
              {{ t('forms.automation.api_description') }}
              <!-- The snippet asks for a token it does not say how to get. Leaving
                   that as an exercise is the shape of the failure this screen
                   exists to stop: correct instructions with no way to act on
                   them. -->
              <NuxtLink
                data-testid="automation-token-link"
                class="font-medium text-primary-600 underline underline-offset-2 hover:text-primary-700"
                to="/home?user-settings=access-tokens"
              >
                {{ t('forms.automation.token_link') }}
              </NuxtLink>
            </p>
            <!-- The snippet is multi-line and sits in a horizontal scroller, so
                 selecting it by hand is the fiddliest thing on this card while the
                 prefill URL above it copies in one click. Same affordance, same
                 place a developer looks for it. -->
            <div
              v-if="hasReviewedRevision"
              dir="ltr"
              class="relative"
            >
              <pre
                data-testid="automation-api-snippet"
                class="overflow-x-auto rounded-xl bg-ink-900 p-4 pe-14 text-start font-mono text-xs leading-relaxed text-ink-50"
              >{{ apiExample }}</pre>
              <button
                type="button"
                data-testid="automation-copy-api-snippet"
                class="absolute end-2 top-2 rounded-lg p-1.5 text-ink-400 transition hover:bg-white/10 hover:text-ink-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-400"
                :aria-label="t('forms.automation.copy_snippet')"
                :title="t('forms.automation.copy_snippet')"
                @click="copyValue(apiExample)"
              >
                <UIcon
                  name="i-heroicons-clipboard-document"
                  class="size-4"
                />
              </button>
            </div>
            <p
              v-else
              data-testid="automation-api-revision-required"
              class="text-sm text-ink-500"
              role="status"
            >
              {{ t('forms.automation.api_revision_required') }}
            </p>
          </div>
        </template>
      </div>
    </details>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useClipboard } from '@vueuse/core'
import CopyContent from '~/components/open/forms/components/CopyContent.vue'
import blocksTypes from '~/data/blocks_types.json'
import { useAlert } from '~/composables/useAlert'

const props = defineProps({
  form: { type: Object, required: true },
})

const { t } = useI18n()
const runtimeConfig = useRuntimeConfig()
const { copy } = useClipboard()
const alert = useAlert()

/**
 * Field settings link straight here with `#automation` to answer "what is this
 * field's id". Landing on a closed disclosure would be the same dead end that
 * section was built to remove, so the hash opens it.
 */
const route = useRoute()
const isOpen = ref(route?.hash === '#automation')
watch(() => route?.hash, (hash) => {
  if (hash === '#automation') isOpen.value = true
})

/**
 * Only blocks that hold an answer.
 *
 * A heading or a paragraph has an id too, but it can never be prefilled and
 * never appears in a submission, so listing it would pad the table someone is
 * scanning for the one field they need to map.
 */
/**
 * The first choice a select-style field offers, in whichever shape it is
 * stored: OpnForm keeps options under a type-keyed sub-object
 * (`field.select.options`), while external and older payloads flatten them
 * onto `field.options`. Options may be plain strings or `{ name }` objects.
 */
function firstOption(field) {
  const lists = [field?.[field?.type]?.options, field?.options]
  for (const list of lists) {
    if (!Array.isArray(list) || list.length === 0) continue
    const first = list[0]
    const name = typeof first === 'string' ? first : first?.name
    if (name !== undefined && name !== null && String(name).length > 0) return String(name)
  }
  return null
}

const fields = computed(() =>
  (props.form?.properties ?? [])
    .filter(field => field && !String(field.type ?? '').startsWith('nf-'))
    .map(field => ({
      id: field.id,
      name: field.name || t('forms.automation.untitled_field'),
      type: field.type,
      typeLabel: blocksTypes[field.type]?.title || field.type,
      icon: blocksTypes[field.type]?.icon || null,
      firstOption: firstOption(field),
    })),
)

const appBase = computed(() =>
  (runtimeConfig.public.appUrl || 'https://formy.co.il').replace(/\/+$/, ''),
)

const formUrl = computed(() => `${appBase.value}/forms/${props.form?.slug ?? ''}`)

/**
 * Built from the owner's first two real fields rather than from placeholders.
 *
 * A generic `?field_id=value` is exactly the answer that failed here: it is
 * true, and it cannot be pasted anywhere.
 */
/**
 * A value that makes sense for the field it is shown against.
 *
 * These examples used to be two fixed strings applied by position, so a form
 * whose first two fields were a company name and a signatory rendered as
 * `"biz_name": "Package 1", "signer": "8000"` — an example that reads as
 * nonsense and, pasted as-is against an email or number field, fails
 * validation. Where the field carries its own options the first one is used,
 * because the most concrete example available is always the owner's own data.
 */
function sampleValueFor(field) {
  if (field.firstOption) {
    return { value: field.firstOption, quoted: true }
  }

  switch (field.type) {
    case 'number':
    case 'rating':
    case 'scale':
    case 'slider':
      return { value: '1000', quoted: false }
    case 'checkbox':
    case 'toggle_switch':
      return { value: 'true', quoted: false }
    case 'email':
      return { value: 'client@example.com', quoted: true }
    case 'phone_number':
      return { value: '+972500000000', quoted: true }
    case 'url':
      return { value: 'https://example.com', quoted: true }
    case 'date':
      return { value: '2026-01-31', quoted: true }
    default:
      return { value: t('forms.automation.sample_value_text'), quoted: true }
  }
}

const prefillExample = computed(() => {
  const sample = fields.value.slice(0, 2)
  if (sample.length === 0) return formUrl.value

  const query = sample
    .map(field => `${encodeURIComponent(field.id)}=${encodeURIComponent(sampleValueFor(field).value)}`)
    .join('&')

  return `${formUrl.value}?${query}`
})

/**
 * The API host, with the same fallback the form URL gets.
 *
 * `apiBase` defaults to an empty string, and an empty one here does not
 * produce a shorter example — it produces `curl -X POST /external/...`, which
 * is a snippet that cannot work anywhere. The API is served from the app
 * domain under `/api` (infra/terraform/service_client.tf), so that is what a
 * missing value falls back to.
 */
const apiBase = computed(() =>
  (runtimeConfig.public.apiBase || `${appBase.value}/api`).replace(/\/+$/, ''),
)
const hasReviewedRevision = computed(() =>
  Number.isSafeInteger(props.form?.definition_revision) && props.form.definition_revision > 0,
)

const apiExample = computed(() => {
  if (!hasReviewedRevision.value) return ''
  const sample = fields.value.slice(0, 2)
  const data = sample.length === 0
    ? '{}'
    : `{\n${sample.map((field) => {
      // Numbers and booleans go in unquoted: the snippet is meant to be run,
      // not read, and a quoted number is rejected by the field's validation.
      const { value, quoted } = sampleValueFor(field)
      return `      "${field.id}": ${quoted ? JSON.stringify(value) : value}`
    }).join(',\n')}\n    }`

  return [
    `curl -X POST ${apiBase.value}/external/forms/${props.form?.slug ?? ''}/signing-requests \\`,
    '  -H "Authorization: Bearer <access_token>" \\',
    '  -H "Content-Type: application/json" \\',
    `  -d '{\n    "expected_form_revision": ${props.form.definition_revision},\n    "email": "client@example.com",\n    "data": ${data}\n  }'`,
  ].join('\n')
})

function copyValue(value) {
  copy(value)
  alert.success(t('forms.automation.copied'))
}
</script>
