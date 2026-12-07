<template>
  <ul
    ref="rootRef"
    :class="listClass"
  >
    <li
      v-for="group in groups"
      :key="group.id"
      class="relative"
      @focusout="onGroupFocusOut($event, group.id)"
    >
      <button
        :id="triggerId(group.id)"
        :ref="(element) => setTrigger(group.id, element)"
        type="button"
        :class="triggerClass"
        :aria-expanded="openGroup === group.id ? 'true' : 'false'"
        :aria-controls="panelId(group.id)"
        :data-site-nav-trigger="group.id"
        @click="toggle(group.id)"
      >
        {{ group.title }}
        <LandingIcon
          name="chevron"
          class="h-3 w-3 shrink-0 text-ink-400 transition-transform duration-200"
          :class="openGroup === group.id ? '-rotate-180' : ''"
          stroke-width="2.4"
        />
      </button>
      <div
        v-show="openGroup === group.id"
        :id="panelId(group.id)"
        class="absolute top-full z-50 mt-2 w-80 rounded-xl border border-ink-100 bg-white p-2 text-start shadow-pop"
        :class="panelAlign === 'end' ? 'end-0' : 'start-0'"
      >
        <ul :aria-labelledby="triggerId(group.id)">
          <li
            v-for="link in group.links"
            :key="link.to"
          >
            <NuxtLink
              :to="link.to"
              class="block rounded-lg px-3 py-2 hover:bg-ink-50 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              @click="close()"
            >
              <span class="block text-sm font-semibold text-ink-900">{{ link.label }}</span>{{ ' ' }}<span class="mt-0.5 block text-xs font-normal leading-5 text-ink-500">{{ link.description }}</span>
            </NuxtLink>
          </li>
        </ul>
      </div>
    </li>
    <slot />
  </ul>
</template>

<script setup>
// The desktop half of the site menu (data/site-navigation.js): one button per
// group, each opening its own panel of links. It follows the WAI-ARIA
// disclosure navigation pattern, not the `menu` role, because these are links
// to pages: a button with aria-expanded and aria-controls, Tab moves through
// the links, Escape closes the panel and returns focus to its button, and the
// panel closes when focus or a click leaves it. The panels are v-show, not
// v-if, so every link is in the server-rendered HTML.
//
// Only utility classes: components/landing/* get their styles inlined into the
// SSR <head>, this file does not, and the home page renders it above the fold.
import { ref, watch } from 'vue'
import { useEventListener } from '@vueuse/core'
import { useRoute } from '#imports'
import LandingIcon from '~/components/landing/LandingIcon.vue'
import { SITE_NAV_GROUPS } from '~/data/site-navigation.js'

const props = defineProps({
  // Classes for each group's button, so it matches the header it sits in.
  triggerClass: { type: [String, Array, Object], default: '' },
  // The list's own layout. The home page hides it below `lg` from here, so
  // the display utility is the caller's, never fixed in this file.
  listClass: { type: [String, Array, Object], default: 'flex items-center gap-x-1' },
  // Public Navbar menus sit near the inline end; open their panels inward.
  panelAlign: { type: String, default: 'start', validator: value => ['start', 'end'].includes(value) },
  // Keeps the ids unique if two menus ever render on one page.
  idPrefix: { type: String, default: 'site-nav' },
})

const groups = SITE_NAV_GROUPS
const rootRef = ref(null)
const openGroup = ref(null)
const triggers = new Map()

const triggerId = (id) => `${props.idPrefix}-${id}-button`
const panelId = (id) => `${props.idPrefix}-${id}-panel`

function setTrigger(id, element) {
  if (element) triggers.set(id, element)
  else triggers.delete(id)
}

function toggle(id) {
  openGroup.value = openGroup.value === id ? null : id
}

function close() {
  openGroup.value = null
}

function onGroupFocusOut(event, id) {
  if (openGroup.value !== id) return
  const next = event.relatedTarget
  if (next && event.currentTarget.contains(next)) return
  close()
}

useEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !openGroup.value) return
  const trigger = triggers.get(openGroup.value)
  const hadFocus = rootRef.value?.contains(document.activeElement)
  close()
  if (hadFocus) trigger?.focus()
})

// A press anywhere but the open group's own item closes it: elsewhere on the
// page, on another group's button (whose click then opens that group), and
// on an item the caller slotted in, such as the home page's "#pricing" link,
// which changes no route. Safari and Firefox on macOS give a clicked button
// no focus, so `focusout` alone would leave the panel open over the section
// that link scrolls to.
useEventListener('pointerdown', (event) => {
  if (!openGroup.value) return
  const openItem = triggers.get(openGroup.value)?.closest('li')
  if (!openItem?.contains(event.target)) close()
})

const route = useRoute()
watch(() => route.path, close)

defineExpose({ close })
</script>
