<template>
  <UModal
    v-model:open="isOpen"
    :title="form?.title || $t('bulk_send.step_form.untitled')"
    :description="form?.description || undefined"
    :ui="{ content: 'sm:max-w-2xl' }"
  >
    <template #body>
      <div
        v-if="form"
        class="space-y-4"
      >
        <!--
          The verdict first, in words, with the fix attached.
          "Cannot be bulk-sent" was the entire previous explanation, which
          names a consequence and leaves the cause and the remedy to be
          guessed at.
        -->
        <div
          class="rounded-2xl border p-4"
          :class="form.has_signing_flow
            ? 'border-emerald-200 bg-emerald-50/60'
            : 'border-amber-200 bg-amber-50/60'"
          data-testid="bulk-preview-verdict"
        >
          <div class="flex items-start gap-3">
            <span
              class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
              :class="form.has_signing_flow ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'"
            >
              <UIcon
                :name="form.has_signing_flow ? 'i-heroicons-check-badge' : 'i-heroicons-exclamation-triangle'"
                class="h-5 w-5"
                aria-hidden="true"
              />
            </span>

            <div class="min-w-0 flex-1">
              <p
                class="text-sm font-semibold"
                :class="form.has_signing_flow ? 'text-emerald-900' : 'text-amber-900'"
              >
                {{ form.has_signing_flow
                  ? $t('bulk_send.preview.ready_title')
                  : $t('bulk_send.preview.blocked_title') }}
              </p>
              <p
                class="mt-1 text-sm leading-relaxed"
                :class="form.has_signing_flow ? 'text-emerald-800' : 'text-amber-800'"
              >
                {{ form.has_signing_flow ? readyBody : blockedBody }}
              </p>
            </div>
          </div>
        </div>

        <dl class="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div
            v-for="cell in cells"
            :key="cell.key"
            class="rounded-xl border border-ink-200 bg-white p-3"
          >
            <dt class="flex items-center gap-1 text-xs text-ink-500">
              {{ cell.label }}
              <BulkSendHelpTip
                v-if="cell.help"
                :title="cell.label"
                :body="cell.help"
              />
            </dt>
            <dd class="mt-0.5 truncate text-sm font-semibold text-ink-900">
              {{ cell.value }}
            </dd>
          </div>
        </dl>

        <!--
          What the recipient is actually asked. This is the answer to "which
          of my four forms called 'Contact form' is this one" — a title alone
          never was, and the picker offered nothing else.
        -->
        <section>
          <h3 class="flex items-center gap-2 text-sm font-semibold text-ink-900">
            {{ $t('bulk_send.preview.questions_title') }}
            <UBadge
              v-if="questions.length"
              color="neutral"
              variant="subtle"
              size="sm"
              :label="String(questions.length)"
            />
          </h3>

          <div
            v-if="detailLoading"
            class="mt-2 space-y-2"
            aria-busy="true"
          >
            <USkeleton
              v-for="n in 3"
              :key="n"
              class="h-9 w-full rounded-lg"
            />
          </div>

          <p
            v-else-if="detailFailed && (form.fields_count ?? 0) > 0"
            class="mt-2 rounded-xl border border-ink-200 bg-ink-50/60 px-3 py-3 text-sm text-ink-500"
          >
            {{ $t('bulk_send.preview.questions_unavailable', { count: form.fields_count }, form.fields_count) }}
          </p>

          <p
            v-else-if="!questions.length"
            class="mt-2 rounded-xl border border-ink-200 bg-ink-50/60 px-3 py-3 text-sm text-ink-500"
          >
            {{ $t('bulk_send.preview.questions_empty') }}
          </p>

          <ul
            v-else
            class="mt-2 max-h-64 divide-y divide-ink-100 overflow-y-auto rounded-xl border border-ink-200 bg-white"
            data-testid="bulk-preview-questions"
          >
            <li
              v-for="question in questions"
              :key="question.id"
              class="flex items-center gap-3 px-3 py-2"
            >
              <span
                class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-ink-100 text-ink-600"
                aria-hidden="true"
              >
                <UIcon
                  :name="question.icon"
                  class="h-3.5 w-3.5"
                />
              </span>

              <span class="min-w-0 flex-1">
                <span class="block truncate text-sm text-ink-900">
                  {{ question.name }}
                  <span
                    v-if="question.required"
                    class="text-red-500"
                    :aria-label="$t('bulk_send.preview.required')"
                  >*</span>
                </span>
              </span>

              <span class="shrink-0 text-xs text-ink-500">{{ question.typeLabel }}</span>
            </li>
          </ul>
        </section>

        <!--
          Who is asked, in what order. A count of steps says a chain exists;
          it does not say whether the person who has to sign is the recipient
          or the office manager, which is the thing worth checking before four
          hundred copies go out.
        -->
        <section v-if="chain.length">
          <h3 class="text-sm font-semibold text-ink-900">
            {{ $t('bulk_send.preview.chain_title') }}
          </h3>

          <ol
            class="mt-2 space-y-1.5"
            data-testid="bulk-preview-chain"
          >
            <li
              v-for="(step, index) in chain"
              :key="step.id ?? index"
              class="flex items-center gap-3 rounded-xl border border-ink-200 bg-white px-3 py-2"
            >
              <span
                class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-semibold text-brand-700 tabular-nums"
                aria-hidden="true"
              >{{ step.routing_order ?? index + 1 }}</span>

              <span class="min-w-0 flex-1">
                <span class="block truncate text-sm text-ink-900">
                  {{ step.label || step.assignee || $t(`bulk_send.preview.assignee.${step.assignment_mode === 'from_field' ? 'from_field' : 'unnamed'}`) }}
                </span>
                <span class="block truncate text-xs text-ink-500">
                  {{ $t(`bulk_send.preview.action.${step.action}`) }}
                  <span v-if="step.delivery_channel && step.delivery_channel !== 'email'">
                    · {{ $t(`bulk_send.preview.channel.${step.delivery_channel}`) }}
                  </span>
                </span>
              </span>

              <UBadge
                :color="step.action === 'sign' ? 'primary' : 'neutral'"
                variant="subtle"
                size="sm"
                :label="$t(`bulk_send.preview.action_short.${step.action}`)"
              />
            </li>
          </ol>
        </section>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2">
          <UButton
            v-if="form"
            color="neutral"
            variant="subtle"
            size="sm"
            icon="i-heroicons-pencil-square"
            :label="$t('bulk_send.preview.edit')"
            :to="{ name: 'forms-slug-edit', params: { slug: form.slug } }"
            target="_blank"
          />
          <UButton
            v-if="publicUrl"
            color="neutral"
            variant="ghost"
            size="sm"
            icon="i-heroicons-arrow-top-right-on-square"
            :label="$t('bulk_send.preview.open')"
            :to="publicUrl"
            target="_blank"
          />
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            size="sm"
            :label="$t('bulk_send.detail.close')"
            @click="isOpen = false"
          />

          <UButton
            v-if="form?.has_signing_flow"
            color="primary"
            size="sm"
            icon="i-heroicons-check"
            :label="$t('bulk_send.preview.choose')"
            data-testid="bulk-preview-choose"
            @click="choose"
          />
          <UButton
            v-else-if="form"
            color="warning"
            size="sm"
            icon="i-heroicons-adjustments-horizontal"
            :label="$t('bulk_send.step_form.configure_chain')"
            :to="{ name: 'forms-slug-edit', params: { slug: form.slug } }"
            target="_blank"
            data-testid="bulk-preview-configure"
          />
        </div>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { formatDateTime } from '~/lib/utils.js'
