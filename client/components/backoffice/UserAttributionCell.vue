<template>
  <div
    v-if="hasAny"
    class="flex min-w-0 flex-col items-start gap-0.5"
  >
    <!--
      Channel first, as a badge: it is the one attribution value with a closed
      set, so it is the only one an operator can scan by colour rather than by
      reading. Clicking it re-filters the list to that channel.
    -->
    <component
      :is="channelTo ? NuxtLink : 'span'"
      :to="channelTo || undefined"
      class="max-w-full"
      :title="channelTo ? t('admin.backoffice.users.attribution_filter_hint', { value: channelText }) : undefined"
      :data-testid="channelTo ? 'users-attribution-channel' : undefined"
    >
      <UBadge
        :color="badgeColor"
        variant="subtle"
        size="sm"
        :class="channelTo ? 'cursor-pointer hover:ring-1 hover:ring-current' : ''"
      >
        {{ channelText }}
      </UBadge>
    </component>

    <!--
      One secondary line, not four. Which one is chosen by what actually
      identifies this sign-up: a campaign name beats a referring domain beats
      the search that found us beats the page they landed on. Stacking all of
      them is what made the old table unreadable; showing none of them is what
      made the new one useless. The rest is one click away in the panel.
    -->
    <component
      :is="detail.to ? NuxtLink : 'span'"
      v-if="detail"
      :to="detail.to || undefined"
      class="flex max-w-full min-w-0 items-center gap-1 text-[11px]"
      :class="detail.to
        ? 'text-primary-600 hover:underline dark:text-primary-400'
        : 'text-neutral-500'"
      :title="detail.title"
      data-testid="users-attribution-detail"
    >
      <UIcon
        :name="detail.icon"
        class="size-3 shrink-0 opacity-70"
      />
      <span
        class="truncate"
        :dir="detail.dir"
      >{{ detail.text }}</span>
    </component>
  </div>

  <!--
    Untracked is a finding, not a blank. It is also a cohort worth pulling up,
    so it links to the rest of the accounts we know nothing about.
  -->
  <NuxtLink
    v-else
    :to="{ path: '/admin/users', query: { channel: 'none' } }"
    class="text-xs text-neutral-400 hover:text-primary-600 dark:hover:text-primary-300 hover:underline"
    :title="t('admin.backoffice.users.attribution_none_hint')"
    data-testid="users-attribution-empty"
  >
    {{ t('admin.backoffice.users.attribution_untracked') }}
  </NuxtLink>
</template>

<script setup>
import { NuxtLink } from '#components'
import { computed } from 'vue'
import {
  attributionRoute,
  channelColor,
  channelLabel,
  hasAttribution,
  landingDisplay,
} from '~/lib/backoffice/attribution.js'
import { translateEnum } from '~/lib/backoffice/labels.js'
import { signupSourceLabel } from '~/lib/signup-sources.js'

/**
 * Where one user came from, in a single table cell.
 *
 * Attribution used to be three columns (channel, landing page, "how did you
 * hear about us") that between them cost a third of the table's width and
 * still cut every value off. It is now one column that answers the question
 * an operator actually asks — "where did this person come from" — and every
 * value in it is a filter, so reading one row turns into reading its whole
 * cohort without touching a control.
 */
const props = defineProps({
  user: { type: Object, required: true },
})

const { t } = useI18n()

const acquisition = computed(() => props.user?.acquisition || {})
const hasAny = computed(() => hasAttribution(props.user))

const channelText = computed(() => (
  acquisition.value.channel
    ? channelLabel(t, acquisition.value.channel)
    : t('admin.backoffice.users.attribution_unknown_channel')
))

const badgeColor = computed(() => (
  acquisition.value.channel ? channelColor(acquisition.value.channel) : 'neutral'
))

const channelTo = computed(() => attributionRoute('channel', acquisition.value.channel))

/**
 * The single most identifying secondary value, in priority order.
 *
 * A campaign is a deliberate marketing decision and the thing anyone spending
 * money asks about first. A referring domain is the next most concrete. A
 * search term explains an organic arrival. The landing page is the weakest —
 * most sign-ups land on the same two pages — so it is the fallback rather
 * than the headline.
 */
const detail = computed(() => {
  const a = acquisition.value

  if (a.campaign) {
    return {
      text: a.campaign,
      title: t('admin.backoffice.users.attribution_filter_hint', { value: a.campaign }),
      icon: 'i-heroicons-megaphone',
      dir: 'auto',
      to: attributionRoute('campaign', a.campaign),
    }
  }

  if (a.referrer_domain) {
    return {
      text: a.referrer_domain,
      title: a.referrer || a.referrer_domain,
      icon: 'i-heroicons-arrow-top-right-on-square',
      dir: 'ltr',
      to: attributionRoute('referrer', a.referrer_domain),
    }
  }

  if (a.search_term) {
    return {
      text: `“${a.search_term}”`,
      title: a.search_term,
      icon: 'i-heroicons-magnifying-glass',
      dir: 'auto',
      to: null,
    }
  }

  if (a.source) {
    return {
      text: a.source,
      title: t('admin.backoffice.users.attribution_filter_hint', { value: a.source }),
      icon: 'i-heroicons-signal',
      dir: 'ltr',
      to: attributionRoute('source', a.source),
    }
  }

  if (a.landing_page) {
    return {
      text: landingDisplay(a.landing_page),
      title: a.landing_page,
      icon: 'i-heroicons-document',
      dir: 'ltr',
      to: attributionRoute('landing', a.landing_page),
    }
  }

  // Nothing machine-captured, but the user told us themselves at sign-up.
  if (props.user?.signup_source) {
    // Stored as an allowlist token (`google_search`, `friend`, …); the note on
    // an `other` answer is kept alongside the label, and legacy free-text rows
    // degrade to a humanized rendering.
    const label = signupSourceLabel(translateEnum, t, props.user.signup_source)

    return {
      text: label,
      title: label,
      icon: 'i-heroicons-chat-bubble-left-ellipsis',
      dir: 'auto',
      to: null,
    }
  }

  return null
})
</script>
