<template>
  <section
    class="space-y-5"
    data-tour="bulk-forms"
  >
    <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div class="min-w-0">
        <h2 class="flex items-center gap-1.5 text-lg font-semibold text-ink-900">
          {{ $t('bulk_send.step_form.title') }}
          <BulkSendHelpTip
            :title="$t('bulk_send.help.signing_flow.title')"
            :body="$t('bulk_send.help.signing_flow.body')"
          />
        </h2>
        <p class="mt-1 text-sm text-ink-500">
          {{ $t('bulk_send.step_form.subtitle') }}
        </p>
      </div>

      <!--
        The search box earns its place only once the list is long enough to
        scan badly. Below that it is a control that costs a row and saves
        nobody a scroll.
      -->
      <UInput
        v-if="forms.length > 6"
        v-model="search"
        :dir="fieldDir(search)"
        icon="i-heroicons-magnifying-glass"
        size="md"
        :placeholder="$t('bulk_send.step_form.search')"
        :aria-label="$t('bulk_send.step_form.search')"
        class="sm:w-60"
        data-testid="bulk-form-search"
      />
    </div>

    <!--
      Every form in the workspace routes nowhere. Repeating the same warning
      on twelve cards does not make that clearer than saying it once, at the
      top, with the thing to go and do.
    -->
    <div
      v-if="!loading && forms.length && !readyForms.length"
      class="rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3"
      data-testid="bulk-form-none-ready"
    >
      <h3 class="flex items-center gap-2 text-sm font-semibold text-amber-900">
        <UIcon
          name="i-heroicons-exclamation-triangle"
          class="size-4 shrink-0"
          aria-hidden="true"
        />
        {{ $t('bulk_send.step_form.none_ready_title') }}
      </h3>
      <p class="mt-1 text-sm leading-relaxed text-amber-800">
        {{ $t('bulk_send.step_form.none_ready_body') }}
      </p>
    </div>

    <div
      v-if="loading"
      class="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
      aria-busy="true"
    >
      <USkeleton
        v-for="n in 4"
        :key="n"
        class="h-[4.5rem] w-full rounded-xl"
      />
    </div>

    <!--
      Nothing to send is a different problem from nothing matching a search,
      and offering "create a form" to somebody who mistyped a filter tells
      them their workspace is empty when it is not.
    -->
    <div
      v-else-if="!forms.length"
      class="rounded-2xl border border-dashed border-ink-200 px-6 py-10 text-center"
    >
      <span class="mx-auto flex size-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
        <UIcon
          name="i-heroicons-document-text"
          class="size-6"
          aria-hidden="true"
        />
      </span>
      <h3 class="mt-3 text-base font-medium text-ink-900">
        {{ $t('bulk_send.step_form.empty_title') }}
      </h3>
      <p class="mx-auto mt-1 max-w-sm text-sm text-ink-500">
        {{ $t('bulk_send.step_form.empty_body') }}
      </p>
      <UButton
        class="mt-4"
        color="primary"
        icon="i-heroicons-plus"
        :label="$t('bulk_send.step_form.empty_cta')"
        :to="{ name: 'forms-create' }"
      />
    </div>

    <div
      v-else-if="!visibleForms.length"
      class="rounded-2xl border border-dashed border-ink-200 px-6 py-10 text-center"
      data-testid="bulk-form-no-results"
    >
      <p class="text-sm text-ink-500">
        {{ $t('bulk_send.step_form.no_results') }}
      </p>
      <UButton
        class="mt-3"
        color="neutral"
        variant="subtle"
        :label="$t('bulk_send.step_form.clear_search')"
        @click="clearFilters"
      />
    </div>

    <template v-else>
      <ul
        v-if="visibleReady.length"
        class="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
        data-testid="bulk-form-list"
      >
        <li
          v-for="form in visibleReady"
          :key="form.id"
        >
          <!--
            A card rather than a select option. The thing that decides this
            choice is what the form asks and when it was last touched — none
            of which fits in a dropdown label, and all of which were otherwise
            discovered only after picking.

            One badge at most. The card used to carry three, two of which
            ("0 signing steps", "does not use quota") restated facts already
            in the meta line or irrelevant to the job selected.
          -->
          <div
            class="group relative h-full rounded-xl border t-default"
            :class="form.id === modelValue
              ? 'border-brand-500 bg-brand-50/50'
              : 'border-ink-200 bg-white hover:border-brand-300'"
          >
            <button
              type="button"
              class="flex h-full w-full items-start gap-3 rounded-xl p-3.5 pe-11 text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
              :aria-pressed="form.id === modelValue"
              :data-testid="`bulk-form-${form.id}`"
              @click="emit('update:modelValue', form.id)"
            >
              <span
                class="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border t-fast"
                :class="form.id === modelValue
                  ? 'border-brand-500 bg-brand-500 text-white'
                  : 'border-ink-300 bg-white text-transparent group-hover:border-brand-300'"
                aria-hidden="true"
              >
                <UIcon
                  v-if="form.id === modelValue"
                  name="i-heroicons-check"
                  class="size-3"
                />
              </span>

              <span class="min-w-0 flex-1">
                <span class="flex min-w-0 items-center gap-2">
                  <span class="truncate text-sm font-medium text-ink-900">
                    {{ form.title || $t('bulk_send.step_form.untitled') }}
                  </span>
                  <UBadge
                    v-if="form.id === lastSentFormId"
                    color="primary"
                    variant="subtle"
                    size="sm"
                    :label="$t('bulk_send.step_form.last_sent')"
                    :data-testid="`bulk-form-last-sent-${form.id}`"
                  />
                </span>
                <!--
                  Four forms called "Contact form" is the normal state of a
                  workspace, and a title on its own cannot tell them apart.
                  The question count, the edit date and the price can.
                -->
                <span class="mt-1 block truncate text-xs text-ink-500">
                  {{ metaLine(form) }}
                </span>
              </span>
            </button>

            <!--
              Peeking at a form is not the same act as choosing it, so it gets
              its own control rather than hiding inside the card's click.
              Without it the only way to find out what a form contains is to
              send it.
            -->
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              icon="i-heroicons-eye"
              class="absolute top-2.5 end-2.5"
              :aria-label="$t('bulk_send.step_form.preview_aria', { name: form.title || $t('bulk_send.step_form.untitled') })"
              :data-testid="`bulk-form-preview-${form.id}`"
              @click.stop="emit('preview', form)"
            />
          </div>
        </li>
      </ul>

      <!--
        The forms that cannot go out, folded away.

        They used to sit in the open, below an amber block, each one a full
        card carrying three buttons — so a workspace with one sendable form
        and four unsendable ones spent most of the screen on the four. They
        are still one click away, still carry their own reason and their own
        fix, and no longer outweigh the thing the page is for.
      -->
      <div
        v-if="visibleBlocked.length"
        class="border-t border-ink-100 pt-3"
      >
        <button
          type="button"
          class="flex w-full items-center gap-2 rounded-lg py-1 text-start text-sm text-ink-500 t-fast hover:text-ink-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
          :aria-expanded="blockedOpen"
          aria-controls="bulk-form-blocked-panel"
          data-testid="bulk-form-blocked-toggle"
          @click="blockedOpen = !blockedOpen"
        >
          <UIcon
            name="i-heroicons-chevron-down"
            class="size-4 shrink-0 t-fast"
            :class="blockedOpen ? 'rotate-180' : ''"
            aria-hidden="true"
          />
          <span class="min-w-0 truncate">
            {{ $t('bulk_send.step_form.blocked_heading', { count: visibleBlocked.length }, visibleBlocked.length) }}
          </span>
        </button>

        <div
          v-show="blockedOpen"
          id="bulk-form-blocked-panel"
          class="mt-3 space-y-2"
        >
          <p
            v-if="showBlockedExplainer"
            class="text-sm leading-relaxed text-ink-500"
            data-testid="bulk-form-blocked-explainer"
          >
            {{ mode === 'fill'
              ? $t('bulk_send.step_form.blocked_explainer_fill')
              : $t('bulk_send.step_form.blocked_explainer') }}
          </p>

          <ul class="divide-y divide-ink-100 rounded-xl border border-ink-200 bg-ink-50/40">
            <li
              v-for="form in visibleBlocked"
              :key="form.id"
              class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3.5 py-3"
              :data-testid="`bulk-form-blocked-${form.id}`"
            >
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-medium text-ink-700">
                  {{ form.title || $t('bulk_send.step_form.untitled') }}
                </p>
                <p class="mt-0.5 text-xs leading-relaxed text-ink-500">
                  {{ blockedReason(form) }}
                </p>
              </div>

              <div class="flex shrink-0 items-center gap-1">
                <!--
                  The one-click answer to "why do I need a signing round just
                  to send this to a list?".

                  They do not need a round. They need the document addressed
                  to somebody, and a batch already knows who each copy is for.
                  Offered only where it is the whole fix: a chain switched on
                  but empty needs this one step, while one the owner
                  deliberately emptied is theirs to rebuild.
                -->
                <UButton
                  v-if="mode === 'sign'"
                  color="primary"
                  variant="subtle"
                  size="xs"
                  icon="i-heroicons-bolt"
                  :loading="addingStep"
                  :data-testid="`bulk-form-add-step-${form.id}`"
                  @click="emit('addRecipientStep', form)"
                >
                  {{ $t('bulk_send.add_recipient_step') }}
                  <ProTag v-if="planLocked" feature="bulk_send" :allowed="false" :interactive="false" />
                </UButton>
                <UButton
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  icon="i-heroicons-adjustments-horizontal"
                  :label="$t('bulk_send.step_form.configure_chain')"
                  :to="{ name: 'forms-slug-edit', params: { slug: form.slug } }"
                  target="_blank"
                  :data-testid="`bulk-form-configure-${form.id}`"
                />
                <UButton
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  icon="i-heroicons-eye"
                  :aria-label="$t('bulk_send.step_form.preview_aria', { name: form.title || $t('bulk_send.step_form.untitled') })"
                  @click="emit('preview', form)"
                />
              </div>
            </li>
          </ul>
        </div>
      </div>
    </template>
  </section>
