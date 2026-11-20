<template>
  <!--
    Docked to the bottom of the viewport rather than sitting inline above the
    list. On a phone the selection is made by thumb at the bottom of a long
    scroll, and an action bar pinned to the top of the page would be off-screen
    exactly when it is needed.
  -->
  <Transition
    enter-active-class="transition duration-150 ease-out"
    enter-from-class="translate-y-4 opacity-0"
    leave-active-class="transition duration-100 ease-in"
    leave-to-class="translate-y-4 opacity-0"
  >
    <div
      v-if="count"
      class="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      data-bottom-action-bar
      role="region"
      :aria-label="$t('contacts.bulk.aria')"
    >
      <div class="pointer-events-auto flex w-full max-w-2xl flex-wrap items-center gap-2 rounded-xl border border-neutral-200 bg-white p-2 shadow-lg dark:border-neutral-700 dark:bg-neutral-900">
        <div class="flex min-w-0 flex-1 items-center gap-2 ps-1">
          <UBadge
            color="primary"
            variant="subtle"
            :label="String(count)"
          />
          <span class="truncate text-sm text-ink-700">
            {{ selectedAllMatching ? $t('contacts.bulk.all_matching', { count }) : $t('contacts.bulk.selected', { count }) }}
          </span>
        </div>

        <UButton
          v-if="canSelectAllMatching"
          color="primary"
          variant="link"
          size="xs"
          :label="$t('contacts.bulk.select_all_matching', { count: total })"
          @click="emit('select-all-matching')"
        />

        <UDropdownMenu
          v-if="groups.length"
          :items="groupMenuItems"
        >
          <UButton
            color="neutral"
            variant="subtle"
            size="sm"
            icon="i-heroicons-rectangle-stack"
            trailing-icon="i-heroicons-chevron-up"
            :loading="busy"
            :label="$t('contacts.bulk.add_to_group')"
          />
        </UDropdownMenu>

        <UButton
          color="error"
          variant="subtle"
          size="sm"
          icon="i-heroicons-trash"
          :loading="busy"
          :label="$t('contacts.bulk.delete')"
          data-testid="bulk-delete"
          @click="emit('delete')"
        />

        <!--
          Export and "remove from group" live behind the overflow rather than on
          the bar. Five buttons wrap onto three lines on a phone, and these are
          the two nobody reaches for first — but hiding export on small screens
          entirely, as this did, meant the one place a selection can be exported
          from was a place phones never see.
        -->
        <UDropdownMenu :items="overflowMenuItems">
          <UButton
            color="neutral"
            variant="ghost"
            size="sm"
            icon="i-heroicons-ellipsis-horizontal"
            :aria-label="$t('contacts.more_actions')"
            data-testid="bulk-overflow"
          />
        </UDropdownMenu>

        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-heroicons-x-mark"
          :aria-label="$t('contacts.bulk.clear')"
          @click="emit('clear')"
        />
      </div>
    </div>
  </Transition>
</template>

<script setup>
/**
 * What you can do to a selection.
 *
 * "Select all matching" is offered separately from the header checkbox and
 * says its own count out loud, because the two mean very different things: the
 * checkbox takes the 25 rows on this page, the link takes all 900 search
 * results. Conflating them is how a user deletes far more, or far less, than
 * they meant to.
 */
import { computed } from 'vue'

const props = defineProps({
  count: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  pageSize: { type: Number, default: 25 },
  selectedAllMatching: { type: Boolean, default: false },
  groups: { type: Array, default: () => [] },
  busy: { type: Boolean, default: false },
  exporting: { type: Boolean, default: false },
})

const { t } = useI18n()

const emit = defineEmits([
  'delete',
  'export',
  'clear',
  'add-to-group',
  'remove-from-group',
  'select-all-matching',
])

// Only worth offering when the whole visible page is selected and there is
// more behind it. Otherwise it is a confusing option next to a partial
// selection the user made deliberately.
const canSelectAllMatching = computed(
  () => !props.selectedAllMatching
    && props.count >= Math.min(props.pageSize, props.total)
    && props.total > props.count,
)

const groupMenuItems = computed(() => [
  props.groups.map((group) => ({
    label: group.name,
    disabled: props.busy,
    onSelect: () => emit('add-to-group', group.id),
  })),
])

const overflowMenuItems = computed(() => {
  const items = [
    [
      {
        label: t('contacts.bulk.export'),
        icon: 'i-heroicons-arrow-down-tray',
        disabled: props.exporting,
        onSelect: () => emit('export'),
      },
    ],
  ]

  if (props.groups.length) {
    items.push([
      {
        label: t('contacts.bulk.remove_from_group'),
        icon: 'i-heroicons-minus-circle',
        disabled: props.busy,
        children: props.groups.map((group) => ({
          label: group.name,
          onSelect: () => emit('remove-from-group', group.id),
        })),
      },
    ])
  }

  return items
})
</script>
