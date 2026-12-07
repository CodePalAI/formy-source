<template>
  <div
    :dir="isRtl ? 'rtl' : 'ltr'"
    class="flex flex-col min-h-screen"
  >
    <div class="flex-1 px-4 py-6 sm:px-8 md:px-10">
      <div class="mx-auto w-full max-w-6xl">
        <AppBreadcrumbs :items="breadcrumbs" />

        <header class="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div class="min-w-0">
            <h1 class="text-2xl font-semibold tracking-tight text-ink-900 leading-tight">
              {{ $t('contacts.title') }}
            </h1>
            <p class="mt-1 text-sm text-ink-500 max-w-prose">
              {{ $t('contacts.subtitle') }}
            </p>
          </div>

          <!--
            Add is the primary action and stays a button on every width. Import,
            export and group management are secondary and collapse into an
            overflow menu on a phone, where three more buttons would push the
            search field below the fold.
          -->
          <div class="flex shrink-0 items-center gap-2">
            <!--
              Quiet, but present at every width. The automatic tour is
              suppressed below 640px on purpose, so this button is the only
              route a phone-only owner has to it. See bulk-send.vue.
            -->
            <UButton
              color="neutral"
              variant="ghost"
              icon="i-heroicons-question-mark-circle"
              :aria-label="$t('contacts.tour.replay')"
              :title="$t('contacts.tour.replay')"
              data-tour-replay="contacts"
              @click="replayTour"
            />

            <UDropdownMenu :items="toolMenuItems">
              <UButton
                color="neutral"
                variant="subtle"
                icon="i-heroicons-ellipsis-horizontal"
                :aria-label="$t('contacts.more_actions')"
                data-testid="contacts-tools"
                data-tour="contacts-tools"
              />
            </UDropdownMenu>

            <UButton
              class="hidden sm:inline-flex"
              color="primary"
              icon="i-heroicons-plus"
              :label="$t('contacts.add')"
              data-testid="contacts-add"
              data-tour="contacts-add"
              @click="openCreate"
            />
          </div>
        </header>

        <div
          class="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center"
          data-tour="contacts-filters"
        >
          <UInput
            ref="searchInput"
            v-model="search"
            :dir="fieldDir(search)"
            icon="i-heroicons-magnifying-glass"
            :placeholder="$t('contacts.search_placeholder')"
            class="sm:max-w-xs"
            :aria-label="$t('contacts.search_placeholder')"
            data-testid="contacts-search"
          />

          <USelect
            v-model="groupId"
            :items="groupFilterOptions"
            value-key="value"
            class="sm:max-w-xs"
            :aria-label="$t('contacts.filter_group')"
          />

          <!-- Sorting on a phone, where there are no column headers to click. -->
          <USelect
            v-model="sortChoice"
            :items="sortOptions"
            value-key="value"
            class="sm:hidden"
            :aria-label="$t('contacts.sort.aria')"
          />

          <p
            v-if="!isLoading && !isError"
            class="shrink-0 text-sm text-ink-500 sm:ms-auto"
          >
            {{ $t('contacts.results_announcement', { count: total }, total) }}
          </p>
        </div>

        <!--
          Searching filters server-side, so results arrive after a pause. With
          no live region a screen-reader user types a query and is told
          nothing whatsoever — the list silently becomes different.
        -->
        <p
          class="sr-only"
          role="status"
          aria-live="polite"
        >
          {{ resultAnnouncement }}
        </p>

        <DashboardErrorState
          v-if="isError"
          :title="$t('contacts.load_error')"
          :loading="isFetching"
          data-testid="contacts-load-error"
          @retry="refetch()"
        />

        <div
          v-else-if="isLoading"
          class="space-y-2"
          aria-busy="true"
        >
          <USkeleton
            v-for="n in 6"
            :key="n"
            class="h-16 w-full"
          />
        </div>

        <!--
          Three distinct empty states. "No contacts yet" and "nothing matched
          your search" need different words and different actions: offering
          "add your first contact" to somebody who mistyped a search is telling
          them their address book is empty when it is not.
        -->
        <UCard
          v-else-if="!contacts.length && !isFiltered"
          class="text-center"
          data-tour="contacts-empty"
        >
          <div class="py-10">
            <UIcon
              name="i-heroicons-user-group"
              class="mx-auto h-10 w-10 text-ink-300"
              aria-hidden="true"
            />
            <h2 class="mt-3 text-base font-medium text-ink-900">
              {{ $t('contacts.empty_title') }}
            </h2>
            <p class="mx-auto mt-1 max-w-md text-sm text-ink-500">
              {{ $t('contacts.empty_body') }}
            </p>
            <div class="mt-4 flex flex-wrap items-center justify-center gap-2">
              <UButton
                color="primary"
                icon="i-heroicons-plus"
                :label="$t('contacts.add')"
                @click="openCreate"
              />
              <!--
                Import is given equal billing in the empty state on purpose:
                somebody arriving with a list of two hundred people is exactly
                the person who must not be shown only "add one contact".
              -->
              <UButton
                color="neutral"
                variant="subtle"
                icon="i-heroicons-arrow-up-tray"
                :label="$t('contacts.import.title')"
                data-testid="contacts-empty-import"
                @click="importOpen = true"
              />
            </div>
          </div>
        </UCard>

        <UCard
          v-else-if="!contacts.length"
          class="text-center"
        >
          <div class="py-10">
            <p class="text-sm text-ink-500">
              {{ $t('contacts.no_results') }}
            </p>
            <UButton
              class="mt-3"
              color="neutral"
              variant="subtle"
              :label="$t('contacts.clear_filters')"
              @click="clearFilters"
            />
          </div>
        </UCard>

        <div
          v-else
          class="overflow-hidden rounded-xl border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900"
          data-testid="contacts-list"
          data-tour="contacts-list"
        >
          <!-- Column headers exist only where there is room to click them. -->
          <div class="hidden items-center gap-3 border-b border-neutral-200 px-4 py-2 text-xs font-medium text-ink-500 sm:flex dark:border-neutral-700">
            <UCheckbox
              :model-value="headerCheckboxState"
              :aria-label="$t('contacts.bulk.select_page')"
              @update:model-value="togglePage"
            />

            <button
              type="button"
              class="flex flex-1 items-center gap-1 text-start hover:text-ink-800"
              @click="toggleSort('name')"
            >
              {{ $t('contacts.name') }}
              <UIcon
                v-if="sort === 'name'"
                :name="directionIcon"
                class="size-3"
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              class="hidden w-48 items-center gap-1 text-start hover:text-ink-800 lg:flex"
              @click="toggleSort('company')"
            >
              {{ $t('contacts.company') }}
              <UIcon
                v-if="sort === 'company'"
                :name="directionIcon"
                class="size-3"
                aria-hidden="true"
              />
            </button>

            <span class="hidden w-40 md:block">{{ $t('contacts.groups') }}</span>
            <span class="w-16" />
          </div>

          <ul class="divide-y divide-neutral-100 dark:divide-neutral-800">
            <li
              v-for="(contact, index) in contacts"
              :key="contact.id"
              class="group flex items-center gap-3 px-3 py-3 transition-colors sm:px-4"
              :class="isSelected(contact.id)
                ? 'bg-primary-50/60 dark:bg-primary-950/20'
                : 'hover:bg-neutral-50 dark:hover:bg-neutral-800/50'"
            >
              <UCheckbox
                :model-value="isSelected(contact.id)"
                :aria-label="$t('contacts.bulk.select_one', { name: contact.name || contact.email })"
                @pointerdown="rememberRangeModifier"
                @keydown="rememberRangeModifier"
                @update:model-value="() => toggleOne(contact.id, index)"
              />

              <ContactAvatar
                :contact="contact"
                class="hidden sm:inline-flex"
              />

              <!--
                The whole row opens the detail panel. On a phone there is no
                room for hover actions, and a row that only responds to a small
                pencil icon is a row most people never open.
              -->
              <button
                type="button"
                class="min-w-0 flex-1 text-start"
                :aria-label="$t('contacts.detail.open_aria', { name: contact.name || contact.email })"
                @click="openDetail(contact)"
              >
                <p class="truncate text-sm font-medium text-ink-900">
                  <bdi>{{ contact.name || contact.email }}</bdi>
                </p>
                <!--
                  Address and phone forced LTR. Left to inherit RTL they render
                  with the domain or country code stranded on the wrong end and
                  read as typos to the person checking them. Alignment still has
                  to follow the page, so it is set as a style rather than a
                  logical/`rtl:` utility — those resolve against this element's
                  own `dir="ltr"` and would always land on the left.
                -->
                <p
                  class="truncate text-sm text-ink-500"
                  dir="ltr"
                  :style="{ textAlign: isRtl ? 'right' : 'left' }"
                >
                  {{ contact.email }}
                  <span v-if="contact.phone"> · {{ contact.phone }}</span>
                </p>
                <p
                  v-if="contact.company"
                  class="truncate text-xs text-ink-500 lg:hidden"
                >
                  <bdi>{{ contact.company }}</bdi>
                </p>
              </button>

              <span class="hidden w-48 truncate text-sm text-ink-500 lg:block">
                <bdi>{{ contact.company || '—' }}</bdi>
              </span>

              <span class="hidden w-40 shrink-0 md:block">
                <span
                  v-if="contact.groups?.length"
                  class="flex flex-wrap gap-1"
                >
                  <UBadge
                    v-for="group in contact.groups.slice(0, 2)"
                    :key="group.id"
                    color="neutral"
                    variant="subtle"
                    size="sm"
                    class="max-w-[7rem] truncate"
                    :label="group.name"
                  />
                  <UBadge
                    v-if="contact.groups.length > 2"
                    color="neutral"
                    variant="subtle"
                    size="sm"
                    :label="`+${contact.groups.length - 2}`"
                  />
                </span>
                <span
                  v-else
                  class="text-sm text-ink-300"
                >—</span>
              </span>

              <div class="flex w-16 shrink-0 items-center justify-end gap-0.5">
                <UButton
                  class="hidden sm:inline-flex sm:opacity-0 sm:transition-opacity sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                  color="neutral"
                  variant="ghost"
                  size="sm"
                  icon="i-heroicons-pencil-square"
                  :aria-label="$t('contacts.edit_aria', { name: contact.name || contact.email })"
                  @click="openEdit(contact)"
                />
                <UDropdownMenu :items="rowMenuItems(contact)">
                  <UButton
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    icon="i-heroicons-ellipsis-vertical"
                    :aria-label="$t('contacts.row_actions_aria', { name: contact.name || contact.email })"
                  />
                </UDropdownMenu>
              </div>
            </li>
          </ul>
        </div>

        <div
          v-if="!isError && lastPage > 1"
          class="mt-4 flex justify-center"
        >
          <UPagination
            v-model:page="page"
            :total="total"
            :items-per-page="PAGE_SIZE"
          />
        </div>

        <!--
          Clearance for whatever is floating over the bottom of the viewport:
          the add button on a phone, the action bar once anything is ticked.
          Without it the last row of a long list sits underneath both.
        -->
        <div
          class="h-20 sm:h-0"
          :class="selectedCount ? 'sm:h-20' : ''"
          aria-hidden="true"
        />
      </div>
    </div>

    <!--
      A floating add button on phones only. The header button is above the fold
      on a desktop; after scrolling a hundred contacts on a phone it is not.
    -->
    <UButton
      v-if="!selectedCount"
      class="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] end-4 z-30 shadow-lg sm:hidden"
      color="primary"
      size="xl"
      icon="i-heroicons-plus"
      :aria-label="$t('contacts.add')"
      @click="openCreate"
    />

    <ContactBulkBar
      v-if="!isError"
      :count="selectedCount"
      :total="total"
      :page-size="PAGE_SIZE"
      :selected-all-matching="selectAllMatching"
      :groups="groups"
      :busy="bulkBusy"
      :exporting="exporting"
      @delete="bulkDeleteOpen = true"
      @export="exportSelection"
      @clear="clearSelection"
      @add-to-group="bulkAddToGroup"
      @remove-from-group="bulkRemoveFromGroup"
      @select-all-matching="selectAllMatching = true"
    />

    <ContactFormModal
      v-model="modalOpen"
      :contact="editing"
      :groups="groups"
      :workspace-id="workspaceId"
      @saved="onSaved"
    />

    <ContactImportModal
      v-model="importOpen"
      :groups="groups"
      :workspace-id="workspaceId"
      @imported="onImported"
    />

    <ContactGroupsModal
      v-model="groupsOpen"
      :workspace-id="workspaceId"
    />

    <ContactDetailSlideover
      v-model="detailOpen"
      :contact-id="detailId"
      :workspace-id="workspaceId"
      @edit="onDetailEdit"
      @delete="onDetailDelete"
    />

    <UModal
      v-model:open="deleteOpen"
      :title="$t('contacts.delete_title')"
    >
      <template #body>
        <p class="text-sm text-ink-600">
          {{ $t('contacts.delete_body', { name: deleting?.name || deleting?.email }) }}
        </p>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            :label="$t('contacts.cancel')"
            @click="deleteOpen = false"
          />
          <UButton
            color="error"
            :loading="removing"
            :label="$t('contacts.delete_confirm')"
            @click="doDelete"
          />
        </div>
      </template>
    </UModal>

    <UModal
      v-model:open="bulkDeleteOpen"
      :title="$t('contacts.bulk.delete_title')"
    >
      <template #body>
        <p class="text-sm text-ink-600">
          {{ selectAllMatching
            ? $t('contacts.bulk.delete_body_all', { count: total })
            : $t('contacts.bulk.delete_body', { count: selectedCount }) }}
        </p>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            :label="$t('contacts.cancel')"
            @click="bulkDeleteOpen = false"
          />
          <UButton
            color="error"
            :loading="bulkBusy"
            :label="$t('contacts.delete_confirm')"
            data-testid="bulk-delete-confirm"
            @click="doBulkDelete"
          />
        </div>
      </template>
    </UModal>

    <TourOffer
      beside-sidebar
      :show="tourOffered"
      i18n-prefix="contacts.tour.offer"
      test-id="contacts-tour-offer"
      @start="acceptTourOffer"
      @dismiss="dismissTourOffer"
    />
  </div>
