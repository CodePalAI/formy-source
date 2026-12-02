<template>
  <div class="space-y-3">
    <div class="flex flex-col gap-2 sm:flex-row sm:items-center">
      <UInput
        v-model="search"
        :dir="fieldDir(search)"
        icon="i-heroicons-magnifying-glass"
        size="md"
        class="flex-1"
        :placeholder="$t('bulk_send.contacts.search')"
        :aria-label="$t('bulk_send.contacts.search')"
        data-testid="bulk-contact-search"
      />

      <UButton
        v-if="contacts.length"
        color="neutral"
        variant="subtle"
        size="md"
        :label="allOnPageSelected ? $t('bulk_send.contacts.deselect_page') : $t('bulk_send.contacts.select_page')"
        @click="togglePage"
      />
    </div>

    <!--
      Searching hits the server, so results arrive after a pause. With no live
      region a screen-reader user types and is told nothing at all while the
      list silently becomes a different list.
    -->
    <p
      class="sr-only"
      role="status"
      aria-live="polite"
    >
      {{ announcement }}
    </p>

    <div
      v-if="loading"
      class="space-y-2"
      aria-busy="true"
    >
      <USkeleton
        v-for="n in 5"
        :key="n"
        class="h-14 w-full rounded-xl"
      />
    </div>

    <div
      v-else-if="!contacts.length"
      class="surface-panel-soft rounded-2xl px-6 py-10 text-center"
    >
      <template v-if="search">
        <p class="text-sm text-ink-500">
          {{ $t('bulk_send.contacts.no_results') }}
        </p>
        <UButton
          class="mt-3"
          color="neutral"
          variant="subtle"
          :label="$t('bulk_send.contacts.clear_search')"
          @click="search = ''"
        />
      </template>
      <template v-else>
        <span class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
          <UIcon
            name="i-heroicons-book-open"
            class="h-6 w-6"
            aria-hidden="true"
          />
        </span>
        <h3 class="mt-3 text-base font-medium text-ink-900">
          {{ $t('bulk_send.contacts.empty_title') }}
        </h3>
        <p class="mx-auto mt-1 max-w-sm text-sm text-ink-500">
          {{ $t('bulk_send.contacts.empty_body') }}
        </p>
        <div class="mt-4 flex flex-wrap items-center justify-center gap-2">
          <UButton
            color="primary"
            icon="i-heroicons-clipboard-document"
            :label="$t('bulk_send.contacts.empty_cta_paste')"
            @click="emit('switch-tab', 'import')"
          />
          <UButton
            color="neutral"
            variant="subtle"
            :label="$t('bulk_send.contacts.empty_cta_book')"
            :to="{ name: 'contacts' }"
          />
        </div>
      </template>
    </div>

    <ul
      v-else
      class="divide-y divide-ink-100 overflow-hidden rounded-2xl border border-ink-200 bg-white"
      data-testid="bulk-contact-list"
    >
      <li
        v-for="contact in contacts"
        :key="contact.id"
      >
        <label
          class="flex cursor-pointer items-center gap-3 p-3 t-fast hover:bg-ink-50"
          :class="isSelected(contact.id) ? 'bg-brand-50/50' : ''"
        >
          <UCheckbox
            :model-value="isSelected(contact.id)"
            :aria-label="contact.name || contact.email"
            @update:model-value="toggle(contact)"
          />

          <span class="min-w-0 flex-1">
            <span class="block truncate text-sm font-medium text-ink-900">
              {{ contact.name || contact.email }}
            </span>
            <!--
              Addresses forced LTR. Left to inherit RTL they render with the
              domain stranded on the wrong end and read as typos to the person
              checking them. Alignment still follows the page, so it is set as
              a style rather than an `rtl:` utility — those resolve against
              this element's own dir and would always land left.
            -->
            <span
              class="block truncate text-xs text-ink-500"
              dir="ltr"
              :style="{ textAlign: isRtl ? 'right' : 'left' }"
            >
              {{ contact.email }}
              <span v-if="contact.company"> · {{ contact.company }}</span>
            </span>
          </span>
        </label>
      </li>
    </ul>

    <div
      v-if="lastPage > 1"
      class="flex justify-center"
    >
      <UPagination
        :page="page"
        :total="total"
        :items-per-page="perPage"
        @update:page="emit('update:page', $event)"
      />
    </div>
  </div>
</template>

<script setup>
/**
 * Picking people one at a time.
 *
 * The address book is the one list in the product that genuinely grows
 * without bound, so search and paging happen on the server and the selection
 * is held as whole contacts rather than ids — a person selected on page one
 * has to keep their name on the review screen after the list has moved on to
 * page four.
 */
import { computed } from 'vue'
import { fieldDir } from '~/lib/bidi.js'

const props = defineProps({
  modelValue: { type: Array, default: () => [] },
  contacts: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
  total: { type: Number, default: 0 },
  page: { type: Number, default: 1 },
  lastPage: { type: Number, default: 1 },
  perPage: { type: Number, default: 25 },
  search: { type: String, default: '' },
})

const emit = defineEmits(['update:modelValue', 'update:page', 'update:search', 'switch-tab'])

const { t } = useI18n()
const { isRtl } = useAppDirection()

const search = computed({
  get: () => props.search,
  set: (value) => emit('update:search', value),
})

const selectedIds = computed(() => new Set(props.modelValue.map((contact) => contact.id)))

const isSelected = (id) => selectedIds.value.has(id)

const announcement = computed(() =>
  props.loading
    ? t('bulk_send.contacts.loading')
    : t('bulk_send.contacts.results', { count: props.total }, props.total),
)

const toggle = (contact) => {
  emit(
    'update:modelValue',
    isSelected(contact.id)
      ? props.modelValue.filter((selected) => selected.id !== contact.id)
      : [...props.modelValue, contact],
  )
}

const allOnPageSelected = computed(
  () => props.contacts.length > 0 && props.contacts.every((contact) => isSelected(contact.id)),
)

// Scoped to the page on purpose. "Select all" across a server-paginated book
// would silently commit the owner to a list they have never seen, which is
// exactly the kind of surprise a send cannot take back.
const togglePage = () => {
  if (allOnPageSelected.value) {
    const pageIds = new Set(props.contacts.map((contact) => contact.id))

    emit('update:modelValue', props.modelValue.filter((contact) => !pageIds.has(contact.id)))

    return
  }

  const merged = [...props.modelValue]

  props.contacts.forEach((contact) => {
    if (!isSelected(contact.id)) merged.push(contact)
  })

  emit('update:modelValue', merged)
}
</script>
