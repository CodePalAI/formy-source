<template>
  <!--
    LandingTemplateShelf — the live public catalog on the homepage. The server
    renders the first cards of every chip into the page (SEO and no layout
    shift); chips only switch which of those cards show. Counts and the total
    are the catalog's own, never a typed number. Each card has two actions:
    try the form in a demo preview, or start from it with
    `ref=home_templates_<slug>`.
  -->
  <section
    id="templates"
    ref="root"
    aria-labelledby="home-templates-heading"
    class="lts scroll-mt-24 bg-white px-5 py-14 sm:px-6 sm:py-16 lg:px-10 lg:py-20"
  >
    <div class="mx-auto max-w-7xl">
      <div class="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between lg:gap-10">
        <div class="max-w-2xl">
          <h2
            id="home-templates-heading"
            class="text-balance text-2xl font-bold text-ink-950 sm:text-3xl lg:text-4xl"
          >
            <template v-if="totalLabel">
              <span class="tabular-nums">{{ totalLabel }}</span> טפסים מוכנים, בעברית
            </template>
            <template v-else>
              טפסים מוכנים, בעברית
            </template>
          </h2>
          <p class="mt-3 text-pretty text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            פותחים תבנית ומנסים למלא אותה כאן, בלי להירשם. מתאימה? מתחילים ממנה ומשנים מה שצריך.
          </p>
        </div>
        <NuxtLink
          :to="allTemplatesTo"
          data-ref="home_templates_all"
          data-testid="home-templates-all"
          class="lts-all hidden lg:inline-flex"
        >
          {{ allTemplatesLabel }}
          <LandingIcon name="arrowLeft" class="h-4 w-4 shrink-0" />
        </NuxtLink>
      </div>

      <template v-if="shelf">
        <div
          role="group"
          aria-label="סינון תבניות לפי נושא"
          class="mt-7 flex flex-wrap gap-2"
        >
          <button
            v-for="group in shelf.shelves"
            :key="group.key"
            type="button"
            class="lts-chip"
            :aria-pressed="active === group.key ? 'true' : 'false'"
            :data-testid="`home-templates-chip-${group.key}`"
            @click="active = group.key"
          >
            {{ group.label }}
            <span class="lts-chip-count tabular-nums">{{ group.count }}</span>
          </button>
        </div>
        <p
          class="sr-only"
          role="status"
          aria-atomic="true"
        >
          {{ announcement }}
        </p>

        <ul
          class="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 lg:gap-4"
          data-testid="home-templates-cards"
        >
          <li
            v-for="(item, index) in cards"
            :key="item.slug"
            class="flex min-w-0"
            :class="{ 'max-sm:hidden': index >= MOBILE_CARD_LIMIT }"
          >
            <TemplateGalleryCard
              class="w-full"
              :template="item"
              heading-level="h3"
              :use-to="startTarget(item.slug)"
              use-label="שימוש בתבנית"
              @preview="openPreview"
            />
          </li>
        </ul>
      </template>

      <div
        v-else-if="status === 'pending'"
        class="mt-7"
        role="status"
      >
        <span class="sr-only">טוען תבניות</span>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 lg:gap-4" aria-hidden="true">
          <div
            v-for="n in 3"
            :key="n"
            class="h-40 animate-pulse rounded-xl border border-ink-100 bg-ink-50 motion-reduce:animate-none"
          />
        </div>
      </div>

      <p
        v-else
        class="mt-7 rounded-xl border border-ink-200 bg-surface-muted px-5 py-6 text-base leading-7 text-ink-700"
        data-testid="home-templates-fallback"
      >
        כל התבניות מחכות בגלריה, עם חיפוש וסינון לפי תחום.
      </p>

      <NuxtLink
        :to="allTemplatesTo"
        data-ref="home_templates_all"
        class="lts-all mt-6 inline-flex lg:hidden"
      >
        {{ allTemplatesLabel }}
        <LandingIcon name="arrowLeft" class="h-4 w-4 shrink-0" />
      </NuxtLink>
    </div>

    <NuxtErrorBoundary v-if="selected">
      <TemplateGalleryPreview
        v-model:open="previewOpen"
        :template="selected"
        :use-to="startTarget(selected.slug)"
        @closed="restorePreviewFocus"
      />
    </NuxtErrorBoundary>
  </section>
</template>