</template>

<script setup>
/**
 * The workspace address book.
 *
 * Exists so a signing round can be addressed to people rather than to retyped
 * strings — retyping is where the typos come from, and a mistyped address in a
 * signing chain does not fail loudly. It produces a document sitting unread
 * while everyone believes it was delivered.
 *
 * Built around the assumption that the book arrives from somewhere else. Almost
 * nobody types two hundred contacts one at a time, so import, bulk actions and
 * group management are first-class here rather than buried: a book that can
 * only be filled a row at a time is one that stays empty, and an empty book
 * sends everyone back to retyping addresses.
 */
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useContacts, useContactGroups } from '~/composables/query/useContacts'
import { downloadCsv } from '~/lib/contacts/csv'
import { fieldDir } from '~/lib/bidi.js'
import ContactFormModal from '~/components/contacts/ContactFormModal.vue'
import ContactImportModal from '~/components/contacts/ContactImportModal.vue'
import ContactGroupsModal from '~/components/contacts/ContactGroupsModal.vue'
import ContactDetailSlideover from '~/components/contacts/ContactDetailSlideover.vue'
import ContactBulkBar from '~/components/contacts/ContactBulkBar.vue'
import ContactAvatar from '~/components/contacts/ContactAvatar.vue'
import AppBreadcrumbs from '~/components/dashboard/AppBreadcrumbs.vue'
import DashboardErrorState from '~/components/dashboard/states/DashboardErrorState.vue'
import TourOffer from '~/components/onboarding/TourOffer.vue'
import { useTourOffer } from '~/composables/useTourOffer.js'

definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

const PAGE_SIZE = 25

const { t } = useI18n()
const { isRtl } = useAppDirection()
const { dashboardCrumb } = useBreadcrumbs()
const breadcrumbs = computed(() => [dashboardCrumb(), { label: t('contacts.title') }])
const alert = useAlert()

const { current } = useCurrentWorkspace()
const workspaceId = computed(() => current.value?.id ?? null)

const search = ref('')
const groupId = ref(null)
const page = ref(1)
const sort = ref('name')
const direction = ref('asc')

// Debounced so a fast typist does not fire a request per keystroke against a
// list that is paginated server-side anyway.
const debouncedSearch = ref('')
let searchTimer = null

watch(search, (value) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    debouncedSearch.value = value
    // A new search with the old page number lands on page 3 of 1 result.
    page.value = 1
  }, 250)
})

watch(groupId, () => {
  page.value = 1
})

const { query, contacts, total, lastPage, remove, bulk, exportCsv } = useContacts(workspaceId, {
  search: debouncedSearch,
  groupId,
  page,
  sort,
  direction,
})

const { groups, query: groupsQuery } = useContactGroups(workspaceId)

/**
 * A page number can outlive the results it pointed at.
 *
 * Deleting the last four contacts while on page 7 leaves the request asking
 * for a page that no longer exists, and an out-of-range page comes back empty
 * — which the list below cannot tell apart from an address book with nobody in
 * it. It would offer "add your first contact" to somebody who has four hundred.
 */
