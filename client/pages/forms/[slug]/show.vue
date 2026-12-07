<template>
  <div :dir="isRtl ? 'rtl' : 'ltr'" class="form-show-page flex flex-col">
    <!-- Teleport target for ExtraMenu's DropdownMenu, passed by element rather
         than `#id`. Reached from another page, this page can render the menu
         while the old page is still fading out, before this one is in the
         document. A selector finds nothing then: the menu's content never
         mounts, and opening it crashes the page. -->
    <div id="form-show-portals" ref="portalHost" class="z-20" />

    <!-- Loading state -->
    <div
      v-if="isLoading || !isFormFinished"
      class="px-4 pt-6 pb-4 sm:px-8 md:px-10"
    >
      <div class="mx-auto w-full max-w-6xl space-y-5">
        <USkeleton class="h-7 w-40" />
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div class="min-w-0 flex-1 space-y-2">
            <USkeleton class="h-7 w-64" />
            <div class="flex flex-wrap items-center gap-3">
              <USkeleton class="h-4 w-12" />
              <USkeleton class="h-4 w-12" />
              <USkeleton class="h-4 w-32" />
            </div>
          </div>
          <div class="flex gap-2">
            <USkeleton class="h-9 w-24" />
            <USkeleton class="h-9 w-28" />
            <USkeleton class="h-9 w-9" />
          </div>
        </div>
        <div class="flex gap-3 border-b border-ink-100/80 pb-2">
          <USkeleton class="h-8 w-24" />
          <USkeleton class="h-8 w-24" />
          <USkeleton class="h-8 w-24" />
          <USkeleton class="h-8 w-24" />
        </div>
      </div>
    </div>

    <!-- Loaded form -->
    <template v-else-if="form">
      <header class="px-4 pt-5 sm:px-8 md:px-10">
        <div class="mx-auto w-full max-w-6xl">
          <AppBreadcrumbs :items="breadcrumbs" />

          <!--
            The title takes a whole row of its own on a phone. It used to share
            one with the action cluster: `flex-1 min-w-0` beside a `shrink-0`
            sibling means the flexible item absorbs the entire shortfall rather
            than letting the line wrap, so a Hebrew form title collapsed to two
            characters and an ellipsis while the buttons kept their full width.
            `basis-full` forces the wrap. The row is shared only from `lg` up:
            between `sm` and `lg` the dashboard sidebar takes 16rem, the
            column is as narrow as a phone's, and a shared row squeezed the
            title back to a few letters per line.
          -->
          <div class="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
            <div class="min-w-0 grow basis-full lg:basis-0">
              <!--
                Clamped to two lines rather than truncated to one. On a phone a
                Hebrew form title is routinely longer than the column, and this
                heading is the "which form am I looking at" anchor for the
                whole screen — an ellipsis after three words answers that
                question badly. Two lines is enough for every seeded title and
                still bounds the header.
              -->
              <h1 class="line-clamp-2 text-2xl font-semibold text-ink-900">
                <bdi>{{ form.title }}</bdi>
              </h1>
              <div class="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-500">
                <UTooltip :text="$t('forms.show.views_count', { count: formatNumberWithCommas(form.views_count) })">
                  <div class="flex items-center gap-1">
                    <UIcon name="i-heroicons-eye" />
                    <bdi>{{ formatNumber(form.views_count) }}</bdi>
                  </div>
                </UTooltip>
                <UTooltip :text="$t('forms.show.submissions_count', { count: formatNumberWithCommas(form.submissions_count) })">
                  <div class="flex items-center gap-1">
                    <UIcon name="i-heroicons-document-text" />
                    <bdi>{{ formatNumber(form.submissions_count) }}</bdi>
                  </div>
                </UTooltip>
                <span class="whitespace-nowrap">{{ $t('forms.show.updated_at', { date: localizedUpdatedAt }) }}</span>
              </div>
            </div>

            <div class="flex shrink-0 flex-wrap items-center gap-2">
              <UButton
                v-if="form.visibility === 'draft'"
                color="neutral"
                variant="outline"
                class="hover:no-underline"
                icon="i-heroicons-eye"
                data-testid="draft-form-open"
                @click="openDraftPublishDialog('open')"
              >
                <span class="hidden sm:inline">{{ $t('forms.show.open_form') }}</span>
                <span class="sm:hidden">{{ $t('forms.show.open_form_short') }}</span>
              </UButton>
              <TrackClick
                v-else
                name="view_form_click"
                :properties="{ form_id: form.id, form_slug: form.slug }"
              >
                <UButton
                  target="_blank"
                  :to="form.share_url"
                  color="neutral"
                  variant="outline"
                  class="hover:no-underline"
                  icon="i-heroicons-arrow-top-right-on-square"
                >
                  <span class="hidden sm:inline">{{ $t('forms.show.open_form') }}</span>
                  <span class="sm:hidden">{{ $t('forms.show.open_form_short') }}</span>
                </UButton>
              </TrackClick>
              <TrackClick
                v-if="!workspace?.is_readonly"
                name="edit_form_click"
                :properties="{ form_id: form.id, form_slug: form.slug }"
              >
                <UButton
                  :color="readyToSendShowing ? 'neutral' : 'primary'"
                  :variant="readyToSendShowing ? 'outline' : 'solid'"
                  icon="i-heroicons-pencil"
                  class="hover:no-underline"
                  data-testid="form-header-edit"
                  :to="{ name: 'forms-slug-edit', params: { slug: form.slug } }"
                >
                  <span class="hidden sm:inline">{{ $t('forms.show.edit_form') }}</span>
                  <span class="sm:hidden">{{ $t('forms.show.edit_form_short') }}</span>
                </UButton>
              </TrackClick>
              <!-- Guided tour replay. Quiet on purpose: it is help, not an
                   action, so it stays out of the way of the two things people
                   actually came to this header to do. Sized like the ⋯ menu
                   beside it rather than bespoke, so the pair reads as one
                   utility cluster.

                   Shown at every width: once the first-visit offer is
                   answered, this is the only route back to the tour, and
                   hiding it would leave a phone owner none. The steps whose anchors belong to
                   the desktop layout are skipped rather than broken — measured
                   at 390px, four steps render, fit, and count themselves
                   correctly. -->
              <UButton
                color="neutral"
                variant="ghost"
                size="md"
                class="text-ink-500 hover:bg-ink-50 hover:text-ink-900 hover:no-underline"
                icon="i-heroicons-question-mark-circle"
                data-tour-replay="submissions"
                :aria-label="$t('forms.submissions.tour.replay')"
                :title="$t('forms.submissions.tour.replay')"
                @click="replayTour"
              />
              <ExtraMenu
                v-if="!workspace?.is_readonly"
                :form="form"
                :portal="portalHost || true"
                @draft-action="openDraftPublishDialog"
              />
            </div>
          </div>

          <div class="mt-3 flex flex-col gap-2 empty:hidden">
            <FormStatusBadges size="sm" :form="form" />
            <FormCleanings :form="form" />
            <FormPaymentNotice :form="form" />
          </div>

          <!-- Section navigation -->
          <nav
            ref="sectionNav"
            class="-mx-4 mt-5 overflow-x-auto px-4 sm:-mx-8 sm:px-8 md:-mx-10 md:px-10"
            :aria-label="$t('forms.show.nav.aria')"
            data-testid="form-show-tabs"
            data-tour="form-sections"
          >
            <ul class="flex items-center gap-1 border-b border-ink-100/80">
              <li
                v-for="item in navItems"
                :key="item.name"
              >
                <NuxtLink
                  :to="item.to"
                  class="form-show-tab -mb-px inline-flex items-center gap-2 border-b-2 border-transparent px-3 py-2.5 text-sm font-medium text-ink-500 t-fast hover:text-ink-800"
                  :class="{ 'form-show-tab--active border-brand-500 text-ink-900': item.active }"
                  :aria-current="item.active ? 'page' : undefined"
                  :data-testid="`form-show-tab-${item.key}`"
                >
                  <UIcon :name="item.icon" />
                  <span>{{ item.label }}</span>
                </NuxtLink>
              </li>
            </ul>
          </nav>
        </div>
      </header>

      <DraftPublishDialog
        v-model:open="draftPublishDialogOpen"
        :form="form"
        :intent="draftPublishIntent"
      />

      <div class="flex-1 px-4 pt-6 pb-8 sm:px-8 md:px-10">
        <div class="mx-auto w-full max-w-6xl">
          <!-- Trial users spend their days on a form's responses and share
               link, not the dashboard. The share page places it in its own
               narrower column. -->
          <ClientOnly v-if="route.name !== 'forms-slug-show-share'">
            <PlanTrialNotice class="mb-5" />
          </ClientOnly>
          <NuxtPage :form="form" />
        </div>
      </div>
    </template>

    <!-- Not found -->
    <div
      v-else
      class="flex flex-1 items-center justify-center px-4 py-12 sm:px-8 md:px-10"
    >
      <div class="flex max-w-md flex-col items-center justify-center gap-4 text-center">
        <h2 class="text-lg font-semibold text-ink-900">
          {{ $t('forms.show.not_found_title') }}
        </h2>
        <p class="text-sm text-ink-500">
          {{ $t('forms.show.not_found_body') }}
        </p>
        <UButton
          variant="soft"
          class="hover:no-underline"
          :icon="dashboardBackIcon"
          :to="{ name: 'home' }"
          :label="$t('forms.show.back_to_dashboard')"
        />
      </div>
    </div>
  </div>
