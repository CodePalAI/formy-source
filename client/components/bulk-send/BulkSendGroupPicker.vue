<template>
  <div class="space-y-3">
    <!--
      No groups at all is the state this page used to handle by opening an
      empty dropdown — a control that looks broken, and says nothing about
      what a group is or how to get one.
    -->
    <div
      v-if="!loading && !groups.length"
      class="surface-panel-soft rounded-2xl px-6 py-10 text-center"
      data-testid="bulk-groups-empty"
    >
      <span class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
        <UIcon
          name="i-heroicons-user-group"
          class="h-6 w-6"
          aria-hidden="true"
        />
      </span>
      <h3 class="mt-3 text-base font-medium text-ink-900">
        {{ $t('bulk_send.groups.empty_title') }}
      </h3>
      <p class="mx-auto mt-1 max-w-sm text-sm text-ink-500">
        {{ $t('bulk_send.groups.empty_body') }}
      </p>
      <div class="mt-4 flex flex-wrap items-center justify-center gap-2">
        <UButton
          color="primary"
          variant="solid"
          icon="i-heroicons-user-plus"
          :label="$t('bulk_send.groups.empty_cta_pick')"
          @click="emit('switch-tab', 'contacts')"
        />
        <UButton
          color="neutral"
          variant="subtle"
          icon="i-heroicons-book-open"
          :label="$t('bulk_send.groups.empty_cta_book')"
          :to="{ name: 'contacts' }"
        />
      </div>
    </div>

    <div
      v-else-if="loading"
      class="grid grid-cols-1 gap-3 sm:grid-cols-2"
      aria-busy="true"
    >
      <USkeleton
        v-for="n in 4"
        :key="n"
        class="h-20 w-full rounded-2xl"
      />
    </div>

    <template v-else>
      <ul
        class="grid grid-cols-1 gap-3 sm:grid-cols-2"
        data-testid="bulk-group-list"
      >
        <li
          v-for="group in groups"
          :key="group.id"
        >
          <!--
            An emptied group stays clickable while it is selected. Disabling it
            outright would strand a selection the user has no way to remove.
          -->
          <button
            type="button"
            class="flex w-full items-center gap-3 rounded-2xl border p-4 text-start t-default focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-ink-200 disabled:hover:shadow-none"
            :class="isSelected(group.id)
              ? 'border-brand-500 bg-brand-50/60 shadow-glow-brand'
              : 'border-ink-200 bg-white hover:border-brand-300 hover:shadow-sm'"
            :aria-pressed="isSelected(group.id)"
            :disabled="!group.contacts_count && !isSelected(group.id)"
            :data-testid="`bulk-group-${group.id}`"
            @click="toggle(group.id)"
          >
            <span
              class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl t-fast"
              :class="isSelected(group.id)
                ? 'bg-brand-500 text-white'
                : 'bg-ink-100 text-ink-500'"
              aria-hidden="true"
            >
              <UIcon
                :name="isSelected(group.id) ? 'i-heroicons-check' : 'i-heroicons-user-group'"
                class="h-5 w-5"
              />
            </span>

            <span class="min-w-0 flex-1">
              <span class="block truncate text-sm font-medium text-ink-900">{{ group.name }}</span>
              <span class="block text-xs text-ink-500">
                <!--
                  An empty group is shown rather than hidden: it exists, the
                  owner made it, and its being empty is the fact they need.
                -->
                {{ group.contacts_count
                  ? $t('bulk_send.groups.member_count', { count: group.contacts_count }, group.contacts_count)
                  : $t('bulk_send.groups.empty_group') }}
              </span>
            </span>
          </button>
        </li>
      </ul>

      <p class="text-xs text-ink-500">
        {{ $t('bulk_send.groups.overlap_hint') }}
      </p>
    </template>
  </div>
</template>

<script setup>
/**
 * Which groups the batch goes to.
 *
 * Multi-select, because real lists are "everyone in HR and everyone in
 * finance" far more often than they are one tidy group. Overlap between them
 * is resolved on the server, so nobody receives the document twice.
 */
const props = defineProps({
  modelValue: { type: Array, default: () => [] },
  groups: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
})

const emit = defineEmits(['update:modelValue', 'switch-tab'])

const isSelected = (id) => props.modelValue.includes(id)

const toggle = (id) => {
  emit(
    'update:modelValue',
    isSelected(id)
      ? props.modelValue.filter((value) => value !== id)
      : [...props.modelValue, id],
  )
}
</script>