watch([lastPage, query.isSuccess, query.isPlaceholderData], ([value, isSuccess, isPlaceholderData]) => {
  if (!isSuccess || isPlaceholderData) return
  const max = Math.max(1, value)

  if (page.value > max) page.value = max
})

/**
 * A group can be deleted from the groups dialog while it is the active filter.
 * Left alone, the list goes on filtering by an id nothing matches any more, and
 * the select shows no selection at all — an empty list with nothing on screen
 * to explain it. Waits for the query to have actually loaded, so the empty
 * array every list starts as never clears a filter the user just set.
 */
watch(groups, (list) => {
  if (!groupsQuery.isSuccess.value || !groupId.value) return

  if (!list.some((group) => group.id === groupId.value)) groupId.value = null
})

const { isLoading, isFetching, isError, refetch } = query
const isFiltered = computed(() => !!debouncedSearch.value || !!groupId.value)

const resultAnnouncement = computed(() => {
  if (isError.value) return ''
  if (isLoading.value) return t('contacts.loading_announcement')

  return t('contacts.results_announcement', { count: total.value }, total.value)
})

const groupFilterOptions = computed(() => [
  { value: null, label: t('contacts.all_groups') },
  ...groups.value.map((group) => ({
    value: group.id,
    label: `${group.name} (${group.contacts_count ?? 0})`,
  })),
])