</template>

<script setup>
import { formatDateTime, formatNumber, formatNumberWithCommas } from "~/lib/utils.js"
import AppBreadcrumbs from "~/components/dashboard/AppBreadcrumbs.vue"
import ExtraMenu from "~/components/pages/forms/show/ExtraMenu.vue"
import FormCleanings from "~/components/pages/forms/show/FormCleanings.vue"
import FormStatusBadges from "~/components/open/forms/components/FormStatusBadges.vue"
import FormPaymentNotice from "~/components/payments/FormPaymentNotice.vue"
import TrackClick from "~/components/global/TrackClick.vue"
import DraftPublishDialog from "~/components/pages/forms/show/DraftPublishDialog.vue"
import PlanTrialNotice from "~/components/dashboard/PlanTrialNotice.vue"
import { revealInStrip } from "~/lib/browser/reveal-in-strip.js"

definePageMeta({
  layout: "dashboard",
})

const { t, locale } = useI18n()

// Composables
const route = useRoute()
const workingFormStore = useWorkingFormStore()
const { detail: formDetail } = useForms()
const { isRtl } = useAppDirection()
const { dashboardCrumb, formCrumb } = useBreadcrumbs()

const slug = route.params.slug
const portalHost = ref(null)

// Get current workspace (keep the ref so `is_readonly` stays reactive when
// the active workspace changes mid-session).
const { current: workspace } = useCurrentWorkspace()

