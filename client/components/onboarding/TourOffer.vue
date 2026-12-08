<template>
  <Transition
    enter-active-class="transition duration-200 ease-out motion-reduce:transition-none"
    enter-from-class="translate-y-2 opacity-0"
    leave-active-class="transition duration-150 ease-in motion-reduce:transition-none"
    leave-to-class="translate-y-2 opacity-0"
  >
    <div
      v-if="show"
      class="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-20 sm:justify-start sm:px-6"
      :class="besideSidebar ? 'sm:ps-[17.5rem] lg:pb-6' : 'sm:pb-6'"
      :style="consentHeight ? { bottom: `${consentHeight}px` } : undefined"
    >
      <section
        class="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border border-ink-200/80 bg-white p-4 shadow-lg shadow-ink-900/10"
        role="region"
        :aria-labelledby="`${testId}-title`"
        :data-testid="testId"
      >
        <span class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700" aria-hidden="true">
          <UIcon name="i-heroicons-map" class="size-5" />
        </span>
        <div class="min-w-0 flex-1">
          <h2 :id="`${testId}-title`" class="text-sm font-semibold text-ink-900">
            {{ t(`${i18nPrefix}.title`) }}
          </h2>
          <p class="mt-0.5 text-sm leading-6 text-ink-600">
            {{ t(`${i18nPrefix}.body`) }}
          </p>
          <div class="mt-3 flex flex-wrap gap-2">
            <UButton
              color="primary"
              size="sm"
              class="min-h-11 sm:min-h-9"
              :label="t(`${i18nPrefix}.start`)"
              :data-testid="`${testId}-start`"
              @click="emit('start')"
            />
            <UButton
              color="neutral"
              variant="ghost"
              size="sm"
              class="min-h-11 sm:min-h-9"
              :label="t(`${i18nPrefix}.later`)"
              :data-testid="`${testId}-dismiss`"
              @click="emit('dismiss')"
            />
          </div>
        </div>
      </section>
    </div>
  </Transition>
</template>

<script setup>
/**
 * A first-visit tour, offered rather than started.
 *
 * The card waits in a corner instead of dimming the screen: what someone came
 * to the screen for is what they should see first, and a tour that takes it
 * over before they have looked is in the way. Either answer is final; the
 * screen's help entry replays the tour later.
 *
 * `i18nPrefix` names a group with `title`, `body`, `start` and `later`.
 *
 * `besideSidebar` is for screens in the dashboard layout. From `sm` up its
 * fixed 16rem sidebar sits on the inline-start edge, above this card (z-60),
 * so a card aligned to that edge was half hidden behind it; the card moves
 * past the sidebar instead. Below `lg` the content column is too narrow to
 * clear the support launcher on the other edge, so the card keeps the phone's
 * bottom gap and sits above it.
 */
defineProps({
  show: { type: Boolean, default: false },
  i18nPrefix: { type: String, required: true },
  testId: { type: String, default: 'tour-offer' },
  besideSidebar: { type: Boolean, default: false },
})

const emit = defineEmits(['start', 'dismiss'])
const { t } = useI18n()
// Sits above the cookie sheet while it is open, so neither hides the other.
const consentHeight = useState('cookie-consent-height', () => 0)
</script>