// --- Sorting ---------------------------------------------------------------

const directionIcon = computed(() =>
  direction.value === 'asc' ? 'i-heroicons-bars-arrow-up' : 'i-heroicons-bars-arrow-down',
)

const toggleSort = (column) => {
  if (sort.value === column) {
    direction.value = direction.value === 'asc' ? 'desc' : 'asc'
  } else {
    sort.value = column
    direction.value = 'asc'
  }

  page.value = 1
}

const sortOptions = computed(() => [
  { value: 'name:asc', label: t('contacts.sort.name_asc') },
  { value: 'name:desc', label: t('contacts.sort.name_desc') },
  { value: 'company:asc', label: t('contacts.sort.company_asc') },
  { value: 'created_at:desc', label: t('contacts.sort.newest') },
  { value: 'created_at:asc', label: t('contacts.sort.oldest') },
])

const sortChoice = computed({
  get: () => `${sort.value}:${direction.value}`,
  set: (value) => {
    const [column, dir] = value.split(':')

    sort.value = column
    direction.value = dir
    page.value = 1
  },
})

// --- Selection -------------------------------------------------------------

const selectedIds = ref(new Set())
const selectAllMatching = ref(false)
let lastToggledIndex = null

const isSelected = (id) => selectedIds.value.has(id)

const selectedCount = computed(() =>
  selectAllMatching.value ? total.value : selectedIds.value.size,
)

const someSelected = computed(() => selectedIds.value.size > 0)

const allPageSelected = computed(
  () => contacts.value.length > 0
    && contacts.value.every((contact) => selectedIds.value.has(contact.id)),
)

