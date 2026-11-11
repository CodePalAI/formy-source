<template>
  <article
    class="formy-form-card group relative isolate rounded-xl border bg-white t-default hover:border-brand-200 hover:shadow-sm"
    :class="[
      view === 'grid'
        ? 'flex flex-col gap-4 p-4 sm:p-5'
        : 'grid gap-3 p-4 xl:flex xl:items-center xl:gap-4',
      view === 'list' && canSelect ? 'grid-cols-[auto_minmax(0,1fr)]' : '',
      selected && canManage ? 'border-brand-300 ring-2 ring-brand-400/70' : 'border-ink-200',
    ]"
    :data-status="visibilityKey"
    :data-form-id="form.id"
  >
    <!-- =============== GRID VIEW =============== -->
    <template v-if="view === 'grid'">
      <div class="pointer-events-none relative z-20 flex items-start justify-between gap-2">
        <div class="flex min-w-0 items-center gap-2.5">
          <UCheckbox
            v-if="canSelect"
            class="pointer-events-auto"
            :model-value="selected"
            :disabled="selectionDisabled"
            :aria-label="$t('dashboard.bulk.select_form', { title: form.title })"
            data-testid="form-card-select"
            @update:model-value="$emit('update:selected', $event)"
            @click.stop
          />
          <span
            class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-lg font-semibold"
            :style="avatarStyle"
            aria-hidden="true"
          >{{ formInitial }}</span>
        </div>
        <div class="pointer-events-auto flex items-center gap-0.5">
          <button
            v-if="canManage"
            type="button"
            class="flex h-8 w-8 items-center justify-center rounded-lg text-ink-500 t-fast hover:bg-ink-50 hover:text-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
            :class="isFavorite ? 'text-amber-500' : ''"
            :aria-pressed="isFavorite"
            :aria-label="isFavorite ? $t('dashboard.favorites.remove') : $t('dashboard.favorites.add')"
            :title="isFavorite ? $t('dashboard.favorites.remove') : $t('dashboard.favorites.add')"
            :disabled="favoriteMutation.isPending.value"
            data-testid="form-card-favorite"
            @click.stop.prevent="onToggleFavorite"
          >
            <UIcon :name="isFavorite ? 'i-heroicons-star-solid' : 'i-heroicons-star'" class="h-4 w-4" />
          </button>
          <ExtraMenu
            v-if="canManage"
            ref="extraMenu"
            :form="form"
            :is-main-page="true"
            portal="#home-portals"
          >
            <template #default="{ loading }">
              <UButton
                class="border border-transparent hover:border-ink-200 hover:bg-white"
                color="neutral"
                variant="ghost"
                icon="i-heroicons-ellipsis-horizontal"
                size="sm"
                :aria-label="$t('dashboard.form_card.menu_aria', { title: form.title })"
                :loading="loading"
              />
            </template>
          </ExtraMenu>
        </div>
      </div>

      <div class="pointer-events-none min-w-0">
        <h3 class="line-clamp-2 min-h-12 text-start text-base font-semibold leading-snug text-ink-900" :title="form.title">
          <NuxtLink
            :to="submissionsRoute"
            prefetch-on="interaction"
            class="form-card__link pointer-events-auto"
            :aria-label="$t('dashboard.form_card.open_responses', { title: form.title })"
            data-testid="form-card-title"
          ><bdi>{{ form.title }}</bdi></NuxtLink>
        </h3>
        <div class="mt-2 flex flex-wrap items-center gap-2">
          <UTooltip v-if="signingPaused" :text="signingPausedHint">
            <UBadge color="warning" variant="subtle" size="xs" icon="i-heroicons-pause-circle" class="pointer-events-auto" data-testid="form-card-signing-paused">
              {{ $t('signed_allowance.badge_paused') }}<span class="sr-only">. {{ signingPausedHint }}</span>
            </UBadge>
          </UTooltip>
          <UBadge v-else-if="isPublished" color="success" variant="subtle" size="xs">{{ $t('dashboard.form_card.published') }}</UBadge>
          <FormStatusBadges :form="form" :with-tags="false" size="xs" />
          <span class="text-xs text-ink-500" :title="fullUpdatedAt ? `${$t('dashboard.form_card.updated_title')}: ${fullUpdatedAt}` : undefined"><bdi>{{ localizedUpdatedAt }}</bdi></span>
        </div>
        <p v-if="folderName || form.tags?.length" class="mt-2 truncate text-xs text-ink-500">
          {{ folderName || form.tags.join(', ') }}
        </p>
      </div>

      <div class="pointer-events-none relative z-10 mt-auto flex items-end justify-between gap-3 rounded-lg bg-ink-50/70 p-3">
        <div class="flex min-w-0 flex-wrap gap-x-5 gap-y-3">
          <div :aria-label="$t('dashboard.form_card.submissions', submissionsCount, { count: formatNumberWithCommas(form.submissions_count) })">
            <bdi class="tabular-nums text-lg font-semibold text-ink-900">{{ formatNumber(form.submissions_count) }}</bdi>
            <span class="mt-0.5 block text-xs text-ink-500">{{ $t('dashboard.forms.stats.submissions') }}</span>
          </div>
          <div :aria-label="$t('dashboard.form_card.views', viewsCount, { count: formatNumberWithCommas(form.views_count) })">
            <bdi class="tabular-nums text-lg font-semibold text-ink-900">{{ formatNumber(form.views_count) }}</bdi>
            <span class="mt-0.5 block text-xs text-ink-500">{{ $t('dashboard.forms.stats.views') }}</span>
          </div>
          <div v-if="conversionLabel" :title="$t('dashboard.form_card.conversion_title')">
            <bdi class="tabular-nums text-lg font-semibold text-brand-700">{{ conversionLabel }}</bdi>
            <span class="mt-0.5 block text-xs text-ink-500">{{ $t('dashboard.form_card.conversion_short') }}</span>
          </div>
        </div>
        <Sparkline
          v-if="trend.length && !conversionLabel"
          :values="trend"
          :color="sparkColor"
          :aria-label="$t('dashboard.form_card.trend_aria')"
        />
      </div>
      <div class="relative z-20 flex items-center gap-2">
        <UButton
          v-if="canManage"
          :to="{ name: 'forms-slug-edit', params: { slug: form.slug } }"
          prefetch-on="interaction"
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-heroicons-pencil-square"
          :label="$t('dashboard.form_card.menu.edit')"
          class="flex-1 justify-center rounded-lg"
          data-testid="form-card-edit"
        />
        <UButton
          v-if="offersPublish"
          color="primary"
          variant="soft"
          size="sm"
          icon="i-heroicons-rocket-launch"
          :label="$t('dashboard.form_card.publish_short')"
          :aria-label="$t('dashboard.form_card.publish_label', { title: form.title })"
          :title="$t('dashboard.form_card.publish_hint')"
          :loading="publishBusy"
          class="flex-1 justify-center rounded-lg"
          data-testid="form-card-publish"
          @click="onPublish"
        />
        <UButton
          v-else
          color="neutral"
          variant="ghost"
          size="sm"
          :icon="copied ? 'i-heroicons-check' : 'i-heroicons-link'"
          :label="$t(copied ? 'dashboard.form_card.copied_short' : 'dashboard.form_card.share_short')"
          :aria-label="$t(copied ? 'dashboard.form_card.copied_label' : 'dashboard.form_card.menu.share')"
          :loading="copying"
          class="flex-1 justify-center rounded-lg"
          data-testid="form-card-share"
          @click="onShare"
        />
      </div>
    </template>

    <!-- =============== LIST VIEW =============== -->
    <template v-else>
      <div v-if="canSelect" class="relative z-20 flex items-start pt-3 xl:items-center xl:pt-0">
        <UCheckbox
          :model-value="selected"
          :disabled="selectionDisabled"
          :aria-label="$t('dashboard.bulk.select_form', { title: form.title })"
          data-testid="form-card-select"
          @update:model-value="$emit('update:selected', $event)"
        />
      </div>

      <div class="pointer-events-none flex min-w-0 flex-1 items-start gap-3 xl:items-center">
        <span
          class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-lg font-semibold"
          :style="avatarStyle"
          aria-hidden="true"
        >{{ formInitial }}</span>
        <div class="min-w-0 flex-1">
          <h3 class="line-clamp-2 text-start text-sm font-semibold leading-relaxed text-ink-900 sm:text-base" :title="form.title">
            <NuxtLink
              :to="submissionsRoute"
              prefetch-on="interaction"
              class="form-card__link pointer-events-auto"
              :aria-label="$t('dashboard.form_card.open_responses', { title: form.title })"
              data-testid="form-card-title"
            ><bdi>{{ form.title }}</bdi></NuxtLink>
          </h3>
          <div class="mt-1 flex flex-wrap items-center gap-2">
            <UTooltip v-if="signingPaused" :text="signingPausedHint">
              <UBadge color="warning" variant="subtle" size="xs" icon="i-heroicons-pause-circle" class="pointer-events-auto" data-testid="form-card-signing-paused">
                {{ $t('signed_allowance.badge_paused') }}<span class="sr-only">. {{ signingPausedHint }}</span>
              </UBadge>
            </UTooltip>
            <UBadge v-else-if="isPublished" color="success" variant="subtle" size="xs">{{ $t('dashboard.form_card.published') }}</UBadge>
            <FormStatusBadges :form="form" :with-tags="false" size="xs" />
            <span class="text-xs text-ink-500" :title="fullUpdatedAt ? `${$t('dashboard.form_card.updated_title')}: ${fullUpdatedAt}` : undefined">{{ $t('dashboard.form_card.updated_at', { date: localizedUpdatedAt }) }}</span>
            <span v-if="folderName" class="hidden max-w-28 truncate text-xs text-ink-500 sm:inline">{{ folderName }}</span>
          </div>
        </div>
      </div>

      <div class="pointer-events-none relative col-span-full flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-ink-100 pt-3 text-sm text-ink-500 xl:border-0 xl:pt-0">
        <Sparkline
          v-if="trend.length"
          class="me-4 hidden 2xl:block"
          :values="trend"
          :color="sparkColor"
          :aria-label="$t('dashboard.form_card.trend_aria')"
        />

        <div class="flex items-center gap-3 text-ink-700 sm:gap-4 xl:me-4">
          <UTooltip :text="$t('dashboard.form_card.views', viewsCount, { count: formatNumberWithCommas(form.views_count) })">
            <div class="text-center" :title="$t('dashboard.form_card.views_title')">
              <bdi class="tabular-nums font-semibold">{{ formatNumber(form.views_count) }}</bdi>
              <span class="block text-[11px] text-ink-500">{{ $t('dashboard.forms.stats.views') }}</span>
            </div>
          </UTooltip>

          <UTooltip :text="$t('dashboard.form_card.submissions', submissionsCount, { count: formatNumberWithCommas(form.submissions_count) })">
            <div class="text-center" :title="$t('dashboard.form_card.submissions_title')">
              <bdi class="tabular-nums font-semibold">{{ formatNumber(form.submissions_count) }}</bdi>
              <span class="block text-[11px] text-ink-500">{{ $t('dashboard.forms.stats.submissions') }}</span>
            </div>
          </UTooltip>
        </div>

        <div class="pointer-events-auto relative z-20 ms-auto flex items-center gap-1">
          <button
            v-if="canManage"
            type="button"
            class="flex h-8 w-8 items-center justify-center rounded-lg text-ink-500 t-fast hover:bg-ink-50 hover:text-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
            :class="isFavorite ? 'text-amber-500' : ''"
            :aria-pressed="isFavorite"
            :aria-label="isFavorite ? $t('dashboard.favorites.remove') : $t('dashboard.favorites.add')"
            :title="isFavorite ? $t('dashboard.favorites.remove') : $t('dashboard.favorites.add')"
            :disabled="favoriteMutation.isPending.value"
            data-testid="form-card-favorite"
            @click.stop.prevent="onToggleFavorite"
          >
            <UIcon :name="isFavorite ? 'i-heroicons-star-solid' : 'i-heroicons-star'" class="h-4 w-4" />
          </button>

          <UTooltip v-if="offersPublish" :text="$t('dashboard.form_card.publish_hint')">
            <UButton
              color="primary"
              variant="soft"
              size="sm"
              icon="i-heroicons-rocket-launch"
              :label="$t('dashboard.form_card.publish_short')"
              :aria-label="$t('dashboard.form_card.publish_label', { title: form.title })"
              :loading="publishBusy"
              class="h-9 rounded-lg px-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
              data-testid="form-card-publish"
              @click="onPublish"
            />
          </UTooltip>
          <UTooltip v-else :text="$t('dashboard.form_card.menu.share')">
            <UButton
              color="neutral"
              variant="ghost"
              :icon="copied ? 'i-heroicons-check' : 'i-heroicons-link'"
              class="flex h-9 w-9 items-center justify-center rounded-lg text-ink-500 t-fast hover:bg-ink-50 hover:text-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
              :aria-label="$t(copied ? 'dashboard.form_card.copied_label' : 'dashboard.form_card.menu.share')"
              :disabled="copying"
              :loading="copying"
              data-testid="form-card-share"
              @click="onShare"
            />
          </UTooltip>

          <UTooltip v-if="canManage" :text="$t('dashboard.form_card.menu.edit')">
            <NuxtLink
              :to="{ name: 'forms-slug-edit', params: { slug: form.slug } }"
              prefetch-on="interaction"
              class="flex h-9 items-center justify-center gap-1.5 rounded-lg border border-ink-200 px-2.5 text-xs font-medium text-ink-700 t-fast hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
              :aria-label="$t('dashboard.form_card.menu.edit')"
              data-testid="form-card-edit"
              @click.stop
            >
              <UIcon name="i-heroicons-pencil-square" class="h-4 w-4" />
              {{ $t('dashboard.form_card.menu.edit') }}
            </NuxtLink>
          </UTooltip>

          <ExtraMenu
            v-if="canManage"
            ref="extraMenu"
            :form="form"
            :is-main-page="true"
            portal="#home-portals"
          >
            <template #default="{ loading }">
              <UButton
                class="border border-transparent hover:border-ink-200 hover:bg-white"
                color="neutral"
                variant="ghost"
                icon="i-heroicons-ellipsis-horizontal"
                size="md"
                :aria-label="$t('dashboard.form_card.menu_aria', { title: form.title })"
                :loading="loading"
              />
            </template>
          </ExtraMenu>
        </div>
      </div>
    </template>

  </article>
