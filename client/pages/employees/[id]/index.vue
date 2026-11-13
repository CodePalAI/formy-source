<template>
  <div class="space-y-6" data-testid="employees-file">
    <!-- Loading: the shape of the file, not a spinner. -->
    <div v-if="query.isPending.value" class="space-y-6" aria-busy="true">
      <span class="sr-only" role="status">{{ t('common.loading') }}</span>
      <div class="space-y-2" aria-hidden="true">
        <span class="block h-8 w-56 animate-pulse rounded-lg bg-ink-100" />
        <span class="block h-4 w-80 max-w-full animate-pulse rounded bg-ink-100" />
      </div>
      <div class="grid gap-6 lg:grid-cols-[17rem_minmax(0,1fr)]" aria-hidden="true">
        <div class="space-y-4">
          <div v-for="n in 6" :key="n" class="flex items-center gap-3">
            <span class="h-7 w-7 animate-pulse rounded-full bg-ink-100" />
            <span class="h-3.5 flex-1 animate-pulse rounded bg-ink-100" />
          </div>
        </div>
        <div class="h-80 animate-pulse rounded-2xl bg-ink-50" />
      </div>
    </div>

    <div v-else-if="notFound" class="mx-auto max-w-md py-16 text-center">
      <h1 class="text-xl font-semibold text-ink-900">{{ t('employees.file.not_found_title') }}</h1>
      <p class="mt-2 text-sm text-ink-600">{{ t('employees.file.not_found_body') }}</p>
      <UButton class="mt-5" color="neutral" variant="outline" :label="t('employees.console.back_overview')" :to="{ name: 'employees' }" />
    </div>

    <DashboardErrorState
      v-else-if="query.isError.value"
      :title="t('employees.file.load_error')"
      :loading="query.isFetching.value"
      @retry="query.refetch()"
    />

    <template v-else-if="detail">
      <EmployeesFileHeader :case-row="detail.case" :messaging="settings?.messaging" @edit="editing = true" />

      <div class="grid gap-6 lg:grid-cols-[17rem_minmax(0,1fr)] xl:grid-cols-[19rem_minmax(0,1fr)]">
        <aside class="emp-file-spine lg:sticky lg:top-20 lg:self-start">
          <EmployeesFileSpine
            ref="spine"
            :items="items"
            :selected-id="selected?.id ?? null"
            :proposals="proposals"
            @select="selectItem"
          />
          <NuxtLink
            v-if="!can('files')"
            :to="{ name: 'employees-id-summary', params: { id: caseId } }"
            class="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
          >
            <UIcon name="i-heroicons-document-text" class="h-4 w-4" aria-hidden="true" />
            {{ t('employees.file.viewer_summary_link') }}
          </NuxtLink>
        </aside>

        <div class="min-w-0 space-y-6">
          <EmployeesUnfiledTray
            v-if="can('files') && trayHasContent"
            :case-id="caseId"
            :items="items"
            :unfiled-pages="detail.unfiled_pages ?? []"
            :bundles="detail.bundles ?? []"
            :target-for="markFor"
          />

          <section
            v-if="selected"
            class="emp-file-panel relative rounded-2xl border border-ink-200 bg-white p-4 shadow-xs sm:p-6"
            :style="{ '--emp-swap': `${swapDirection * 6}px` }"
          >
            <Transition :name="motionName">
              <EmployeesStationDetail
                :key="selected.id"
                :ref="keepDetail"
                :item="selected"
                :case-row="detail.case"
                :fields="fieldsFor(selected)"
                :messaging="settings?.messaging"
              />
            </Transition>
          </section>
          <div v-else class="rounded-2xl border border-dashed border-ink-300 px-6 py-10 text-center text-sm text-ink-600">
            {{ t('employees.console.no_stations') }}
          </div>

          <EmployeesUnfiledTray
            v-if="can('files') && !trayHasContent"
            :case-id="caseId"
            :items="items"
            :unfiled-pages="[]"
            :bundles="detail.bundles ?? []"
            :target-for="markFor"
          />

          <EmployeesActivity :case-id="caseId" :items="items" class="pt-2" />
        </div>
      </div>

      <EmployeesCaseEditor v-if="can('create')" v-model:open="editing" :case-row="detail.case" />
    </template>
  </div>
</template>

