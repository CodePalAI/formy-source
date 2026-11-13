<template>
  <section class="space-y-4">
    <div class="min-w-0">
      <h2 class="text-lg font-semibold text-ink-900">
        {{ $t('bulk_send.step_recipients.title') }}
      </h2>
      <p class="mt-1 text-sm text-ink-500">
        {{ $t('bulk_send.step_recipients.subtitle') }}
      </p>
    </div>

    <!--
      A segmented control rather than three stacked sections: the sources are
      alternatives to *look at*, but additive in effect, and stacking them
      makes a screen the user has to scroll past to find the one they want.
    -->
    <div
      class="flex gap-1 rounded-xl bg-ink-100 p-1"
      role="tablist"
      data-tour="bulk-sources"
      :aria-label="$t('bulk_send.step_recipients.sources')"
      @keydown="onTabKeydown"
    >
      <button
        v-for="tab in tabs"
        :key="tab.key"
        :id="`bulk-tab-${tab.key}`"
        :ref="(el) => setTabRef(el, tab.key)"
        type="button"
        role="tab"
        :aria-selected="activeTab === tab.key"
        :aria-controls="`bulk-panel-${tab.key}`"
        :tabindex="activeTab === tab.key ? 0 : -1"
        class="flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-sm font-medium t-fast focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        :class="activeTab === tab.key
          ? 'bg-white text-ink-900 shadow-xs'
          : 'text-ink-500 hover:text-ink-700'"
        :data-testid="`bulk-tab-${tab.key}`"
        @click="selectTab(tab.key)"
      >
        <UIcon
          :name="tab.icon"
          class="h-4 w-4 shrink-0"
          aria-hidden="true"
        />
        <span class="truncate">{{ tab.label }}</span>
        <UBadge
          v-if="tab.count"
          size="sm"
          :color="activeTab === tab.key ? 'primary' : 'neutral'"
          variant="subtle"
          :label="String(tab.count)"
        />
      </button>
    </div>

    <div
      v-show="activeTab === 'groups'"
      id="bulk-panel-groups"
      role="tabpanel"
      aria-labelledby="bulk-tab-groups"
    >
      <BulkSendGroupPicker
        :model-value="groupIds"
        :groups="groups"
        :loading="groupsLoading"
        @update:model-value="emit('update:groupIds', $event)"
        @switch-tab="selectTab($event)"
      />
    </div>

    <div
      v-show="activeTab === 'contacts'"
      id="bulk-panel-contacts"
      role="tabpanel"
      aria-labelledby="bulk-tab-contacts"
    >
      <BulkSendContactPicker
        :model-value="contacts"
        :contacts="bookContacts"
        :loading="contactsLoading"
        :total="contactsTotal"
        :page="contactsPage"
        :last-page="contactsLastPage"
        :per-page="contactsPerPage"
        :search="contactsSearch"
        @update:model-value="emit('update:contacts', $event)"
        @update:page="emit('update:contactsPage', $event)"
        @update:search="emit('update:contactsSearch', $event)"
        @switch-tab="selectTab($event)"
      />
    </div>

    <div
      v-show="activeTab === 'import'"
      id="bulk-panel-import"
      role="tabpanel"
      aria-labelledby="bulk-tab-import"
    >
      <BulkSendImportPanel
        :model-value="importText"
        :form-fields="formFields"
        :mapping="importMapping"
        :rows="importRows"
        :sheet="importSheet"
        :grouping="importGrouping"
        @update:model-value="emit('update:importText', $event)"
        @update:group-column="emit('update:groupColumn', $event)"
      />
    </div>

    <!--
      What has been picked so far, from every tab at once. Without it the
      selection lives inside whichever tab is not currently open, and the
      count on screen is the only evidence that the other two did anything.
    -->
    <div
      v-if="hasSelection"
      class="rounded-xl border border-ink-200 bg-white p-4"
      data-testid="bulk-selection-summary"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="text-sm font-medium text-ink-900">
          {{ $t('bulk_send.step_recipients.selected_title') }}
        </h3>

        <div class="flex items-center gap-1">
          <UButton
            v-if="contacts.length"
            color="neutral"
            variant="ghost"
            size="xs"
            icon="i-heroicons-bookmark"
            :label="$t('bulk_send.step_recipients.save_group')"
            @click="emit('save-group')"
          />
          <UButton
            color="neutral"
            variant="ghost"
            size="xs"
            :label="$t('bulk_send.step_recipients.clear_all')"
            @click="emit('clear')"
          />
        </div>
      </div>

      <ul class="mt-3 flex flex-wrap gap-1.5">
        <li
          v-for="group in selectedGroups"
          :key="`group-${group.id}`"
        >
          <span class="inline-flex items-center gap-1 rounded-full bg-brand-50 py-1 ps-2.5 pe-1 text-xs font-medium text-brand-700 ring-1 ring-brand-200">
            <UIcon
              name="i-heroicons-user-group"
              class="h-3.5 w-3.5"
              aria-hidden="true"
            />
            <span class="max-w-[12rem] truncate">{{ group.name }}</span>
            <span class="tabular-nums opacity-70">{{ group.contacts_count ?? 0 }}</span>
            <button
              type="button"
              class="flex h-5 w-5 items-center justify-center rounded-full t-fast hover:bg-brand-100"
              :aria-label="$t('bulk_send.step_recipients.remove_group', { name: group.name })"
              @click="removeGroup(group.id)"
            >
              <UIcon
                name="i-heroicons-x-mark"
                class="h-3.5 w-3.5"
              />
            </button>
          </span>
        </li>

        <li
          v-for="contact in contacts.slice(0, chipLimit)"
          :key="`contact-${contact.id}`"
        >
          <span class="inline-flex items-center gap-1 rounded-full bg-ink-50 py-1 ps-2.5 pe-1 text-xs font-medium text-ink-700 ring-1 ring-ink-200">
            <span
              class="max-w-[12rem] truncate"
              :dir="contact.name ? undefined : 'ltr'"
            >{{ contact.name || contact.email }}</span>
            <button
              type="button"
              class="flex h-5 w-5 items-center justify-center rounded-full t-fast hover:bg-ink-200"
              :aria-label="$t('bulk_send.step_recipients.remove_contact', { name: contact.name || contact.email })"
              @click="removeContact(contact.id)"
            >
              <UIcon
                name="i-heroicons-x-mark"
                class="h-3.5 w-3.5"
              />
            </button>
          </span>
        </li>

        <li v-if="contacts.length > chipLimit">
          <span class="inline-flex items-center rounded-full bg-ink-50 px-2.5 py-1 text-xs text-ink-500 ring-1 ring-ink-200">
            {{ $t('bulk_send.step_recipients.more_contacts', { count: contacts.length - chipLimit }, contacts.length - chipLimit) }}
          </span>
        </li>

        <li v-if="importCount">
          <span class="inline-flex items-center gap-1 rounded-full bg-ink-50 py-1 ps-2.5 pe-1 text-xs font-medium text-ink-700 ring-1 ring-ink-200">
            <UIcon
              name="i-heroicons-clipboard-document"
              class="h-3.5 w-3.5"
              aria-hidden="true"
            />
            <span>{{ $t('bulk_send.step_recipients.imported', { count: importCount }, importCount) }}</span>
            <button
              type="button"
              class="flex h-5 w-5 items-center justify-center rounded-full t-fast hover:bg-ink-200"
              :aria-label="$t('bulk_send.step_recipients.remove_imported')"
              @click="emit('update:importText', '')"
            >
              <UIcon
                name="i-heroicons-x-mark"
                class="h-3.5 w-3.5"
              />
            </button>
          </span>
        </li>
      </ul>
    </div>
  </section>