</template>

<script setup>
import { useTimeoutFn } from '@vueuse/core'
import ExtraMenu from "~/components/pages/forms/show/ExtraMenu.vue"
import FormStatusBadges from "~/components/open/forms/components/FormStatusBadges.vue"
import Sparkline from "~/components/pages/home/Sparkline.vue"
import { useFormFavorite } from "~/composables/query/forms/useFormFavorite"
import { formatDateTime, formatNumber, formatNumberWithCommas } from "~/lib/utils.js"
import { showDraftPublishWarning } from "~/composables/useEmailVerificationRequired"

const props = defineProps({
  form: {
    type: Object,
    required: true,
  },
  view: {
    type: String,
    default: 'list', // 'list' | 'grid'
  },
  selectable: {
    type: Boolean,
    default: false,
  },
  selected: {
    type: Boolean,
    default: false,
  },
  selectionDisabled: { type: Boolean, default: false },
  canEdit: { type: Boolean, default: true },
  readonly: { type: Boolean, default: false },
  folderName: { type: String, default: '' },
  workspaceId: {
    type: [Number, String, null],
    default: null,
  },
  // Set while every signed document on the account is used and this form
  // collects signatures: why signing is paused, and until when.
  signingPausedHint: { type: String, default: '' },
})

defineEmits(['update:selected'])

