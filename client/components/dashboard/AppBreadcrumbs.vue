<template>
  <nav
    v-if="items.length > 1"
    :aria-label="$t('breadcrumbs.aria_label')"
    class="text-sm"
    :class="{ 'mb-4': spaced }"
    data-testid="app-breadcrumbs"
  >
    <!--
      Phones get one target, not a trail.

      A four-level trail wraps to three lines on a 360px screen and every crumb
      becomes a small tap target sitting next to another small tap target. The
      thing a person actually wants on a phone is "get me back out of here", so
      that is the only thing offered: a full-width-ish link to the parent,
      spelled out ("חזרה לניהול הטופס ״X״") rather than a bare chevron.
    -->
    <NuxtLink
      v-if="mobileParent"
      :to="mobileParent.to"
      class="inline-flex max-w-full items-center gap-1.5 rounded-lg py-1 font-medium text-ink-500 t-fast hover:text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60 sm:hidden"
      data-testid="app-breadcrumbs-mobile"
    >
      <UIcon
        name="i-heroicons-arrow-left"
        class="h-4 w-4 shrink-0 rtl:rotate-180"
        aria-hidden="true"
      />
      <span class="truncate">{{ $t('breadcrumbs.back_to', { label: backLabel(mobileParent.label) }) }}</span>
    </NuxtLink>

    <ol
      class="hidden flex-wrap items-center gap-x-1.5 gap-y-1 sm:flex"
      data-testid="app-breadcrumbs-trail"
    >
      <li
        v-for="(item, index) in items"
        :key="item.key || index"
        class="flex min-w-0 items-center gap-x-1.5"
      >
        <NuxtLink
          v-if="isLink(item, index)"
          :to="item.to"
          class="inline-flex min-w-0 items-center gap-1.5 rounded-md py-0.5 text-ink-500 t-fast hover:text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
          :title="item.label"
        >
          <UIcon
            v-if="item.icon"
            :name="item.icon"
            class="h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <!--
            `dir="auto"` because a workspace can hold Hebrew and English form
            names side by side, and a Latin title inside an RTL line otherwise
            drags its punctuation to the wrong end.
          -->
          <span
            class="max-w-[14rem] truncate"
            dir="auto"
          >{{ item.label }}</span>
        </NuxtLink>
        <span
          v-else
          class="inline-flex min-w-0 items-center gap-1.5 rounded-md py-0.5"
          :class="index === lastIndex ? 'font-semibold text-ink-900' : 'text-ink-500'"
          :aria-current="index === lastIndex ? 'page' : undefined"
          :title="item.label"
        >
          <UIcon
            v-if="item.icon"
            :name="item.icon"
            class="h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <span
            class="max-w-[18rem] truncate"
            dir="auto"
          >{{ item.label }}</span>
        </span>

        <UIcon
          v-if="index !== lastIndex"
          name="i-heroicons-chevron-right-20-solid"
          class="h-4 w-4 shrink-0 text-ink-300 rtl:rotate-180"
          aria-hidden="true"
        />
      </li>
    </ol>
  </nav>
</template>

<script setup>
/**
 * The dashboard breadcrumb trail.
 *
 * Rendered by each dashboard page (see `composables/useBreadcrumbs.js` for why
 * it is not in the layout). Items are `{ label, to?, icon?, key? }`; the last
 * one is the current page and is never a link, even if it carries a `to` — the
 * caller should not have to know its own position in the trail.
 *
 * The same rule holds for any crumb whose route resolves to the page already
 * open. Crumbs are built from shared helpers that always carry their canonical
 * target, so an ancestor can legitimately point at the open page (a form's hub
 * crumb targets `/forms/{slug}/show/submissions`, which *is* the responses
 * tab). Rendered as a link it looks live — pointer, hover colour — and does
 * nothing when clicked, which reads as a broken trail rather than as "you are
 * already here".
 *
 * A single-item trail renders nothing: on the dashboard root the trail would
 * only repeat the page's own title.
 */
const props = defineProps({
  items: {
    type: Array,
    default: () => [],
  },
  /**
   * Owns the gap to the page title. A boolean rather than a pass-through class
   * because Tailwind resolves two competing `mb-*` utilities by stylesheet
   * order, not by which one the caller wrote last — an override would be a
   * coin flip.
   */
  spaced: {
    type: Boolean,
    default: true,
  },
})

/**
 * The parent's name after the Hebrew "ל". A definite name with "שלי" drops
 * its article ("חזרה לטפסים שלי", never "להטפסים"); other names keep their
 * ה, which may be the word's own ("חזרה להגדרות").
 */
function backLabel(label) {
  const text = String(label ?? '')
  return /^ה[\u05D0-\u05EA]+\s+שלי$/.test(text) ? text.slice(1) : text
}

const route = useRoute()
const router = useRouter()

const lastIndex = computed(() => props.items.length - 1)

/** Trailing slashes are a routing detail, not a difference in destination. */
const normalizePath = (path) =>
  typeof path === 'string' && path.length > 1 ? path.replace(/\/+$/, '') : path

/**
 * Does this crumb point at the page the reader is already on?
 *
 * Compared by path rather than by full path: a crumb is about *which screen*,
 * and query state (a filter, a page number) does not make the responses tab a
 * different place. Resolution is guarded because a crumb may name a route that
 * a given build does not register — an unresolvable target is simply not the
 * current page.
 */
const isCurrentPage = (item) => {
  if (!item?.to) return false
  try {
    const resolved = router?.resolve?.(item.to)
    if (!resolved?.path) return false
    return normalizePath(resolved.path) === normalizePath(route.path)
  } catch {
    return false
  }
}

const isLink = (item, index) =>
  Boolean(item.to) && index !== lastIndex.value && !isCurrentPage(item)

/**
 * The nearest ancestor that can actually be navigated to. Usually the crumb
 * directly above the current page, but a purely structural crumb (a grouping
 * label with no route of its own) is skipped rather than rendered as dead text,
 * and so is one that resolves back to the open page — on a phone this is the
 * only way out of the screen, so it has to lead somewhere.
 */
const mobileParent = computed(() => {
  for (let index = lastIndex.value - 1; index >= 0; index -= 1) {
    const item = props.items[index]
    if (item?.to && !isCurrentPage(item)) return item
  }
  return null
})
</script>