</template>

<script setup>
/**
 * Who the document goes to.
 *
 * Three sources — saved groups, the address book, and a pasted list — that
 * add together rather than replacing each other, because that is how the
 * lists are actually built: "everyone in HR, plus these two from finance,
 * plus the three the accountant just emailed over".
 *
 * Overlap between them is resolved on the server, which is the only place
 * that sees the whole union, so nobody receives the document twice.
 */
import { ref, computed, watch, nextTick } from 'vue'
import BulkSendGroupPicker from '~/components/bulk-send/BulkSendGroupPicker.vue'
import BulkSendContactPicker from '~/components/bulk-send/BulkSendContactPicker.vue'
import BulkSendImportPanel from '~/components/bulk-send/BulkSendImportPanel.vue'

const props = defineProps({
  groupIds: { type: Array, default: () => [] },
  contacts: { type: Array, default: () => [] },
  importText: { type: String, default: '' },
  importCount: { type: Number, default: 0 },
  // The chosen form's blocks, so an uploaded sheet can carry a column per
  // field and each recipient can open their own copy already filled in.
  formFields: { type: Array, default: () => [] },
  importMapping: { type: Object, default: null },
  // The page's reading of the pasted text, and whether its rows can be
  // grouped into documents with several signers. See BulkSendImportPanel.
  importRows: { type: Array, default: null },
  importSheet: { type: Object, default: null },
  importGrouping: { type: Object, default: null },

  groups: { type: Array, default: () => [] },
  groupsLoading: { type: Boolean, default: false },

  bookContacts: { type: Array, default: () => [] },
  contactsLoading: { type: Boolean, default: false },
  contactsTotal: { type: Number, default: 0 },
  contactsPerPage: { type: Number, default: 25 },
  contactsPage: { type: Number, default: 1 },
  contactsLastPage: { type: Number, default: 1 },
  contactsSearch: { type: String, default: '' },
})