/**
 * The header tick, as the checkbox itself understands it.
 *
 * Nuxt UI has no `indeterminate` prop — the mixed state is the *value*
 * `'indeterminate'`, and passing a boolean plus a separate flag silently
 * renders a plain unticked box. Which reads as "nothing is selected" at the
 * exact moment a bulk bar is telling the user that twelve rows are.
 */
const headerCheckboxState = computed(() => {
  if (allPageSelected.value) return true

  return someSelected.value ? 'indeterminate' : false
})

const clearSelection = () => {
  selectedIds.value = new Set()
  selectAllMatching.value = false
  lastToggledIndex = null
}

/**
 * Whether the modifier was down when this toggle started.
 *
 * Read on the way *in* rather than from the click, because the checkbox
 * toggles on its own click handler and ours runs after it — by then the anchor
 * has already moved to the row just clicked, and a range select can never
 * trigger. `pointerdown` and `keydown` both land before that.
 */
let rangeModifier = false

const rememberRangeModifier = (event) => {
  rangeModifier = event.shiftKey === true
}

/**
 * Shift-click selects the range, as every file manager and spreadsheet does.
 * Without it, adding forty consecutive people means forty clicks.
 */
const toggleOne = (id, index) => {
  const next = new Set(selectedIds.value)
  const extending = rangeModifier && lastToggledIndex !== null && lastToggledIndex !== index

  rangeModifier = false

  if (extending) {
    const [from, to] = [lastToggledIndex, index].sort((a, b) => a - b)

    contacts.value.slice(from, to + 1).forEach((contact) => next.add(contact.id))
  } else if (next.has(id)) {
    next.delete(id)
  } else {
    next.add(id)
  }

  selectedIds.value = next
  lastToggledIndex = index

  // Any manual change ends "all matching": the user is now curating a specific
  // list, and silently keeping the whole-result-set flag would act on 900 rows
  // when they can see 24 ticked.
  selectAllMatching.value = false
}

const togglePage = () => {
  const next = new Set(selectedIds.value)

  if (allPageSelected.value) {
    contacts.value.forEach((contact) => next.delete(contact.id))
  } else {
    contacts.value.forEach((contact) => next.add(contact.id))
  }

  selectedIds.value = next
  selectAllMatching.value = false
}

// Switching workspaces, paging, filtering or sorting invalidate a selection the user can no
// longer see. Carrying it silently across is how a bulk delete hits rows nobody
// remembers ticking — and re-sorting is the quiet one, because the count in the
// bar stays right while the rows behind it become a different 25 people.
watch([workspaceId, debouncedSearch, groupId, page, sort, direction], clearSelection)

// --- Bulk actions ----------------------------------------------------------

const bulkMutation = bulk()
const bulkBusy = computed(() => bulkMutation.isPending.value)
const bulkDeleteOpen = ref(false)

const runBulk = (payload, successMessage) => {
  bulkMutation.mutate(payload, {
    onSuccess: (data) => {
      clearSelection()
      bulkDeleteOpen.value = false
      alert.success(successMessage(data?.affected ?? 0))
    },
    onError: () => alert.error(t('contacts.bulk.failed')),
  })
}

const doBulkDelete = () =>
  runBulk(
    {
      action: 'delete',
      ids: [...selectedIds.value],
      all: selectAllMatching.value,
    },
    (count) => t('contacts.bulk.deleted', { count }),
  )

const bulkAddToGroup = (targetGroupId) =>
  runBulk(
    {
      action: 'add_group',
      ids: [...selectedIds.value],
      all: selectAllMatching.value,
      groupId: targetGroupId,
    },
    (count) => t('contacts.bulk.added_to_group', { count }),
  )

// The other half of the pair. Adding two hundred people to the wrong group is
// an easy mistake to make from a dropdown, and without this the only way back
// is opening two hundred contacts one at a time.
const bulkRemoveFromGroup = (targetGroupId) =>
  runBulk(
    {
      action: 'remove_group',
      ids: [...selectedIds.value],
      all: selectAllMatching.value,
      groupId: targetGroupId,
    },
    (count) => t('contacts.bulk.removed_from_group', { count }),
  )

// --- Export ----------------------------------------------------------------

