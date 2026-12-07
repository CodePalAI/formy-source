<template>
  <div>
    <div
      v-if="state.loading.value"
      class="grid gap-3"
      aria-hidden="true"
    >
      <USkeleton class="h-20 w-full rounded-xl" />
      <USkeleton class="h-20 w-full rounded-xl" />
    </div>

    <p
      v-else-if="state.failed.value"
      class="flex items-start gap-2 text-[0.9375rem] text-ink-700"
      role="alert"
    >
      <UIcon
        name="i-heroicons-exclamation-triangle"
        class="mt-0.5 size-5 shrink-0 text-amber-700"
        aria-hidden="true"
      />
      <span>
        לא הצלחנו לטעון את הטפסים.
        <button
          type="button"
          class="font-medium text-brand-700 underline underline-offset-4"
          @click="state.load()"
        >לנסות שוב</button>
      </span>
    </p>

    <template v-else>
      <CashCowPlacementEditor
        v-if="editing"
        :key="editing.key"
        :placement="editing.placement"
        :forms="state.forms.value"
        :create-url="state.createUrl.value"
        :store-name="app.store.value?.name || ''"
        :store-url="app.store.value?.url || ''"
        :catalog="catalog"
        :load-fields="state.fields"
        :save="state.save"
        @close="closeEditor"
        @saved="onSaved"
      />

      <template v-else>
        <div
          v-if="!state.placements.value.length"
          class="grid items-center gap-8 rounded-2xl border border-dashed border-ink-200 bg-white px-6 py-8 sm:px-8 lg:grid-cols-[minmax(0,1fr)_18rem]"
        >
          <div>
            <h2 class="text-[1.25rem] font-semibold text-ink-950">
              עוד אין טפסים בחנות
            </h2>
            <p class="mt-2 max-w-[38rem] text-[0.9375rem] leading-relaxed text-ink-600">
              בחרו טופס מ-Formy והחליטו איפה הוא יופיע. הטופס מתעדכן בחנות לבד בכל פעם שתשנו אותו ב-Formy.
            </p>
            <ul class="mt-4 flex flex-wrap gap-2 text-[0.8125rem] text-ink-700">
              <li
                v-for="idea in ideas"
                :key="idea"
                class="rounded-full bg-ink-50 px-3 py-1.5"
              >
                {{ idea }}
              </li>
            </ul>
            <UButton
              size="lg"
              icon="i-heroicons-plus-20-solid"
              class="cc-press mt-6"
              @click="openEditor(null)"
            >
              הוספת טופס לחנות
            </UButton>
          </div>
          <CashCowStoreSketch
            class="hidden lg:block"
            mode="popup"
            open
            :store-name="app.store.value?.name || ''"
            :store-url="app.store.value?.url || ''"
            form-title="יצירת קשר"
          />
        </div>

        <div v-else>
          <div class="flex flex-wrap items-center justify-between gap-3">
            <p class="text-[0.9375rem] text-ink-700">
              {{ summary }}
            </p>
            <div class="flex flex-wrap gap-2">
              <UButton
                color="neutral"
                variant="outline"
                icon="i-heroicons-eye-20-solid"
                class="cc-press"
                :loading="previewing"
                @click="openPreview"
              >
                הצגה בחנות שלי
              </UButton>
              <UButton
                icon="i-heroicons-plus-20-solid"
                class="cc-press"
                @click="openEditor(null)"
              >
                הוספת טופס
              </UButton>
            </div>
          </div>
          <p
            v-if="previewError"
            class="mt-2 text-[0.8125rem] text-red-700"
            role="alert"
          >
            {{ previewError }}
          </p>

          <ul
            class="mt-4 grid gap-2"
            aria-label="הטפסים בחנות"
          >
            <li
              v-for="placement in state.placements.value"
              :key="placement.id"
              class="min-w-0 rounded-xl border border-ink-200 bg-white p-4"
            >
              <div class="flex flex-wrap items-center gap-x-4 gap-y-3">
                <span
                  class="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-100"
                  aria-hidden="true"
                >
                  <UIcon
                    :name="MODE_COPY[placement.mode]?.icon"
                    class="size-5"
                  />
                </span>
                <div class="min-w-0 flex-1 basis-56">
                  <p class="truncate text-[0.9375rem] font-semibold text-ink-900">
                    {{ placement.form?.title || 'טופס שנמחק' }}
                  </p>
                  <p class="mt-0.5 text-[0.8125rem] text-ink-600">
                    {{ MODE_COPY[placement.mode]?.title }} · {{ describePages(placement.pages) }}
                  </p>
                </div>
                <USwitch
                  :model-value="placement.status === 'active'"
                  :label="placement.status === 'active' ? 'מוצג בחנות' : 'מוסתר'"
                  :loading="busyId === placement.id"
                  :disabled="busyId === placement.id"
                  @update:model-value="toggle(placement, $event)"
                />
                <div class="flex items-center gap-1">
                  <UButton
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    class="cc-press"
                    @click="openEditor(placement)"
                  >
                    עריכה
                  </UButton>
                  <UButton
                    color="error"
                    variant="ghost"
                    size="sm"
                    class="cc-press text-red-700 hover:text-red-800"
                    @click="confirmingId = placement.id"
                  >
                    הסרה
                  </UButton>
                </div>
              </div>

              <p
                v-if="placement.status === 'active' && !placement.live"
                class="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-[0.8125rem] text-amber-900"
              >
                <UIcon
                  name="i-heroicons-exclamation-triangle-20-solid"
                  class="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  הטופס לא מוצג כרגע, כי הוא {{ placement.form?.is_closed ? 'סגור למילוי' : 'לא מפורסם' }} ב-Formy.
                  <a
                    v-if="placement.form?.slug"
                    :href="editUrl(placement.form.slug)"
                    target="_blank"
                    rel="noopener"
                    class="font-medium underline underline-offset-4"
                  >פתיחה ב-Formy<span class="sr-only"> (בלשונית חדשה)</span></a>
                </span>
              </p>

              <div
                v-if="confirmingId === placement.id"
                class="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50/50 px-3.5 py-3"
              >
                <p class="text-[0.9375rem] text-ink-900">
                  להסיר את הטופס מהחנות? הטופס עצמו והתשובות נשארים ב-Formy.
                </p>
                <div class="flex gap-2">
                  <UButton
                    color="error"
                    size="sm"
                    class="cc-press bg-red-700 hover:bg-red-800"
                    :loading="busyId === placement.id"
                    @click="remove(placement)"
                  >
                    הסרה
                  </UButton>
                  <UButton
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    class="cc-press"
                    @click="confirmingId = null"
                  >
                    ביטול
                  </UButton>
                </div>
              </div>
            </li>
          </ul>
        </div>
      </template>
    </template>

    <p
      class="sr-only"
      role="status"
      aria-live="polite"
    >
      {{ announcement }}
    </p>
  </div>