const { locale, t } = useI18n()
const { success: successToast, error: errorToast } = useAlert()
const { data: user } = useAuth().user()
const { toggle: favoriteToggle } = useFormFavorite()
const favoriteMutation = favoriteToggle()
const submissionsRoute = computed(() => ({
  name: 'forms-slug-show-submissions',
  params: { slug: props.form.slug },
}))
const canManage = computed(() => props.canEdit && !props.readonly)
const canSelect = computed(() => props.selectable && canManage.value)

// --- Favourite (pin) ----------------------------------------------------
const isFavorite = computed(() => !!props.form?.pinned_at)
function onToggleFavorite() {
  if (!canManage.value || favoriteMutation.isPending.value) return
  const workspaceId = props.workspaceId ?? props.form?.workspace_id ?? null
  favoriteMutation.mutate(
    { id: props.form.id, workspaceId, pinnedAt: props.form?.pinned_at ?? null },
    { onError: () => errorToast(t('dashboard.favorites.error')) }
  )
}

// --- Share quick action -------------------------------------------------
const copying = ref(false)
const copied = ref(false)
const { start: resetCopied } = useTimeoutFn(() => { copied.value = false }, 2000, { immediate: false })

function onShare() {
  if (copying.value) return
  // A draft's public link resolves to "form unavailable", so copying it
  // silently would let owners share a dead link. Surface the real blocker
  // instead — for brand-new accounts that's "verify your email", not just
  // "publish" — mirroring the 3-dot menu's view-live guard.
  if (props.form.visibility === 'draft') {
    showDraftPublishWarning(user.value, 'dashboard.form_card.draft_warning')
    return
  }
  const url = props.form?.share_url
  if (!url) {
    errorToast(t('dashboard.form_row.toasts.share_link_missing'))
    return
  }
  if (!navigator.clipboard?.writeText) {
    errorToast(t('dashboard.form_card.copy_error'))
    return
  }
  copying.value = true
  navigator.clipboard.writeText(url)
    .then(() => {
      copied.value = true
      resetCopied()
      successToast(t('dashboard.form_card.copied_toast'))
    })
    .catch(() => errorToast(t('dashboard.form_card.copy_error')))
    .finally(() => { copying.value = false })
}

