<template>
  <UModal
    v-model:open="isOpen"
    :dismissible="false"
    :ui="{ content: 'sm:max-w-md' }"
  >
    <template #header>
      <h2 class="text-lg font-semibold text-ink-900">
        שמרו את קודי השחזור
      </h2>
    </template>

    <template #body>
      <div v-if="codes.length > 0">
        <p class="text-sm leading-6 text-ink-600">
          אם הטלפון לא יהיה זמין, תוכלו להיכנס עם אחד הקודים האלה. כל קוד עובד פעם אחת. הם מוצגים עכשיו בלבד, אז שמרו אותם במנהל הסיסמאות או בקובץ.
        </p>

        <ol
          dir="ltr"
          class="mt-4 grid grid-cols-2 gap-x-6 gap-y-2.5 rounded-xl border border-ink-100 bg-surface-sunken px-5 py-4 font-mono text-[0.9375rem] tabular-nums tracking-wider text-ink-900"
          aria-label="קודי שחזור"
          data-testid="recovery-codes"
        >
          <li
            v-for="(codeItem, index) in codes"
            :key="index"
            :class="isUsed(codeItem) ? 'text-ink-500 line-through' : ''"
          >
            {{ codeOf(codeItem) }}
            <span
              v-if="isUsed(codeItem)"
              class="sr-only"
            >(נוצל {{ formatDate(codeItem.used_at) }})</span>
          </li>
        </ol>

        <div class="mt-4 grid grid-cols-2 gap-2">
          <UButton
            color="neutral"
            variant="outline"
            :icon="copied ? 'i-heroicons-check' : 'i-heroicons-document-duplicate'"
            class="min-h-11 justify-center"
            @click="handleCopy"
          >
            {{ copied ? 'הועתק' : 'העתקה' }}
          </UButton>
          <UButton
            color="neutral"
            variant="outline"
            icon="i-heroicons-arrow-down-tray"
            class="min-h-11 justify-center"
            @click="handleDownload"
          >
            הורדה כקובץ
          </UButton>
        </div>
      </div>

      <p
        v-else
        class="text-sm text-ink-600"
      >
        אין כרגע קודי שחזור להצגה.
      </p>
    </template>

    <template #footer>
      <UButton
        block
        color="primary"
        class="min-h-11"
        data-testid="recovery-codes-saved"
        @click="handleClose"
      >
        {{ codes.length > 0 ? 'שמרתי את הקודים' : 'סגירה' }}
      </UButton>
    </template>
  </UModal>
</template>

<script setup>
import { formatDateTime } from '~/lib/utils.js'

const props = defineProps({
  show: { type: Boolean, required: true },
  codes: { type: Array, default: () => [] },
  justRegenerated: { type: Boolean, default: false },
})

const emit = defineEmits(['close', 'copy'])

const isOpen = computed({
  get: () => props.show,
  set: (value) => {
    if (!value) emit('close')
  }
})

const copied = ref(false)
let copiedTimer = null

const codeOf = codeItem => (typeof codeItem === 'string' ? codeItem : codeItem.code)
const isUsed = codeItem => typeof codeItem === 'object' && !!codeItem?.used_at

const handleCopy = () => {
  emit('copy')
  copied.value = true
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => { copied.value = false }, 2000)
}

const handleDownload = () => {
  const lines = [
    'Formy recovery codes',
    'Each code works once.',
    '',
    ...props.codes.filter(item => !isUsed(item)).map(codeOf),
    '',
  ]
  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'formy-recovery-codes.txt'
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

const handleClose = () => {
  emit('close')
}

const formatDate = (dateString) => {
  if (!dateString) return ''
  return formatDateTime(dateString, 'he-IL', {
    year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

onBeforeUnmount(() => clearTimeout(copiedTimer))
</script>