// Get form by slug using private authenticated endpoint
const { data: form, isLoading: isFormLoading, isFetched: isFormFinished } = formDetail(slug, { usePrivate: true })
// The share page's ready-to-send card owns the one primary action while the
// form is a draft; editing steps back to an outline button beside it.
const readyToSendShowing = computed(() => route.name === 'forms-slug-show-share' && form.value?.visibility === 'draft')

useOpnSeoMeta({
  title: computed(() => form.value?.title || t('forms.show.seo_title')),
})

// Combined loading state
const isLoading = computed(() => isFormLoading.value)

const dashboardBackIcon = computed(() => (isRtl.value ? 'i-heroicons-arrow-right' : 'i-heroicons-arrow-left'))

const localizedUpdatedAt = computed(() => {
  return formatDateTime(form.value?.updated_at || form.value?.last_edited_at, locale.value, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }) || form.value?.last_edited_human || ''
})

const navItems = computed(() => {
  if (!form.value) return []
  const slugParam = { slug: form.value.slug }
  const items = [
    {
      key: 'submissions',
      name: 'forms-slug-show-submissions',
      label: t('forms.show.nav.submissions'),
      icon: 'i-heroicons-document-text',
      to: { name: 'forms-slug-show-submissions', params: slugParam },
    },
  ]
  // Formy batch fill: next to the responses it creates. Offered on a form it
  // can fill, and on one that still has a list after it stopped being able
  // to, so the owner can read why. Never to a read-only member, who cannot
  // create responses; on Free the tab explains the plan instead.
  const batchFill = form.value.batch_fill
  if (!workspace.value?.is_readonly && batchFill?.enabled !== false && (batchFill?.eligible || batchFill?.has_list)) {
    items.push({
      key: 'batch_fill',
      name: 'forms-slug-show-batch-fill',
      label: t('forms.show.nav.batch_fill'),
      icon: 'i-heroicons-queue-list',
      to: { name: 'forms-slug-show-batch-fill', params: slugParam },
    })
  }
  items.push(
    // Per-question aggregation of the owner's own answers. Free on every tier
    // and listed next to the raw responses because that is the pair a user
    // came for; the paid Analytics tab below is about the form, not the
    // answers. The page existed but nothing linked to it, so nobody — paying
    // customers included — could reach it.
    {
      key: 'summary',
      name: 'forms-slug-show-summary',
      label: t('forms.show.nav.summary'),
      icon: 'i-heroicons-chart-pie',
      to: { name: 'forms-slug-show-summary', params: slugParam },
    },
  )
  if (!workspace.value?.is_readonly) {
    items.push({
      key: 'integrations',
      name: 'forms-slug-show-integrations',
      label: t('forms.show.nav.integrations'),
      icon: 'i-heroicons-puzzle-piece',
      to: { name: 'forms-slug-show-integrations', params: slugParam },
    })
  }
  items.push(
    {
      key: 'analytics',
      name: 'forms-slug-show-stats',
      label: t('forms.show.nav.analytics'),
      icon: 'i-heroicons-chart-bar',
      to: { name: 'forms-slug-show-stats', params: slugParam },
    },
    {
      key: 'share',
      name: 'forms-slug-show-share',
      label: t('forms.show.nav.share'),
      icon: 'i-heroicons-share',
      to: { name: 'forms-slug-show-share', params: slugParam },
    },
  )
  return items.map((item) => ({
    ...item,
    active: route.name === item.name,
  }))
})

