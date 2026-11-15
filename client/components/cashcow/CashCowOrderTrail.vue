<template>
  <ol
    class="grid gap-1"
    :class="trail.length === 2 ? 'grid-cols-2 max-w-[24rem]' : 'grid-cols-4'"
    :aria-label="label"
  >
    <li
      v-for="(step, index) in trail"
      :key="step.key"
      class="flex min-w-0 flex-col items-start gap-1"
    >
      <span
        class="flex w-full items-center"
        aria-hidden="true"
      >
        <span
          class="grid size-6 shrink-0 place-items-center rounded-full"
          :class="DOT_CLASSES[step.state]"
        >
          <UIcon
            v-if="step.state === 'done'"
            name="i-heroicons-check-16-solid"
            class="size-3.5"
          />
          <UIcon
            v-else-if="step.state === 'stopped'"
            name="i-heroicons-exclamation-triangle-16-solid"
            class="size-3.5"
          />
          <UIcon
            v-else-if="step.state === 'waiting'"
            name="i-heroicons-clock-16-solid"
            class="size-3.5"
          />
          <UIcon
            v-else-if="step.state === 'skipped'"
            name="i-heroicons-minus-16-solid"
            class="size-3.5"
          />
        </span>
        <span
          v-if="index < trail.length - 1"
          class="mx-1.5 h-px flex-1"
          :class="trail[index + 1].state === 'done' ? 'bg-brand-300' : 'bg-ink-200'"
        />
      </span>
      <span
        class="text-[0.8125rem] font-medium leading-snug"
        :class="LABEL_CLASSES[step.state]"
      >
        {{ step.label }}<span class="sr-only">: {{ STATE_WORDS[step.state] }}</span>
      </span>
      <span
        v-if="step.when"
        class="text-[0.75rem] leading-snug text-ink-500"
      >{{ step.when }}</span>
    </li>
  </ol>
</template>

<script setup>
import { shortWhen } from '~/lib/cashcow/when'

const props = defineProps({
  steps: { type: Object, required: true },
  mode: { type: String, default: 'fill' },
  status: { type: String, default: 'sent' },
  scheduledFor: { type: String, default: null },
  label: { type: String, default: 'מה קרה עם ההזמנה' },
  now: { type: Date, default: null },
})

const DOT_CLASSES = {
  done: 'bg-brand-600 text-white',
  waiting: 'bg-white text-brand-700 ring-1 ring-inset ring-brand-300',
  stopped: 'bg-amber-100 text-amber-800 ring-1 ring-inset ring-amber-300',
  skipped: 'bg-ink-100 text-ink-600 ring-1 ring-inset ring-ink-200',
  todo: 'bg-white ring-1 ring-inset ring-ink-200',
}

const LABEL_CLASSES = {
  done: 'text-ink-900',
  waiting: 'text-ink-800',
  stopped: 'text-amber-900',
  skipped: 'text-ink-700',
  todo: 'text-ink-500',
}

const STATE_WORDS = {
  done: 'בוצע',
  waiting: 'ממתין',
  stopped: 'נעצר כאן',
  skipped: 'נעצר כאן',
  todo: 'עוד לא',
}

const trail = computed(() => {
  const steps = props.steps || {}
  const now = props.now || new Date()
  const when = (value) => shortWhen(value, now)
  const received = { key: 'received', label: 'הזמנה התקבלה', state: 'done', when: when(steps.received_at) }

  if (steps.completed_on_store) {
    return [received, { key: 'store', label: 'מולא בעמוד התודה', state: 'done', when: '' }]
  }

  const completed = Boolean(steps.completed_at)
  const opened = Boolean(steps.opened_at) || completed
  const sent = Boolean(steps.sent_at) || opened

  let sentState = 'todo'
  let sentWhen = when(steps.sent_at)
  if (sent) sentState = 'done'
  else if (props.status === 'failed') sentState = 'stopped'
  else if (props.status === 'skipped') sentState = 'skipped'
  else if (props.status === 'queued' || props.status === 'sending') {
    sentState = 'waiting'
    sentWhen = props.scheduledFor && new Date(props.scheduledFor) > now ? `יישלח ${when(props.scheduledFor)}` : 'בדרך'
  }

  return [
    received,
    { key: 'sent', label: sentState === 'stopped' || sentState === 'skipped' ? 'לא נשלח' : 'נשלח ללקוח', state: sentState, when: sentWhen },
    { key: 'opened', label: 'הלקוח פתח', state: opened ? 'done' : 'todo', when: when(steps.opened_at) },
    {
      key: 'completed',
      label: props.mode === 'sign' ? 'נחתם' : 'מולא',
      state: completed ? 'done' : 'todo',
      when: when(steps.completed_at),
    },
  ]
})
</script>