<script setup>
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import TemplateGalleryCard from '~/components/pages/templates/TemplateGalleryCard.vue'
import { templateStartTarget } from '~/lib/landing/template-start.js'
import { templateCountPhrase } from '~/lib/templates/template-count.js'

const TemplateGalleryPreview = defineAsyncComponent(() => import('~/components/pages/templates/TemplateGalleryPreview.vue'))

const props = defineProps({
  /** `buildHomeTemplateShelf()` output, server-rendered; null until loaded. */
  shelf: { type: Object, default: null },
  /** The shelf request's status, for the client-navigation loading state. */
  status: { type: String, default: 'idle' },
  selfHosted: { type: Boolean, default: false },
})

const emit = defineEmits(['load'])

const MOBILE_CARD_LIMIT = 4

const { isAuthenticated, isLocalActorMode } = useCurrentActor()
const signedIn = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })

const root = ref(null)
const active = ref('all')
const selected = shallowRef(null)
const previewOpen = ref(false)
const previewTrigger = shallowRef(null)

const total = computed(() => props.shelf?.total || null)
const totalLabel = computed(() => templateCountPhrase(total.value))
const activeShelf = computed(() => (
  props.shelf?.shelves?.find(group => group.key === active.value) || props.shelf?.shelves?.[0] || null
))
const cards = computed(() => (activeShelf.value?.slugs || [])
  .map(slug => props.shelf.items?.[slug])
  .filter(Boolean))
const announcement = computed(() => (
  activeShelf.value && active.value !== 'all'
    ? `${activeShelf.value.label}: ${activeShelf.value.count} תבניות`
    : ''
))

const allTemplatesTo = { name: 'templates', state: { ref: 'home_templates_all' } }
const allTemplatesLabel = 'לכל הטפסים המוכנים'

const startTarget = slug => templateStartTarget(slug, {
  surface: 'templates',
  signedIn: signedIn.value,
  selfHosted: props.selfHosted,
})

watch(() => props.shelf, () => {
  if (!props.shelf?.shelves?.some(group => group.key === active.value)) active.value = 'all'
})

function openPreview(template, trigger) {
  previewTrigger.value = trigger
  selected.value = template
  previewOpen.value = true
}

function restorePreviewFocus() {
  if (previewOpen.value) return
  const target = previewTrigger.value?.isConnected
    ? previewTrigger.value
    : root.value?.querySelector('[aria-pressed="true"]')
  target?.focus({ preventScroll: true })
}

// A client-side visit has no server-rendered shelf. Fetch it only when the
// section comes near the viewport, because the catalog pulls the large Hebrew
// template content in with it.
let observer = null
onMounted(() => {
  if (props.shelf || props.status === 'pending') return
  if (typeof IntersectionObserver === 'undefined' || !root.value) {
    emit('load')
    return
  }
  observer = new IntersectionObserver((entries) => {
    if (!entries.some(entry => entry.isIntersecting)) return
    observer?.disconnect()
    observer = null
    emit('load')
  }, { rootMargin: '600px 0px' })
  observer.observe(root.value)
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<style scoped>
.lts-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 2.75rem;
  padding: 0.5rem 1rem;
  border-radius: 999px;
  border: 1px solid var(--color-ink-200);
  background: white;
  color: var(--color-ink-700);
  font-size: 0.9375rem;
  font-weight: 500;
  transition:
    border-color var(--dur-fast) var(--ease-out),
    background-color var(--dur-fast) var(--ease-out),
    color var(--dur-fast) var(--ease-out);
}

.lts-chip:hover {
  border-color: var(--color-ink-300);
  color: var(--color-ink-900);
}

.lts-chip:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

.lts-chip[aria-pressed='true'] {
  border-color: var(--color-ink-900);
  background: var(--color-ink-900);
  color: white;
}

.lts-chip-count {
  font-size: 0.8125rem;
  color: var(--color-ink-500);
}

.lts-chip[aria-pressed='true'] .lts-chip-count {
  color: rgb(255 255 255 / 0.75);
}

.lts-all {
  min-height: 2.75rem;
  align-items: center;
  gap: 0.4rem;
  flex-shrink: 0;
  border-radius: 0.375rem;
  padding-inline: 0.25rem;
  color: var(--color-brand-700);
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 4px;
}

.lts-all:hover {
  color: var(--color-brand-800);
}

.lts-all:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

@media (prefers-reduced-motion: reduce) {
  .lts-chip {
    transition: none;
  }
}
</style>
