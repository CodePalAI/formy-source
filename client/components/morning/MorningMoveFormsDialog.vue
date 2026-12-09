<template>
  <UModal
    v-model:open="open"
    title="להעביר את הטפסים לחיבור החדש?"
    :close="{ 'aria-label': 'סגירה', class: 'max-sm:size-11 max-sm:justify-center' }"
  >
    <template #body>
      <div class="grid gap-4 text-[0.9375rem] leading-relaxed text-ink-700">
        <p>
          {{ formsCount === 1 ? 'טופס אחד משתמש' : `${formsCount} טפסים משתמשים` }} בחיבור ״<bdi>{{ from?.name }}</bdi>״, שכבר לא מפיק מסמכים. אחרי ההעברה {{ formsCount === 1 ? 'הוא ימשיך' : 'הם ימשיכו' }} להפיק מסמכים דרך החיבור החדש.
        </p>

        <div class="grid gap-3 sm:grid-cols-2">
          <section
            v-for="side in sides"
            :key="side.key"
            class="grid content-start gap-1 rounded-xl border border-ink-200 p-3"
            :aria-label="side.heading"
          >
            <h5 class="text-xs font-medium text-ink-500">
              {{ side.heading }}
            </h5>
            <p class="truncate text-[0.9375rem] font-semibold text-ink-800">
              <bdi>{{ side.connection?.name }}</bdi>
            </p>
            <p
              v-if="side.connection?.morning_email"
              class="truncate text-[0.8125rem] text-ink-600"
            >
              <bdi dir="ltr">{{ side.connection.morning_email }}</bdi>
            </p>
            <dl
              v-if="side.facts.length"
              class="mt-1 grid gap-0.5 text-[0.8125rem]"
            >
              <div
                v-for="fact in side.facts"
                :key="fact.key"
                class="flex gap-1"
              >
                <dt class="text-ink-500">
                  {{ fact.label }}
                </dt>
                <dd class="font-medium text-ink-700">
                  <bdi :dir="fact.ltr ? 'ltr' : undefined">{{ fact.value }}</bdi>
                </dd>
              </div>
            </dl>
            <p
              v-else
              class="mt-1 text-[0.8125rem] text-ink-500"
            >
              אין עדיין פרטים מהעסק.
            </p>
          </section>
        </div>

        <div class="grid gap-1">
          <p class="text-[0.8125rem] text-ink-600">
            ודאו שזה אותו עסק במורנינג: פתחו מסמך לדוגמה מהחיבור החדש והשוו את פרטי העסק שמופיעים בו. אם הפרטים לא מאפשרים לזהות את העסק בוודאות, אל תעבירו את הטפסים.
          </p>
          <div class="flex flex-wrap items-center gap-2">
            <MorningSampleLink
              v-if="to"
              :workspace-id="workspaceId"
              :connection-id="to.id"
              label="הצגת מסמך לדוגמה מהחיבור החדש"
            />
          </div>
        </div>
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
          לא עכשיו
        </UButton>
        <UButton
          class="max-sm:min-h-11"
          :loading="moving"
          @click="confirm"
        >
          {{ formsCount === 1 ? 'העברת הטופס' : `העברת ${formsCount} הטפסים` }}
        </UButton>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { computed, ref } from 'vue'
import { morningApi } from '~/api/morning'
import MorningSampleLink from './MorningSampleLink.vue'
import { businessFacts } from '~/lib/morning/connect-copy.js'
import { readableMessage, readableServerMessage } from '~/lib/server-message.js'

/**
 * Finishes a reconnect. Morning sends no business id, so Formy cannot prove
 * the new connection is the same business as the old one; the owner is shown
 * both side by side, plus a sample document Morning renders with the
 * business's own header, and confirms once. The moved forms keep issuing.
 */
const props = defineProps({
  workspaceId: { type: Number, required: true },
  from: { type: Object, default: null },
  to: { type: Object, default: null },
})

const emit = defineEmits(['moved'])
const open = defineModel('open', { type: Boolean, default: false })

const alert = useAlert()
const moving = ref(false)

// Forms in the trash move too, so a restored form does not come back on the
// old connection.
const formsCount = computed(() => (props.from?.forms_count ?? 0) + (props.from?.trashed_forms_count ?? 0))

const dateFormat = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'numeric', year: 'numeric' })
function formatDate (value) {
  const date = new Date(value)

  return Number.isNaN(date.getTime()) ? value : dateFormat.format(date)
}

const sides = computed(() => [
  { key: 'from', heading: 'החיבור הקודם', connection: props.from, facts: businessFacts(props.from?.business, { formatDate }) },
  { key: 'to', heading: 'החיבור החדש', connection: props.to, facts: businessFacts(props.to?.business, { formatDate }) },
])

function confirm () {
  if (!props.from || !props.to || moving.value) return
  moving.value = true

  return morningApi.connections.moveForms(props.workspaceId, props.from.id, props.to.id)
    .then((response) => {
      alert.success(readableMessage(response?.message) || 'הטפסים עברו לחיבור החדש.')
      open.value = false
      emit('moved', { from: props.from, to: props.to, moved: response?.moved ?? 0 })
    })
    .catch((error) => {
      alert.error(readableServerMessage(error) || 'ההעברה לא הצליחה. נסו שוב.')
    })
    .finally(() => {
      moving.value = false
    })
}
</script>
