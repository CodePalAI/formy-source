<template>
  <UModal
    v-model:open="open"
    :title="connection ? `לנתק את ״\u2068${connection.name}\u2069״?` : 'ניתוק החיבור'"
    :close="{ 'aria-label': 'סגירה', class: 'max-sm:size-11 max-sm:justify-center' }"
  >
    <template #body>
      <div class="grid gap-3 text-[0.9375rem] leading-relaxed text-ink-700">
        <div
          v-if="loading"
          class="grid gap-2"
          aria-hidden="true"
        >
          <USkeleton class="h-4 w-3/4" />
          <USkeleton class="h-4 w-2/3" />
        </div>

        <template v-else>
          <p v-if="!impact || impact.forms_count === 0">
            אף טופס לא מפיק מסמכים דרך החיבור הזה.
          </p>
          <div
            v-else
            class="grid gap-1"
          >
            <p class="font-medium text-ink-800">
              {{ impact.forms_count === 1 ? 'טופס אחד יפסיק להפיק מסמכים במורנינג:' : `${impact.forms_count} טפסים יפסיקו להפיק מסמכים במורנינג:` }}
            </p>
            <ul class="list-disc ps-5 text-[0.8125rem] text-ink-700">
              <li
                v-for="form in visibleForms"
                :key="form.id"
              >
                <bdi>{{ form.title }}</bdi>
              </li>
              <li v-if="hiddenFormsCount > 0">
                ועוד {{ hiddenFormsCount }}
              </li>
            </ul>
          </div>

          <p
            v-if="impact?.uncertain_count"
            class="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[0.8125rem] text-amber-900"
          >
            {{ impact.uncertain_count === 1 ? 'יש רשומה אחת' : `יש ${impact.uncertain_count} רשומות` }} שעדיין לא ידוע אם הופק עבורן מסמך. אחרי הניתוק ייתכן שלא נוכל לבדוק אותן מול מורנינג, ולכן כדאי לבדוק אותן קודם בהיסטוריית ההפקות של הטופס.
          </p>

          <p>המסמכים שכבר הופקו והיסטוריית ההפקות נשמרים.</p>
          <p
            v-if="removesAtMorning"
            class="text-[0.8125rem] text-ink-600"
          >
            מורנינג תשלח לכם מייל שהחיבור נותק. זה צפוי — כל המסמכים שכבר הופקו נשארים אצלם.
          </p>
          <p class="text-[0.8125rem] text-ink-600">
            החיבור יוסר מסביבת העבודה הזו. כדי לנתק את Formy לגמרי מחשבון המורנינג, אפשר לעשות זאת גם מתוך מורנינג. הסרה מתוך מורנינג עשויה לנתק את כל החיבורים של Formy לחשבון המורנינג הזה.
          </p>
        </template>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full flex-wrap justify-end gap-2">
        <UButton
          color="neutral"
          variant="ghost"
          class="max-sm:min-h-11"
          @click="open = false"
        >
          ביטול
        </UButton>
        <UButton
          color="error"
          class="max-sm:min-h-11"
          :loading="disconnecting"
          :disabled="loading"
          @click="confirm"
        >
          ניתוק
        </UButton>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { morningApi } from '~/api/morning'
import { readableMessage, readableServerMessage } from '~/lib/server-message.js'

/**
 * Confirms a disconnect after saying exactly what it stops.
 *
 * Its wording never depends on whether Formy will also ask Morning to remove
 * the connection: that depends on whether the same Morning account is
 * connected elsewhere in Formy, which this workspace must not learn.
 */
const props = defineProps({
  workspaceId: { type: Number, required: true },
  connection: { type: Object, default: null },
})

const emit = defineEmits(['disconnected'])
const open = defineModel('open', { type: Boolean, default: false })

const alert = useAlert()
const loading = ref(false)
const disconnecting = ref(false)
const impact = ref(null)

const VISIBLE_FORMS = 5
const visibleForms = computed(() => (impact.value?.forms ?? []).slice(0, VISIBLE_FORMS))
const hiddenFormsCount = computed(() => Math.max(0, (impact.value?.forms?.length ?? 0) - VISIBLE_FORMS))
const removesAtMorning = computed(() => {
  const value = impact.value?.provider_disconnect_scope ?? impact.value?.disconnect_scope ?? impact.value?.scope
  if (['morning', 'provider', 'provider_disconnect'].includes(value)) return true
  if (['workspace', 'formy', 'kept_shared', 'neutral'].includes(value)) return false

  return impact.value?.removes_at_morning === true || impact.value?.will_disconnect_provider === true
})

watch([open, () => props.connection?.id], ([isOpen]) => {
  if (!isOpen || !props.connection) return
  impact.value = null
  loading.value = true

  morningApi.connections.disconnectImpact(props.workspaceId, props.connection.id)
    .then((response) => {
      impact.value = response?.data ?? null
    })
    .catch(() => {
      // The confirmation still works without the details.
      impact.value = null
    })
    .finally(() => {
      loading.value = false
    })
}, { immediate: true })

function confirm () {
  if (!props.connection || disconnecting.value) return
  disconnecting.value = true

  return morningApi.connections.delete(props.workspaceId, props.connection.id)
    .then((response) => {
      alert.success(readableMessage(response?.message) || 'החיבור הוסר מסביבת העבודה.')
      open.value = false
      emit('disconnected', props.connection)
    })
    .catch((error) => {
      alert.error(readableServerMessage(error) || 'הניתוק לא הצליח. נסו שוב.')
    })
    .finally(() => {
      disconnecting.value = false
    })
}
</script>
