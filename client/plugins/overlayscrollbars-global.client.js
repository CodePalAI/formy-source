import { h, mergeProps, ref } from 'vue'
import { useFeatureFlag } from '~/composables/useFeatureFlag.js'
import { shouldLoadOverlayScrollbars } from '~/lib/forms/overlay-scrollbars-gate.js'

const scrollbarOptions = {
  overflow: { x: 'hidden', y: 'scroll' },
  scrollbars: {
    theme: 'os-theme-dark',
    visibility: 'auto',
    autoHide: 'never',
    autoHideDelay: 800,
    autoHideSuspend: true,
  },
}

function createNativeScrollComponent() {
  return {
    name: 'OverlayScrollbarsComponent',
    inheritAttrs: false,
    setup(_, { attrs, slots, expose }) {
      const root = ref(null)
      expose({
        osInstance: () => null,
        getElement: () => root.value,
      })

      return () => {
        const { options: ignoredOptions, defer: ignoredDefer, ...elementAttrs } = attrs
        void ignoredOptions
        void ignoredDefer
        return h('div', mergeProps(elementAttrs, { ref: root }), slots.default?.())
      }
    },
  }
}

function createOverlayComponent(OverlayScrollbarsComponent) {
  return {
    name: 'OverlayScrollbarsComponent',
    inheritAttrs: false,
    setup(_, { attrs, slots, expose }) {
      const inner = ref(null)
      expose({
        osInstance: () => inner.value?.osInstance(),
        getElement: () => inner.value?.getElement(),
      })

      return () => h(OverlayScrollbarsComponent, mergeProps(attrs, {
        options: { ...scrollbarOptions, ...attrs.options },
        ref: inner,
      }), slots)
    },
  }
}

export default defineNuxtPlugin(async (nuxtApp) => {
  let component = createNativeScrollComponent()

  if (shouldLoadOverlayScrollbars(useFeatureFlag('upstream_v2.overlay_scrollbars', false))) {
    // A browser that cannot fetch the library keeps native scrolling. A
    // plugin that throws here would stop the app from starting at all.
    await import('overlayscrollbars/overlayscrollbars.css')
      .then(() => import('overlayscrollbars-vue'))
      .then(({ OverlayScrollbarsComponent }) => {
        component = createOverlayComponent(OverlayScrollbarsComponent)
      })
      .catch((error) => {
        console.warn('[overlayscrollbars] Kept native scrolling: the library did not load.', error)
      })
  }

  nuxtApp.vueApp.component('OverlayScrollbarsComponent', component)
})