<template>
  <div class="space-y-4">
    <dl class="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
      <div class="flex items-center justify-between gap-2">
        <dt class="text-neutral-500">
          {{ t('admin.backoffice.users.detail_channel') }}
        </dt>
        <dd>
          <NuxtLink
            v-if="channelTo"
            :to="channelTo"
            :title="t('admin.backoffice.users.attribution_filter_hint', { value: channelText })"
            data-testid="acquisition-channel-link"
          >
            <UBadge
              :color="channelColor(acquisition.channel)"
              variant="subtle"
              size="sm"
              class="cursor-pointer hover:ring-1 hover:ring-current"
            >
              {{ channelText }}
            </UBadge>
          </NuxtLink>
          <span
            v-else
            class="text-neutral-400"
          >{{ t('admin.backoffice.users.detail_none') }}</span>
        </dd>
      </div>
      <!--
        Shown only when reports read this account differently from the label
        stored at signup: an assistant first touch that predates the AI
        channel. Nothing was rewritten, and this row says so.
      -->
      <div
        v-if="recordedChannelText"
        class="flex items-center justify-between gap-2"
        data-testid="acquisition-recorded-channel"
      >
        <dt class="text-neutral-500 dark:text-neutral-400">
          {{ t('admin.backoffice.users.detail_recorded_channel') }}
        </dt>
        <dd class="text-end text-neutral-800 dark:text-neutral-100">
          {{ recordedChannelText }}
        </dd>
      </div>
      <div
        v-for="field in acquisitionFields"
        :key="field.key"
        class="flex items-start justify-between gap-2"
        :class="field.wide ? 'sm:col-span-2' : ''"
      >
        <dt class="shrink-0 text-neutral-500">
          {{ field.label }}
        </dt>
        <dd
          class="flex min-w-0 items-center gap-1 text-end text-neutral-800 dark:text-neutral-100"
          :dir="field.dir || 'ltr'"
        >
          <!--
            Two different affordances can sit on the same row, and they are not
            the same action: the link *out* opens the page the user came from,
            the funnel pulls up everyone else who came the same way.
          -->
          <a
            v-if="field.href"
            :href="field.href"
            target="_blank"
            :rel="field.external ? 'noopener noreferrer nofollow' : 'noopener noreferrer'"
            class="min-w-0 truncate text-primary-600 dark:text-primary-400 hover:underline"
            :title="field.value"
          >{{ field.display || field.value }}</a>
          <span
            v-else-if="field.value"
            class="min-w-0 truncate"
            :class="field.mono ? 'font-mono text-xs' : ''"
            :title="field.value"
          >{{ field.display || field.value }}</span>
          <span
            v-else
            class="text-neutral-400"
          >{{ t('admin.backoffice.users.detail_none') }}</span>

          <UTooltip
            v-if="field.filterTo"
            :text="t('admin.backoffice.users.attribution_filter_hint', { value: field.value })"
          >
            <UButton
              :to="field.filterTo"
              icon="i-heroicons-funnel"
              color="neutral"
              variant="ghost"
              size="xs"
              class="shrink-0"
              :aria-label="t('admin.backoffice.users.attribution_filter_hint', { value: field.value })"
              :data-testid="`acquisition-filter-${field.key}`"
            />
          </UTooltip>

          <UTooltip
            v-if="field.value && field.copyable"
            :text="t('admin.backoffice.users.detail_copy')"
          >
            <UButton
              icon="i-heroicons-clipboard-document"
              color="neutral"
              variant="ghost"
              size="xs"
              class="shrink-0"
              :aria-label="t('admin.backoffice.users.detail_copy')"
              :data-testid="`acquisition-copy-${field.key}`"
              @click="copy(field.value)"
            />
          </UTooltip>
        </dd>
      </div>
    </dl>

    <p
      v-if="isEmpty"
      class="rounded-lg border border-dashed border-neutral-200 p-4 text-center text-xs text-neutral-500 dark:border-neutral-800"
    >
      {{ t('admin.backoffice.users.detail_acquisition_empty') }}
    </p>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { sanitizeExternalUrl } from '~/lib/utils.js'
import {
  attributionRoute,
  channelColor,
  channelLabel,
  landingDisplay,
} from '~/lib/backoffice/attribution.js'
import { formatAbsolute } from '~/lib/backoffice/time.js'
import { translateEnum } from '~/lib/backoffice/labels.js'
import { signupSourceLabel } from '~/lib/signup-sources.js'

