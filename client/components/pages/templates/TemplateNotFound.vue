<template>
  <section class="flex w-full justify-center px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
    <div class="w-full max-w-2xl text-center">
      <p class="text-sm font-semibold tracking-wide text-brand-600">
        {{ $t('templates_page.not_found_eyebrow') }}
      </p>

      <h1 class="mt-3 text-balance text-2xl font-bold leading-tight tracking-tight text-ink-900 sm:text-3xl">
        {{ title }}
      </h1>

      <p class="mx-auto mt-4 max-w-xl text-pretty text-base leading-relaxed text-ink-500">
        {{ description }}
      </p>

      <h2 class="mt-10 text-lg font-semibold text-ink-900">
        {{ $t('templates_page.not_found_actions_title') }}
      </h2>

      <ul
        role="list"
        class="mx-auto mt-5 grid max-w-xl grid-cols-1 gap-3 sm:grid-cols-2"
      >
        <li
          v-for="action in ACTIONS"
          :key="action.to"
        >
          <NuxtLink
            :to="action.to"
            class="flex h-full w-full flex-col items-center gap-2 rounded-lg bg-brand-50 px-4 py-6 text-center text-ink-700 transition-colors hover:bg-brand-100 hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
          >
            <Icon
              :name="action.icon"
              class="h-7 w-7 text-brand-600"
              aria-hidden="true"
            />
            <span class="font-medium">{{ $t(action.labelKey) }}</span>
          </NuxtLink>
        </li>
      </ul>
    </div>
  </section>
</template>

<script setup>
/**
 * Shared 404 body for /templates/[slug], /templates/types/[slug] and
 * /templates/industries/[slug].
 *
 * Rendered inside the layout's own `main` element, so the root here is a
 * <section> rather than a second `main` landmark. Direction and language are
 * inherited from <html> (rtl / he-IL by default) — the copy arrives through
 * `$t()`, so pinning them here would mislabel it under any other locale.
 */
defineProps({
  title: { type: String, required: true },
  description: { type: String, required: true },
})

// Static routes rather than named ones: this component renders precisely when
// a route param failed to resolve, so it must not depend on the router knowing
// anything beyond the site's fixed entry points.
const ACTIONS = [
  {
    to: '/templates',
    icon: 'i-heroicons-squares-2x2',
    labelKey: 'templates_page.not_found_action_browse',
  },
  {
    to: '/templates/israeli-government-forms',
    icon: 'i-heroicons-building-library',
    labelKey: 'templates_page.not_found_action_government',
  },
  {
    to: '/forms/create/guest',
    icon: 'i-heroicons-rocket-launch',
    labelKey: 'templates_page.not_found_action_create',
  },
  {
    to: '/',
    icon: 'i-heroicons-home',
    labelKey: 'templates_page.not_found_action_home',
  },
]
</script>