<script setup>
/**
 * The employee file: the hire's route as a spine of stations on the start
 * side, the chosen station's document beside it, smart filing's tray above
 * when something waits to be filed, and the quiet activity below. The chosen
 * station is in the address (`?doc=`), so a link from the overview or the
 * review queue opens the file on that document.
 */
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { prefersReducedMotion } from '~/lib/motion/spring'
import DashboardErrorState from '~/components/dashboard/states/DashboardErrorState.vue'
import EmployeesFileHeader from '~/components/employees/console/file/EmployeesFileHeader.vue'
import EmployeesFileSpine from '~/components/employees/console/file/EmployeesFileSpine.vue'
import EmployeesStationDetail from '~/components/employees/console/file/EmployeesStationDetail.vue'
import EmployeesUnfiledTray from '~/components/employees/console/file/EmployeesUnfiledTray.vue'
import EmployeesActivity from '~/components/employees/console/file/EmployeesActivity.vue'
import EmployeesCaseEditor from '~/components/employees/console/file/EmployeesCaseEditor.vue'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'
import { useDocumentTypes, useEmployeeCase, useEmployeesSettings } from '~/composables/employees/useEmployeesQueries'
import { useEmployeesShortcuts } from '~/composables/employees/useEmployeesShortcuts'

definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const { can } = useEmployeesGate()

const caseId = computed(() => route.params.id)
const query = useEmployeeCase(caseId)
const { data: settings } = useEmployeesSettings()
const { data: documentTypes } = useDocumentTypes({ enabled: computed(() => can('files')) })

const spine = ref(null)
const detailRef = ref(null)
const editing = ref(false)
const swapDirection = ref(1)

const detail = computed(() => query.data.value ?? null)
const items = computed(() => detail.value?.items ?? [])
const notFound = computed(() => query.isError.value && Number(query.error.value?.status ?? query.error.value?.statusCode) === 404)
const motionName = computed(() => (prefersReducedMotion() ? '' : 'emp-swap'))

useChildBreadcrumbs(() => [{ label: detail.value?.case?.full_name || t('employees.file.crumb') }])
useOpnSeoMeta({ title: () => `${t('employees.file.crumb')} · ${t('employees.product_name')}` })

/** The first station that needs someone: review, then a fix, then missing. */
function defaultItem(list) {
  return list.find((item) => item.state === 'review')
    ?? list.find((item) => item.state === 'submitted')
    ?? list.find((item) => item.state === 'rejected')
    ?? list.find((item) => item.state === 'missing' && item.required !== false)
    ?? list[0]
    ?? null
}

const selected = computed(() => {
  const wanted = route.query.doc
  const match = wanted ? items.value.find((item) => String(item.id) === String(wanted)) : null
  return match ?? defaultItem(items.value)
})

const proposals = computed(() => Object.fromEntries(items.value
  .map((item) => [item.id, (item.pages ?? []).filter((page) => page.confirmed === false).length])
  .filter(([, count]) => count > 0)))

const trayHasContent = computed(() => {
  const value = detail.value
  if (!value) return false
  return (value.unfiled_pages ?? []).length > 0
    || (value.bundles ?? []).some((bundle) => bundle.status === 'processing' || bundle.status === 'failed')
    || Object.keys(proposals.value).length > 0
})

watch(selected, (next, previous) => {
  if (!next || !previous || next.id === previous.id) return
  const order = items.value.map((item) => item.id)
  swapDirection.value = order.indexOf(next.id) >= order.indexOf(previous.id) ? 1 : -1
})

function selectItem(id) {
  if (String(route.query.doc) === String(id)) return
  router.replace({ query: { ...route.query, doc: String(id) } })
}

function step(delta) {
  const list = items.value
  const index = list.findIndex((item) => item.id === selected.value?.id)
  const next = list[index + delta]
  if (next) selectItem(next.id)
}

function fieldsFor(item) {
  const typeId = item.document_type?.id ?? item.station?.document_type_id
  return (documentTypes.value ?? []).find((type) => String(type.id) === String(typeId))?.fields ?? []
}

// A function ref: the station leaving through the transition must not
// clear the one that just arrived.
function keepDetail(instance) {
  if (instance) detailRef.value = instance
}

function markFor(itemId) {
  return spine.value?.markFor(itemId) ?? null
}

useEmployeesShortcuts({
  a: () => detailRef.value?.approve(),
  r: () => detailRef.value?.startReject(),
  j: () => step(1),
  k: () => step(-1),
}, { enabled: computed(() => !!detail.value && !editing.value) })
</script>

<style scoped>
.emp-swap-enter-active {
  transition: opacity var(--dur) var(--ease-out), transform var(--dur) var(--ease-out);
}

.emp-swap-leave-active {
  position: absolute;
  inset-inline: 1rem;
  top: 1rem;
  transition: opacity var(--dur-fast) var(--ease-out);
}

@media (min-width: 640px) {
  .emp-swap-leave-active {
    inset-inline: 1.5rem;
    top: 1.5rem;
  }
}

.emp-swap-enter-from {
  opacity: 0;
  transform: translateY(var(--emp-swap, 6px));
}

.emp-swap-leave-to {
  opacity: 0;
}
</style>
