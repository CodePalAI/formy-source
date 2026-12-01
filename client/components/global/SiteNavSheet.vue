<template>
  <div
    ref="rootRef"
    @focusout="onFocusOut"
  >
    <button
      ref="buttonRef"
      type="button"
      :class="buttonClass"
      :aria-expanded="open ? 'true' : 'false'"
      :aria-controls="panelId"
      data-site-nav-sheet-toggle
      @click="open = !open"
    >
      <LandingIcon
        :name="open ? 'close' : 'menu'"
        class="shrink-0"
        :class="iconClass"
        stroke-width="1.9"
      />
      <span :class="showLabel ? '' : 'sr-only'">{{ label }}</span>
    </button>
    <div
      v-show="open"
      :id="panelId"
      class="absolute inset-x-0 top-full z-50 max-h-[calc(100dvh-7rem)] overflow-y-auto overscroll-contain border-y border-ink-100 bg-white text-start shadow-pop"
    >
      <div class="mx-auto grid w-full max-w-7xl gap-x-6 gap-y-5 px-4 py-5 sm:grid-cols-3 sm:px-6">
        <div
          v-for="group in groups"
          :key="group.id"
        >
          <p
            :id="headingId(group.id)"
            class="px-2 text-xs font-semibold text-ink-500"
          >
            {{ group.title }}
          </p>
          <ul
            class="mt-1 grid grid-cols-2 gap-x-2 sm:grid-cols-1"
            :aria-labelledby="headingId(group.id)"
          >
            <li
              v-for="link in group.links"
              :key="link.to"
            >
              <NuxtLink
                :to="link.to"
                class="flex min-h-11 items-center rounded-lg px-2 text-[15px] font-medium leading-5 text-ink-800 hover:bg-ink-50 hover:text-ink-950 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                @click="close()"
              >
                {{ link.label }}
              </NuxtLink>
            </li>
          </ul>
        </div>
        <ul
          v-if="extraLinks.length"
          class="flex flex-wrap gap-2 border-t border-ink-100 pt-4 sm:col-span-3"
        >
          <li
            v-for="link in extraLinks"
            :key="link.label"
          >
            <NuxtLink
              v-if="link.to"
              :to="link.to"
              :class="extraLinkClass"
              @click="close()"
            >
              {{ link.label }}
            </NuxtLink>
            <a
              v-else
              :href="link.href"
              :class="extraLinkClass"
              @click="close()"
            >{{ link.label }}</a>
          </li>
        </ul>
      </div>
    </div>
  </div>
</template>

<script setup>
// The narrow-screen half of the site menu (data/site-navigation.js): one
// button that opens every group at once, below the header it sits in (the
// nearest positioned ancestor: both headers are sticky). Like the desktop
// menu, the sheet is v-show, so its links are in the server-rendered HTML, and
// it is a disclosure: aria-expanded on the button, Escape closes it and
// returns focus to the button, and it closes when a link is followed, when the
// route changes, or when focus or a click leaves it.
//
// Only utility classes, for the reason SiteNavMenu.vue gives.
import { ref, watch } from 'vue'
import { useEventListener } from '@vueuse/core'
import { useRoute } from '#imports'
import LandingIcon from '~/components/landing/LandingIcon.vue'
import { SITE_NAV_GROUPS } from '~/data/site-navigation.js'

const props = defineProps({
  label: { type: String, default: 'תפריט' },
  // The home page shows the icon alone; the Navbar's link row shows the word.
  showLabel: { type: Boolean, default: false },
  buttonClass: {
    type: [String, Array, Object],
    default: 'inline-flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-full border border-ink-200 bg-white px-2.5 text-sm font-medium text-ink-700 hover:border-ink-300 hover:text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2',
  },
  iconClass: { type: String, default: 'h-5 w-5' },
  // Links after the groups: { to, label } for a page, { href, label } for an
  // anchor on the same page (the home page's pricing and contact sections).
  extraLinks: { type: Array, default: () => [] },
  idPrefix: { type: String, default: 'site-nav-sheet' },
})

const groups = SITE_NAV_GROUPS
const rootRef = ref(null)
const buttonRef = ref(null)
const open = ref(false)

const panelId = `${props.idPrefix}-panel`
const headingId = (id) => `${props.idPrefix}-${id}-heading`
const extraLinkClass = 'inline-flex min-h-11 items-center rounded-full border border-ink-200 px-4 text-sm font-semibold text-ink-800 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500'

function close() {
  open.value = false
}

function onFocusOut(event) {
  if (!open.value) return
  const next = event.relatedTarget
  if (!next || rootRef.value?.contains(next)) return
  close()
}

useEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !open.value) return
  close()
  buttonRef.value?.focus()
})

useEventListener('pointerdown', (event) => {
  if (open.value && !rootRef.value?.contains(event.target)) close()
})

const route = useRoute()
watch(() => route.path, close)

defineExpose({ close })
</script>