// A whole-book export is a streamed query that can take a few seconds. With no
// pending state the button looks inert, and the reasonable response to an inert
// button is to press it again — which downloads the file twice.
const exporting = ref(false)

const exportBook = (ids = []) => {
  if (exporting.value) return

  if (!total.value) {
    alert.error(t('contacts.export.empty'))

    return
  }

  exporting.value = true

  exportCsv(ids)
    .then((csv) => {
      downloadCsv(`contacts-${new Date().toISOString().slice(0, 10)}.csv`, csv)
      alert.success(t('contacts.export.done'))
    })
    .catch(() => alert.error(t('contacts.export.failed')))
    .finally(() => {
      exporting.value = false
    })
}

/**
 * Export from the selection toolbar.
 *
 * Exports the ticked rows, not the whole view — a bar that says "3 selected"
 * handing back 900 rows is the kind of surprise that gets noticed after the
 * file has already been sent to somebody. "All matching" has no id list by
 * definition, so it falls through to the filtered view, which is the same set.
 */
const exportSelection = () =>
  exportBook(selectAllMatching.value ? [] : [...selectedIds.value])

// --- Modals ----------------------------------------------------------------

const modalOpen = ref(false)
const importOpen = ref(false)
const groupsOpen = ref(false)
const detailOpen = ref(false)
const detailId = ref(null)
const editing = ref(null)

const openCreate = () => {
  editing.value = null
  modalOpen.value = true
}

const openEdit = (contact) => {
  editing.value = contact
  modalOpen.value = true
}

const openDetail = (contact) => {
  detailId.value = contact.id
  detailOpen.value = true
}

const onSaved = () => {
  modalOpen.value = false
  editing.value = null
}

const onImported = (result) => {
  const created = result?.created ?? 0
  const updated = result?.updated ?? 0

  if (created || updated) {
    alert.success(t('contacts.import.summary', { created, updated }))
  }
}

const onDetailEdit = (contact) => {
  detailOpen.value = false
  openEdit(contact)
}

const onDetailDelete = (contact) => {
  detailOpen.value = false
  confirmDelete(contact)
}

const toolMenuItems = computed(() => [
  [
    {
      label: t('contacts.import.title'),
      icon: 'i-heroicons-arrow-up-tray',
      onSelect: () => {
        importOpen.value = true
      },
    },
    {
      label: t('contacts.export.action'),
      icon: 'i-heroicons-arrow-down-tray',
      disabled: exporting.value,
      onSelect: () => exportBook(),
    },
  ],
  [
    {
      label: t('contacts.groups_modal.title'),
      icon: 'i-heroicons-rectangle-stack',
      onSelect: () => {
        groupsOpen.value = true
      },
    },
  ],
])

const rowMenuItems = (contact) => [
  [
    {
      label: t('contacts.detail.open'),
      icon: 'i-heroicons-eye',
      onSelect: () => openDetail(contact),
    },
    {
      label: t('contacts.detail.edit'),
      icon: 'i-heroicons-pencil-square',
      onSelect: () => openEdit(contact),
    },
  ],
  [
    {
      label: t('contacts.delete_confirm'),
      icon: 'i-heroicons-trash',
      color: 'error',
      onSelect: () => confirmDelete(contact),
    },
  ],
]

// --- Single delete ---------------------------------------------------------

const deleteOpen = ref(false)
const deleting = ref(null)
const removeMutation = remove()
const removing = computed(() => removeMutation.isPending.value)

const confirmDelete = (contact) => {
  deleting.value = contact
  deleteOpen.value = true
}

const doDelete = () => {
  if (!deleting.value) return

  removeMutation.mutate(
    { id: deleting.value.id },
    {
      onSuccess: () => {
        deleteOpen.value = false
        deleting.value = null
        alert.success(t('contacts.deleted'))
      },
      onError: () => alert.error(t('contacts.delete_failed')),
    },
  )
}

const clearFilters = () => {
  search.value = ''
  debouncedSearch.value = ''
  groupId.value = null
  page.value = 1
}

// --- Keyboard --------------------------------------------------------------

const searchInput = ref(null)