// --- Publish quick action (drafts) --------------------------------------
// A draft's link opens "form unavailable", so on a draft the card offers the
// step that unblocks sharing instead of a copy button that can only warn.
// It runs the card menu's own publish flow (signed-document check, blocked
// publish notices, toasts) rather than a second copy of it.
const extraMenu = ref(null)
const publishStarting = ref(false)
const offersPublish = computed(() => canManage.value && props.form.visibility === 'draft')
const publishBusy = computed(() => publishStarting.value || Boolean(extraMenu.value?.publishing))
function onPublish() {
  if (publishBusy.value || !extraMenu.value) return
  publishStarting.value = true
  Promise.resolve(extraMenu.value.publishDraft())
    .finally(() => { publishStarting.value = false })
}

// --- 7-day trend sparkline ---------------------------------------------
const trend = computed(() => (Array.isArray(props.form?.trend) ? props.form.trend : []))

const AVATAR_PALETTES = [
  ['#ecf5ff', '#1d3fa6'],
  ['#ecfdf5', '#047857'],
  ['#fff7ed', '#9a3412'],
  ['#f0f9ff', '#075985'],
]

function hashString(value) {
  const str = String(value || '')
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0
  }
  return hash
}

const formInitial = computed(() => {
  const title = (props.form?.title || '').trim()
  return title ? Array.from(title)[0].toUpperCase() : '?'
})