</template>

<script setup>
import { formatDateTime } from '~/lib/utils.js'
/**
 * Which document is going out.
 *
 * Shown as cards rather than a dropdown because the deciding facts — what the
 * form asks, whether it routes anywhere, and what each recipient costs — do
 * not fit in an option label. In a dropdown they are invisible until after
 * the choice, which is how a batch gets sent on a form nobody is asked to
 * sign.
 *
 * Forms that cannot be sent are folded into a disclosure rather than laid out
 * beside the ones that can. The page is for choosing something sendable, and
 * a workspace with one sendable form out of five was spending four fifths of
 * its area on the ones it had to refuse. The reason and the fix still travel
 * with each of them, one click away.
 */
import { ref, computed } from 'vue'
import { fieldDir } from '~/lib/bidi.js'
import BulkSendHelpTip from '~/components/bulk-send/BulkSendHelpTip.vue'
import ProTag from '~/components/app/ProTag.vue'

const props = defineProps({
  modelValue: { type: [Number, String], default: null },
  forms: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
  // Sign, not fill, because this prop was added after the fact: every caller
  // that predates it means the signing behaviour it used to have, and a
  // default of `fill` would silently redefine what "ready" means for them.
  mode: { type: String, default: 'sign' },
  addingStep: { type: Boolean, default: false },
  planLocked: { type: Boolean, default: false },
  lastSentFormId: { type: [Number, String], default: null },
})

