<template>
  <!--
    Stand-in for the real challenge on surfaces that never submit (editor
    preview, template preview, submission viewer). It deliberately does not
    imitate Google's/hCaptcha's widget chrome: nobody should be tempted to
    click it, and it reads as "this is where the check goes", not as a check.
  -->
  <div
    data-testid="captcha-placeholder"
    class="flex h-[78px] w-[304px] max-w-full select-none items-center gap-3 rounded-md border border-dashed border-neutral-300 bg-neutral-50 px-4 dark:border-neutral-700 dark:bg-neutral-800/60"
  >
    <div class="size-6 shrink-0 rounded-sm border border-neutral-300 bg-white dark:border-neutral-600 dark:bg-neutral-900" />
    <div class="min-w-0 flex-1 text-start">
      <p class="truncate text-sm font-medium text-neutral-500 dark:text-neutral-400">
        {{ $t('forms.captcha.placeholder_label') }}
      </p>
      <p class="truncate text-xs text-neutral-400 dark:text-neutral-500">
        {{ $t('forms.captcha.placeholder_hint') }}
      </p>
    </div>
    <UIcon
      name="i-heroicons-shield-check"
      class="size-5 shrink-0 text-neutral-300 dark:text-neutral-600"
    />
  </div>
</template>