/**
 * `/` to search, `n` for a new contact — the two shortcuts every list tool has.
 *
 * Suppressed while typing, or the letter `n` would be unusable inside the very
 * form the shortcut opens. Suppressed again while anything is layered over the
 * page: a window listener has no idea a dialog is open, so `n` in the middle of
 * the import wizard would stack a second modal behind the first, and `/` would
 * move focus to a search field the user cannot see. Asking the document what is
 * open catches dropdowns and select popovers too, which tracking our own dialog
 * flags never would.
 */
const OVERLAY_SELECTOR = '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]'

const onKeydown = (event) => {
  if (event.key !== '/' && event.key !== 'n') return

  const target = event.target
  const isTyping = target?.tagName === 'INPUT'
    || target?.tagName === 'TEXTAREA'
    || target?.isContentEditable

  if (isTyping || event.metaKey || event.ctrlKey || event.altKey) return
  if (document.querySelector(OVERLAY_SELECTOR)) return

  if (event.key === '/') {
    event.preventDefault()
    // `inputRef` is what the component exposes. Digging for the `input` inside
    // its root element instead would break the day the wrapper markup changes,
    // and fail silently — the shortcut would just stop doing anything.
    searchInput.value?.inputRef?.focus()
  } else {
    event.preventDefault()
    openCreate()
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  clearTimeout(searchTimer)
})

useOpnSeoMeta({
  title: t('contacts.title'),
  // The address book is workspace data; it has no business in an index.
  robots: 'noindex, nofollow',
})

// --- Guided tour ---
//
// Offered (TourOffer) once the address book has actually painted, gated on the
// server-side `contacts_tour_completed_at` flag so it follows the user across
// devices rather than per browser. "Not now", or the tour closing however it
// closes, is written as seen so the offer never comes back. `tourAttempted`
// guards against the watcher re-firing.
const { data: currentUser } = useAuth().user()
const completeTourMutation = useAuth().completeTour('contacts')
const { startTour: startContactsTour } = useContactsTour()
const tourAttempted = ref(false)
const { offered: tourOffered, offer: offerTour, accept: acceptTourOffer, dismiss: dismissTourOffer } = useTourOffer({
  start: () => startContactsTour({
    waitForAnchors: true,
    prepare: closeOverlays,
    onFinish: () => completeTourMutation.mutate(),
  }),
  complete: () => completeTourMutation.mutate(),
})

// The anchor check only measures an element's box, so a header button sitting
// behind an open slide-over still looks perfectly visible to it. Every overlay
// this screen can open is closed before anything is highlighted — including on
// a replay, which is reachable while a detail panel is up.
function closeOverlays() {
  modalOpen.value = false
  importOpen.value = false
  groupsOpen.value = false
  detailOpen.value = false
  deleteOpen.value = false
  bulkDeleteOpen.value = false
}

if (import.meta.client) {
  // Declared up front because the watcher is `immediate`: its first run is
  // synchronous, inside the `watch()` call itself, so a `const` assigned from
  // the return value would still be in its temporal dead zone. A returning user
  // with both the cached user and the contacts already resolved hits exactly
  // that path.
  let stopTourWatcher = () => {}
  stopTourWatcher = watch(
    [() => currentUser.value, () => isLoading.value, () => isError.value],
    () => {
      if (tourAttempted.value) return
      if (!currentUser.value || currentUser.value.contacts_tour_completed_at) return
      // Wait for the real list (or the empty card) so the tour never highlights
      // a skeleton that is about to be replaced — and so it can tell the two
      // apart, which decides which steps it has.
      if (isLoading.value || isError.value) return

      tourAttempted.value = true
      stopTourWatcher()
      offerTour()
    },
    { immediate: true }
  )

  // If the immediate run already made the offer it could only stop the no-op
  // placeholder, so the real handle is released here instead.
  if (tourAttempted.value) stopTourWatcher()
}

// Replays are always honoured: the viewport and cooldown guards exist to stop
// an *unrequested* tour from ambushing someone, and this one was asked for.
const replayTour = () => startContactsTour({ waitForAnchors: true, prepare: closeOverlays })
</script>