const emit = defineEmits(['update:modelValue', 'preview', 'addRecipientStep'])

const { t, locale } = useI18n()

const search = ref('')

// Explicit user intent, when there is any; otherwise the group opens itself
// whenever there is nothing above it to look at. A workspace where every form
// is blocked would otherwise show a heading, a warning, and a closed drawer.
const blockedOpenOverride = ref(null)
const blockedOpen = computed({
  get: () => blockedOpenOverride.value ?? visibleReady.value.length === 0,
  set: (value) => { blockedOpenOverride.value = value },
})

const matchesSearch = (form) => {
  const term = search.value.trim().toLowerCase()

  if (!term) return true

  // The description too: it is the only place an owner ever wrote down what
  // distinguishes their third "Contact form" from the other two, and a search
  // that ignores it makes them scroll for something they can describe.
  return `${form.title ?? ''} ${form.description ?? ''}`.toLowerCase().includes(term)
}

/**
 * What makes a form usable depends on the job.
 *
 * A sign batch delivers a finished document, so somebody has to be asked to
 * sign it — a form that routes nowhere would produce documents nobody is
 * invited to act on. A fill batch delivers a link to the public form instead,
 * so a signing round is irrelevant and what matters is that the link opens on
 * something that can still be answered.
 */
const isReady = (form) => (props.mode === 'fill'
  ? form.visibility === 'public' && !form.is_closed
  : !!form.has_signing_flow)