const avatarStyle = computed(() => {
  const seed = props.form?.id || props.form?.slug || ''
  const [backgroundColor, color] = AVATAR_PALETTES[hashString(seed) % AVATAR_PALETTES.length]
  return { backgroundColor, color }
})

const viewsCount = computed(() => Number(props.form?.views_count) || 0)
const submissionsCount = computed(() => Number(props.form?.submissions_count) || 0)
const conversionLabel = computed(() =>
  viewsCount.value > 0 && submissionsCount.value > 0
    ? `${Math.min(100, Math.round(submissionsCount.value / viewsCount.value * 100))}%`
    : ''
)

const localizedUpdatedAt = computed(() => {
  return formatDateTime(props.form?.updated_at || props.form?.last_edited_at, locale.value, {
    month: 'short',
    day: 'numeric',
  }) || props.form?.last_edited_human || ''
})

const fullUpdatedAt = computed(() =>
  formatDateTime(props.form?.updated_at || props.form?.last_edited_at, locale.value, {
    dateStyle: 'long',
    timeStyle: 'short',
  })
)
const isPublished = computed(() =>
  props.form.visibility === 'public' && !props.form.closes_at && !(props.form.max_submissions_count > 0)
)
// Live, but nobody can sign it right now: not plainly "published".
const signingPaused = computed(() => Boolean(props.signingPausedHint)
  && props.form.visibility === 'public'
  && !props.form.is_closed
  && !props.form.max_number_of_submissions_reached)

const visibilityKey = computed(() => {
  const v = props.form?.visibility
  if (v === 'public') return 'public'
  if (v === 'closed') return 'closed'
  return 'draft'
})

const sparkColor = computed(() => {
  switch (visibilityKey.value) {
    case 'public':
      return '#2563eb'
    case 'closed':
      return '#94a3b8'
    default:
      return '#f59e0b'
  }
})
</script>

<style scoped>
.formy-form-card {
  transition-property: box-shadow, border-color;
}

.formy-form-card:focus-within {
  border-color: var(--color-brand-300);
}

.form-card__link::after {
  position: absolute;
  inset: 0;
  z-index: 0;
  border-radius: 0.75rem;
  content: '';
}

.form-card__link:focus-visible {
  outline: none;
}

.form-card__link:focus-visible::after {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}
</style>