const emit = defineEmits([
  'update:groupIds',
  'update:contacts',
  'update:importText',
  'update:groupColumn',
  'update:contactsPage',
  'update:contactsSearch',
  'save-group',
  'clear',
])

const { t } = useI18n()
const { isRtl } = useAppDirection()

const chipLimit = 12

// Opens on whichever source the workspace can actually use. Landing on an
// empty "groups" tab in a workspace that has never made one is the state this
// page is being rebuilt to stop showing.
const activeTab = ref(props.groups.length || props.groupsLoading ? 'groups' : 'contacts')

// Set the moment the user picks a tab themselves, so the correction below
// never yanks the panel out from under somebody who chose it deliberately.
const tabChosen = ref(false)

const selectTab = (key) => {
  tabChosen.value = true
  activeTab.value = key
}

// Groups arrive after the first render, so the opening guess above is made
// while the answer is still unknown and always lands on "groups". This is the
// correction once the truth is in: a workspace with no groups opens on the
// address book instead.
watch(
  () => [props.groupsLoading, props.groups.length],
  ([loading, count]) => {
    if (loading || tabChosen.value) return
    if (!count && activeTab.value === 'groups') activeTab.value = 'contacts'
  },
  { immediate: true },
)

const tabs = computed(() => [
  {
    key: 'groups',
    icon: 'i-heroicons-user-group',
    label: t('bulk_send.step_recipients.tab_groups'),
    count: props.groupIds.length,
  },
  {
    key: 'contacts',
    icon: 'i-heroicons-user-plus',
    label: t('bulk_send.step_recipients.tab_contacts'),
    count: props.contacts.length,
  },
  {
    key: 'import',
    icon: 'i-heroicons-clipboard-document',
    label: t('bulk_send.step_recipients.tab_import'),
    count: props.importCount,
  },
])

const tabButtons = ref({})

// Keyed by tab rather than collected into an array: Vue does not guarantee a
// `v-for` ref array arrives in source order, and the arrow-key handler below
// focuses by position — which would silently move focus to the wrong tab.
const setTabRef = (el, key) => {
  if (el) tabButtons.value[key] = el
  else delete tabButtons.value[key]
}

/**
 * Arrow keys move between tabs, as a tablist is expected to.
 *
 * Without this the roving tabindex below is a trap rather than a convenience:
 * only the selected tab is reachable by Tab, and with no arrow handling the
 * other two cannot be reached from the keyboard at all.
 */
const onTabKeydown = (event) => {
  const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End']

  if (!keys.includes(event.key)) return

  event.preventDefault()

  const order = tabs.value.map((tab) => tab.key)
  const index = order.indexOf(activeTab.value)

  // Mirrored under RTL, where "next" is the key pointing the other way.
  const forward = isRtl.value ? 'ArrowLeft' : 'ArrowRight'

  const next = event.key === 'Home'
    ? 0
    : event.key === 'End'
      ? order.length - 1
      : (index + (event.key === forward ? 1 : -1) + order.length) % order.length

  selectTab(order[next])
  nextTick(() => tabButtons.value[order[next]]?.focus())
}

const selectedGroups = computed(() =>
  props.groups.filter((group) => props.groupIds.includes(group.id)),
)

const hasSelection = computed(
  () => props.groupIds.length > 0 || props.contacts.length > 0 || props.importCount > 0,
)

const removeGroup = (id) =>
  emit('update:groupIds', props.groupIds.filter((value) => value !== id))

const removeContact = (id) =>
  emit('update:contacts', props.contacts.filter((contact) => contact.id !== id))
</script>