const readyForms = computed(() => {
  const ready = props.forms.filter(isReady)

  // The one sent last goes first. The server already orders by last edited,
  // which is a fair guess in a new workspace and a poor one in a working
  // week — editing a form is rare, sending it again is the whole point.
  if (props.lastSentFormId == null) return ready

  return [...ready].sort((a, b) =>
    Number(b.id === props.lastSentFormId) - Number(a.id === props.lastSentFormId),
  )
})

const blockedForms = computed(() => props.forms.filter((form) => !isReady(form)))

const visibleReady = computed(() => readyForms.value.filter(matchesSearch))

const visibleBlocked = computed(() => blockedForms.value.filter(matchesSearch))

const visibleForms = computed(() => [...visibleReady.value, ...visibleBlocked.value])

// The banner above already carries the explanation when nothing is sendable,
// so repeating it inside the disclosure would be the same paragraph twice.
const showBlockedExplainer = computed(
  () => readyForms.value.length > 0 && visibleBlocked.value.length > 0,
)

/**
 * Why this particular form cannot be used for the job selected.
 *
 * Stated per row rather than once at the top, because in a mixed list the
 * reasons differ: one form was never published, another was closed last week,
 * a third routes nowhere.
 */
const blockedReason = (form) => {
  if (props.mode === 'fill') {
    return form.is_closed
      ? t('bulk_send.step_form.blocked_closed')
      : t('bulk_send.step_form.blocked_not_public')
  }

  return form.signing_flow_enabled
    ? t('bulk_send.step_form.blocked_empty_chain')
    : t('bulk_send.step_form.blocked_disabled')
}

const clearFilters = () => {
  search.value = ''
}

/**
 * The facts that tell two forms with the same title apart.
 *
 * The signing-step count only appears for a signing batch: a fill batch does
 * not route anywhere, and a card reading "0 signing steps" beside a form that
 * is perfectly sendable reads as a fault rather than as detail.
 */
const metaLine = (form) => {
  const parts = []

  if (typeof form.fields_count === 'number') {
    parts.push(t('bulk_send.step_form.fields_count', { count: form.fields_count }, form.fields_count))
  }

  if (props.mode === 'sign' && typeof form.signing_steps_count === 'number') {
    parts.push(t('bulk_send.step_form.steps_badge', { count: form.signing_steps_count }, form.signing_steps_count))
  }

  parts.push(form.document_cost === 0
    ? t('bulk_send.step_form.cost_free')
    : t('bulk_send.step_form.cost_each'))

  if (form.updated_at) {
    parts.push(t('bulk_send.step_form.updated', { date: formatDate(form.updated_at) }))
  }

  return parts.join(' · ')
}

const formatDate = (value) =>
  formatDateTime(value, locale.value, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
</script>