</template>

<script setup>
import CashCowPlacementEditor from './CashCowPlacementEditor.vue'
import CashCowStoreSketch from './CashCowStoreSketch.vue'
import { MODE_COPY, describePages, useCashCowPlacements } from '~/composables/cashcow/useCashCowPlacements'

const props = defineProps({
  app: { type: Object, required: true },
})

const state = useCashCowPlacements(props.app)
const config = useRuntimeConfig()
const editing = ref(null)
const busyId = ref(null)
const confirmingId = ref(null)
const announcement = ref('')
const previewing = ref(false)
const previewError = ref(null)
const catalog = reactive({ products: [], available: false, loading: false, loaded: false })

const ideas = ['יצירת קשר', 'בקשה להצעת מחיר', 'הזמנה בהתאמה אישית', 'הצהרת בריאות לסדנה', 'הסכם בעמוד התודה']

const summary = computed(() => {
  const active = state.placements.value.filter((placement) => placement.status === 'active' && placement.live).length
  if (!active) return 'אף טופס לא מוצג כרגע בחנות.'
  return active === 1 ? 'טופס אחד מוצג בחנות.' : `${active} טפסים מוצגים בחנות.`
})

function editUrl(slug) {
  return `${(config.public.appUrl || '').replace(/\/$/, '')}/forms/${encodeURIComponent(slug)}/edit`
}

function loadCatalog() {
  if (catalog.loaded || catalog.loading) return
  catalog.loading = true
  state.products()
    .then((payload) => {
      catalog.products = payload?.products || []
      catalog.available = Boolean(payload?.available)
      catalog.loaded = true
    })
    .finally(() => {
      catalog.loading = false
    })
}

function openEditor(placement) {
  confirmingId.value = null
  editing.value = { key: `${placement?.id || 'new'}-${Date.now()}`, placement }
  loadCatalog()
}

function closeEditor() {
  editing.value = null
}

function onSaved(saved) {
  editing.value = null
  announcement.value = saved.status === 'active' ? 'הטופס נשמר ויופיע בחנות תוך דקה.' : 'הטופס נשמר ולא יוצג בחנות עד שתפעילו אותו.'
}

function toggle(placement, on) {
  busyId.value = placement.id
  state.setStatus(placement, on ? 'active' : 'paused')
    .then((saved) => {
      announcement.value = saved.status === 'active' ? 'הטופס יופיע בחנות תוך דקה.' : 'הטופס הוסתר מהחנות.'
    })
    .catch(() => {
      announcement.value = 'השינוי לא נשמר. נסו שוב.'
    })
    .finally(() => {
      busyId.value = null
    })
}

function remove(placement) {
  busyId.value = placement.id
  state.remove(placement)
    .then(() => {
      confirmingId.value = null
      announcement.value = 'הטופס הוסר מהחנות.'
    })
    .catch(() => {
      announcement.value = 'ההסרה לא הצליחה. נסו שוב.'
    })
    .finally(() => {
      busyId.value = null
    })
}

function openPreview() {
  // Opened inside the click, before the request, so no blocker treats it as unsolicited.
  const tab = window.open('about:blank', '_blank')
  previewing.value = true
  previewError.value = null
  state.previewUrl()
    .then((url) => {
      if (!tab) {
        window.open(url, '_blank', 'noopener')
        return
      }
      // The store is another site: it must not get a handle back to this frame.
      tab.opener = null
      tab.location.replace(url)
    })
    .catch(() => {
      if (tab) tab.close()
      previewError.value = 'לא הצלחנו לפתוח את התצוגה המקדימה. נסו שוב.'
    })
    .finally(() => {
      previewing.value = false
    })
}

function onFocus() {
  if (editing.value) state.refreshForms()
}

onMounted(() => {
  state.load()
  window.addEventListener('focus', onFocus)
})

onBeforeUnmount(() => window.removeEventListener('focus', onFocus))
</script>
