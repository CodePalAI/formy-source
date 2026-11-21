<template>
  <div class="mt-10 rounded-xl border border-neutral-200 bg-white p-8 text-center shadow-sm dark:border-neutral-700 dark:bg-neutral-900">
    <UIcon
      :name="notice.icon"
      class="mx-auto h-10 w-10"
      :class="notice.tone"
    />
    <h1 class="mt-4 text-xl font-semibold text-neutral-900 dark:text-white">
      {{ notice.title }}
    </h1>
    <p class="mt-2 text-sm leading-6 text-neutral-600 dark:text-neutral-300">
      {{ notice.body }}
    </p>
  </div>
</template>

<script setup>
/**
 * Every state a participant can land in that is not "sign this now".
 *
 * None of these are errors from the participant's point of view. Someone who
 * clicks their link a second time, or clicks before their turn, has done
 * nothing wrong — and telling them "invalid link" when the honest answer is
 * "you already signed this" is how a working feature generates support
 * tickets and erodes trust in a legal document.
 */
const props = defineProps({
  state: { type: String, required: true },
  participant: { type: Object, default: null },
})

const { t } = useI18n()

const NOTICES = {
  already_completed: { icon: 'i-heroicons-check-circle', tone: 'text-green-500' },
  flow_completed: { icon: 'i-heroicons-check-badge', tone: 'text-green-500' },
  not_yet_their_turn: { icon: 'i-heroicons-clock', tone: 'text-blue-500' },
  declined: { icon: 'i-heroicons-x-circle', tone: 'text-red-500' },
  cancelled: { icon: 'i-heroicons-no-symbol', tone: 'text-neutral-400' },
  // Deliberately not the waiting clock. "We will email you when it is your
  // turn" and "this link is dead, ask for a new one" demand opposite
  // responses, and a signer who tells them apart only by shade of colour is
  // a signer we have failed.
  expired: { icon: 'i-heroicons-exclamation-circle', tone: 'text-amber-500' },
  superseded: { icon: 'i-heroicons-arrow-path', tone: 'text-amber-500' },
  changes_requested: { icon: 'i-heroicons-arrow-uturn-left', tone: 'text-blue-500' },
  copy_only: { icon: 'i-heroicons-envelope-open', tone: 'text-neutral-500' },
  invalid: { icon: 'i-heroicons-exclamation-triangle', tone: 'text-neutral-400' },
}

const notice = computed(() => {
  const key = NOTICES[props.state] ? props.state : 'invalid'

  return {
    ...NOTICES[key],
    title: t(`signing.states.${key}.title`),
    body: t(`signing.states.${key}.body`),
  }
})
</script>
