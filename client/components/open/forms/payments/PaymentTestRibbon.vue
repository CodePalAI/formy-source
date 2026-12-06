<template>
  <!--
    The payment page behind this form is a test terminal: no card is charged.
    Said at the top of every screen of the flow, so nobody types a real card
    into a test page, or believes a test payment paid for anything.
  -->
  <p
    class="payment-test-ribbon sticky top-0 z-30 flex w-full items-center justify-center gap-2 border-b border-amber-300/70 bg-amber-50 px-4 py-2 text-center text-[13px] font-medium leading-5 text-amber-950 dark:border-amber-700/60 dark:bg-amber-950 dark:text-amber-100"
    data-testid="payment-test-ribbon"
  >
    <UIcon
      name="i-lucide-flask-conical"
      class="size-4 shrink-0"
      aria-hidden="true"
    />
    <span>{{ $t('forms.payment.cardcom.test_ribbon') }}</span>
  </p>
</template>
