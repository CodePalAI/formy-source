<template>
  <div class="home">
    <header class="home__org">
      <img
        v-if="org.logo_url && !logoFailed"
        :src="org.logo_url"
        alt=""
        class="home__logo"
        width="32"
        height="32"
        @error="logoFailed = true"
      >
      <span class="home__org-name">{{ org.name }}</span>
    </header>

    <h1
      class="home__title"
      tabindex="-1"
      data-portal-heading
    >
      {{ hire.first_name ? t('employees.portal.greeting', { name: hire.first_name }) : t('employees.portal.greeting_plain') }}
    </h1>
    <p class="home__progress">
      {{ t('employees.portal.handed_in', { done: progress.done, total: progress.total }) }}
    </p>

    <p
      v-if="termsLine"
      class="home__terms"
    >
      <UIcon
        name="i-heroicons-briefcase-16-solid"
        class="size-4 shrink-0"
        aria-hidden="true"
      />
      <span>
        <span class="sr-only">{{ t('employees.portal.terms.title') }}: </span>{{ termsLine }}
      </span>
    </p>

    <div
      v-if="pendingBundles.length"
      class="home__bundle"
    >
      <p class="home__bundle-text">
        {{ t('employees.portal.bundles.pending', { count: pendingBundles.length }, pendingBundles.length) }}
      </p>
      <UButton
        size="lg"
        color="primary"
        variant="soft"
        class="min-h-12"
        :label="t('employees.portal.bundles.review')"
        @click="emit('bundle')"
      />
    </div>

    <h2 class="sr-only">
      {{ t('employees.portal.route_label') }}
    </h2>
    <EmployeesPortalRoute
      class="home__route"
      :items="items"
      :current-id="next?.id ?? null"
      :label="t('employees.portal.route_label')"
      @open="item => emit('open', item)"
    />

    <p class="home__reassure">
      {{ t('employees.portal.reassure') }}
    </p>
    <p
      v-if="expiresText"
      class="home__expires"
    >
      {{ expiresText }}
    </p>

    <EmployeesPortalActionBar>
      <UButton
        v-if="next"
        block
        size="xl"
        color="primary"
        class="portal-cta"
        :label="next.state === 'rejected'
          ? t('employees.portal.fix', { name: next.station?.name ?? '' })
          : t('employees.portal.continue', { name: next.station?.name ?? '' })"
        @click="emit('open', next)"
      />
      <UButton
        v-if="canBundle"
        block
        size="lg"
        color="neutral"
        variant="ghost"
        class="portal-secondary"
        icon="i-heroicons-document-duplicate"
        :label="t('employees.portal.one_file')"
        @click="emit('bundle')"
      />
    </EmployeesPortalActionBar>
  </div>
</template>

<script setup>
/**
 * The hire's home: who it is from, a hello, how far along they are, and the
 * route of everything to hand in with the next station raised. One primary
 * action names that station; "everything in one file" is the quiet second.
 */
import { computed, ref } from 'vue'
import EmployeesPortalActionBar from '~/components/employees/portal/EmployeesPortalActionBar.vue'
import EmployeesPortalRoute from '~/components/employees/portal/EmployeesPortalRoute.vue'
import { formatDate, formatMoney } from '~/lib/employees/format'

const props = defineProps({
  payload: { type: Object, required: true },
  next: { type: Object, default: null },
})

const emit = defineEmits(['open', 'bundle'])
const { t, locale } = useI18n()
const logoFailed = ref(false)

const org = computed(() => props.payload.org ?? {})
const hire = computed(() => props.payload.hire ?? {})
const items = computed(() => props.payload.items ?? [])
const progress = computed(() => props.payload.progress ?? { done: 0, total: items.value.length })
const pendingBundles = computed(() => (props.payload.bundles ?? []).filter(bundle => bundle.status !== 'failed'))

const canBundle = computed(() => props.payload.scope !== 'item'
  && items.value.some(item => ['upload', 'pension'].includes(item.kind) && ['missing', 'rejected'].includes(item.state)))

const termsLine = computed(() => {
  const terms = props.payload.contract
  if (!terms) return ''
  const parts = []
  if (terms.role) parts.push(terms.role)
  const rate = formatMoney(terms.hourly_rate, locale.value)
  if (rate) parts.push(t('employees.portal.terms.rate_value', { amount: rate }))
  const start = formatDate(terms.start_date, locale.value)
  if (start) parts.push(t('employees.portal.terms.start', { date: start }))
  if (terms.site) parts.push(terms.site)
  return parts.join(' · ')
})

const expiresText = computed(() => {
  const date = formatDate(props.payload.expires_at, locale.value)
  return date ? t('employees.portal.expires', { date }) : ''
})
</script>

<style scoped>
.home {
  display: flex;
  flex-direction: column;
}

.home__org {
  display: flex;
  align-items: center;
  gap: 10px;
  min-block-size: 32px;
  color: var(--color-ink-700);
  font-size: var(--text-sm);
  font-weight: var(--weight-semibold);
}

.home__logo {
  inline-size: 32px;
  block-size: 32px;
  border-radius: var(--radius-md);
  object-fit: contain;
}

.home__org-name {
  min-inline-size: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.home__title {
  margin: 14px 0 0;
  color: var(--color-ink-900);
  font-size: var(--text-2xl);
  font-weight: var(--weight-bold);
  line-height: var(--leading-tight);
  text-wrap: balance;
}

.home__title:focus {
  outline: none;
}

.home__progress {
  margin: 4px 0 0;
  color: var(--color-ink-700);
  font-size: var(--text-md);
  font-variant-numeric: tabular-nums;
}

.home__terms {
  display: inline-flex;
  align-items: center;
  align-self: flex-start;
  gap: 6px;
  max-inline-size: 100%;
  margin: 12px 0 0;
  padding: 6px 12px;
  border-radius: var(--radius-full);
  background: var(--color-surface-sunken);
  color: var(--color-ink-700);
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
}

.home__bundle {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  margin-block-start: 16px;
  padding: 12px 14px;
  border-radius: var(--radius-lg);
  background: var(--color-brand-50);
}

.home__bundle-text {
  margin: 0;
  color: var(--color-brand-800);
  font-size: var(--text-base);
  font-weight: var(--weight-medium);
}

.home__route {
  margin-block-start: 18px;
  padding-inline: 10px 8px;
}

.home__reassure {
  margin: 18px 0 0;
  color: var(--color-ink-600);
  font-size: var(--text-sm);
  line-height: var(--leading-normal);
}

.home__expires {
  margin: 6px 0 0;
  color: var(--color-ink-500);
  font-size: var(--text-sm);
}

.portal-secondary {
  justify-content: center;
  min-block-size: 48px;
  margin-block-start: 6px;
  font-weight: var(--weight-medium);
}

@media (forced-colors: active) {
  .home__terms,
  .home__bundle {
    border: 1px solid CanvasText;
  }
}
</style>