/**
 * What this form actually is, before four hundred people receive it.
 *
 * The picker used to offer a title and two badges, which is not enough to
 * tell four forms named "Contact form" apart — and choosing the wrong one is
 * discovered by the recipients. So the questions, the signing chain and the
 * cost are all readable here without leaving the send.
 *
 * The questions come from a lazy fetch of the full form rather than the
 * picker payload: shipping every form's blocks to price a list of two hundred
 * would be a multi-megabyte read for a fact almost nobody opens.
 */
import { computed } from 'vue'
import blocksTypes from '~/data/blocks_types.json'
import BulkSendHelpTip from '~/components/bulk-send/BulkSendHelpTip.vue'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  form: { type: Object, default: null },
})

const emit = defineEmits(['update:modelValue', 'choose'])

const { t, locale } = useI18n()

const isOpen = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value),
})

// The form is kept as the query key even once the modal closes, so reopening
// the same one reads from cache instead of flashing a skeleton. Only the
// fetch is gated on being open — nobody should pay for a request to read a
// panel they never opened.
const slug = computed(() => props.form?.slug ?? null)

const detailQuery = useForms().detail(slug, {
  usePrivate: true,
  enabled: computed(() => isOpen.value && !!slug.value),
})

const detailLoading = computed(() => !!slug.value && detailQuery.isLoading.value)
const detailFailed = computed(() => !!detailQuery.error.value)

const questions = computed(() => {
  const properties = detailQuery.data.value?.properties ?? []

  return properties
    // `nf-` blocks are headings, dividers and page breaks: layout, not
    // questions. Listing them would inflate a two-question form to nine.
    .filter((block) => block?.type && !String(block.type).startsWith('nf-') && !block.hidden)
    .map((block) => ({
      id: block.id,
      name: block.name,
      required: !!block.required,
      icon: blocksTypes[block.type]?.icon ?? 'i-heroicons-square-3-stack-3d',
      typeLabel: blocksTypes[block.type]?.title ?? block.type,
    }))
})

const chain = computed(() => props.form?.signing_steps ?? [])

const publicUrl = computed(() => {
  if (!props.form?.slug || props.form.visibility !== 'public' || props.form.is_closed) return null

  return { name: 'forms-slug', params: { slug: props.form.slug } }
})

const readyBody = computed(() =>
  props.form?.document_cost === 0
    ? t('bulk_send.preview.ready_free')
    : t('bulk_send.preview.ready_metered'),
)

/**
 * A form can fail to be sendable in two different ways, and they need
 * different clicks: the flow was never switched on, or it was switched on and
 * left without a single step. "No signing round" covered both and helped with
 * neither.
 */
const blockedBody = computed(() =>
  props.form?.signing_flow_enabled
    ? t('bulk_send.preview.blocked_empty_chain')
    : t('bulk_send.preview.blocked_disabled'),
)

const cells = computed(() => {
  if (!props.form) return []

  return [
    {
      key: 'fields',
      label: t('bulk_send.preview.fields'),
      value: props.form.fields_count ?? 0,
    },
    {
      key: 'steps',
      label: t('bulk_send.preview.steps'),
      value: props.form.signing_steps_count ?? 0,
      help: t('bulk_send.help.signing_flow.body'),
    },
    {
      key: 'cost',
      label: t('bulk_send.preview.cost_per_recipient'),
      value: props.form.document_cost === 0
        ? t('bulk_send.preview.cost_zero')
        : t('bulk_send.preview.cost_one'),
      help: t('bulk_send.help.cost.body'),
    },
    {
      key: 'updated',
      label: t('bulk_send.preview.updated'),
      value: formatDate(props.form.updated_at),
    },
  ]
})

const formatDate = (value) => {
  if (!value) return '—'

  return formatDateTime(value, locale.value, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

const choose = () => {
  emit('choose', props.form)
  isOpen.value = false
}
</script>