/**
 * הטפסים שלי › ניהול הטופס ״שם הטופס״ › סיכום
 *
 * The middle crumb links to the form's default view rather than to a separate
 * overview screen: `/forms/{slug}/show` redirects to the submissions tab, so
 * "the form" and "its first tab" are the same destination. The leaf is
 * whichever tab is open, taken from the same `navItems` that render the tab
 * strip so the two can never disagree.
 *
 * On the submissions tab that leaf is dropped, because there it would name the
 * destination the form crumb already points at — inventing a level above the
 * page and leaving the form's own crumb as a link back to where the reader is
 * standing. The trail ends on the form instead ("הטפסים שלי › ניהול הטופס ״X״"),
 * which is the truth: the responses tab *is* the form's management screen.
 */
const breadcrumbs = computed(() => {
  if (!form.value) return []
  const hubCrumb = formCrumb(form.value)
  const trail = [dashboardCrumb(), hubCrumb]
  const activeItem = navItems.value.find((item) => item.active)
  if (activeItem && activeItem.name !== hubCrumb.to?.name) {
    trail.push({ key: activeItem.key, label: activeItem.label })
  }
  return trail
})

// Update working form store when form changes
watch(
  () => form.value,
  (newForm) => {
    workingFormStore.reset()
    if (newForm) {
      workingFormStore.set(useForm(newForm))
    }
  },
  { immediate: true },
)

/**
 * On a phone the six tabs are wider than the screen and the strip scrolls
 * sideways. Opened on Analytics or Share (from the ⋯ menu, a link or a
 * reload), the selected tab sat past the edge, so nothing on screen said
 * which section was open. Bring it into the strip's view; only the strip
 * scrolls, never the page.
 */
const sectionNav = ref(null)
const revealActiveTab = () => revealInStrip(sectionNav.value, sectionNav.value?.querySelector('[aria-current="page"]'))
watch(
  () => [route.name, navItems.value.length],
  () => nextTick(revealActiveTab),
  { flush: 'post' },
)
onMounted(() => nextTick(revealActiveTab))

const draftPublishDialogOpen = ref(false)
const draftPublishIntent = ref('open')

function openDraftPublishDialog(intent = 'open') {
  draftPublishIntent.value = intent
  draftPublishDialogOpen.value = true
}

/**
 * Replay the guided tour of the form's results screen.
 *
 * The tour narrates the responses tab, and the header this button lives in is
 * shared by all four tabs — so a replay from Analytics has to move there first
 * or it would find nothing to point at and silently do nothing. `prepare` runs
 * before any anchor is measured, which is exactly the window for that; the
 * `waitForAnchors` pass then holds until the responses table has actually
 * painted, so there is no timing guess to get wrong.
 */
const { startTour: startSubmissionsTour } = useSubmissionsTour()

const replayTour = () =>
  startSubmissionsTour({
    waitForAnchors: true,
    prepare: async () => {
      if (route.name === 'forms-slug-show-submissions') return
      await navigateTo({ name: 'forms-slug-show-submissions', params: { slug } })
    },
  })
</script>

<style scoped>
.form-show-tab {
  white-space: nowrap;
}
</style>