/**
 * First-touch acquisition for one user, at full fidelity.
 *
 * The table shows the one value that identifies a row; this is everything
 * behind it, including the ad creative and the click ids — detail nobody
 * triages by and which would cost every operator horizontal scroll on every
 * row if it lived in a column.
 *
 * Every value the users list can filter on carries a funnel button, so "this
 * person came from the summer-sale campaign" turns into "show me everyone from
 * the summer-sale campaign" without retyping anything.
 */
const props = defineProps({
  user: { type: Object, required: true },
})

const { t, locale } = useI18n()

const acquisition = computed(() => props.user.acquisition || {})

const channelText = computed(() => channelLabel(t, acquisition.value.channel))
const channelTo = computed(() => attributionRoute('channel', acquisition.value.channel))
const recordedChannelText = computed(() => {
  const recorded = acquisition.value.recorded_channel
  return recorded && recorded !== acquisition.value.channel ? channelLabel(t, recorded) : ''
})

const acquisitionFields = computed(() => {
  const a = acquisition.value
  const referrer = a.referrer || a.referrer_domain

  return [
    {
      key: 'source',
      label: t('admin.backoffice.users.detail_source'),
      value: a.source,
      filterTo: attributionRoute('source', a.source),
    },
    {
      key: 'medium',
      label: t('admin.backoffice.users.detail_medium'),
      value: a.medium,
      filterTo: attributionRoute('medium', a.medium),
    },
    {
      key: 'campaign',
      label: t('admin.backoffice.users.detail_campaign'),
      value: a.campaign,
      dir: 'auto',
      filterTo: attributionRoute('campaign', a.campaign),
    },
    // Which creative variant of the ad. Not filterable server-side (it lives
    // in the JSON blob, unindexed), but it is the difference between "the
    // campaign worked" and "one image in it worked".
    {
      key: 'content',
      label: t('admin.backoffice.users.detail_content'),
      value: a.content,
      dir: 'auto',
    },
    // Search query behind organic/paid search sign-ups, when we have it.
    {
      key: 'search_term',
      label: t('admin.backoffice.users.detail_search_term'),
      value: a.search_term,
      dir: 'auto',
    },
    // Landing page is on our own site — same-origin link. Displayed as its
    // path: the origin is identical on every row and the query string is the
    // attribution already spelled out above it.
    {
      key: 'landing',
      label: t('admin.backoffice.users.detail_landing'),
      value: a.landing_page,
      display: landingDisplay(a.landing_page),
      href: sanitizeExternalUrl(a.landing_page),
      filterTo: attributionRoute('landing', a.landing_page),
      wide: true,
    },
    // Full referring URL (which external page sent them) — link out.
    {
      key: 'referrer',
      label: t('admin.backoffice.users.detail_referrer'),
      value: referrer,
      href: sanitizeExternalUrl(referrer),
      external: true,
      filterTo: attributionRoute('referrer', a.referrer_domain),
      wide: true,
    },
    // The click ids are the join key against an ad platform's own reporting,
    // which is the one place a sign-up can be tied to a cost. They are only
    // ever pasted into another tool, hence copy rather than filter.
    {
      key: 'gclid',
      label: t('admin.backoffice.users.detail_gclid'),
      value: a.gclid,
      mono: true,
      copyable: true,
    },
    {
      key: 'fbclid',
      label: t('admin.backoffice.users.detail_fbclid'),
      value: a.fbclid,
      mono: true,
      copyable: true,
    },
    {
      key: 'screen',
      label: t('admin.backoffice.users.detail_screen'),
      value: a.screen,
      mono: true,
    },
    {
      key: 'language',
      label: t('admin.backoffice.users.detail_language'),
      value: a.language,
      mono: true,
    },
    {
      key: 'signup_source',
      label: t('admin.backoffice.users.detail_signup_source'),
      value: signupSourceLabel(translateEnum, t, props.user.signup_source),
      dir: 'auto',
      wide: true,
    },
    // When the first touch was recorded. Against the account's created_at this
    // is the time-to-signup — how long the campaign took to convert.
    {
      key: 'captured_at',
      label: t('admin.backoffice.users.detail_captured_at'),
      value: a.captured_at,
      display: formatAbsolute(a.captured_at, { locale: locale.value }),
      wide: true,
    },
  ]
})

async function copy(value) {
  try {
    if (!import.meta.client || !navigator.clipboard) throw new Error('unavailable')
    await navigator.clipboard.writeText(String(value))
    useAlert().success(t('admin.backoffice.users.detail_copied'))
  } catch {
    useAlert().error(t('admin.backoffice.users.copy_email_error'))
  }
}

// Accounts created before first-touch capture shipped have nothing here at
// all, which is a fact worth stating rather than a dozen rows of "לא נאסף".
const isEmpty = computed(
  () => !acquisition.value.channel && acquisitionFields.value.every((field) => !field.value),
)
</script>
