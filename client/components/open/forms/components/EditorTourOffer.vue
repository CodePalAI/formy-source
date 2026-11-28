<template>
  <TourOffer
    :show="show"
    i18n-prefix="editor.tour.offer"
    test-id="editor-tour-offer"
    @start="emit('start')"
    @dismiss="emit('dismiss')"
  />
</template>

<script setup>
/**
 * The builder's one short tour, offered on a first visit (see TourOffer).
 * The help menu replays it later.
 */
import TourOffer from '~/components/onboarding/TourOffer.vue'

defineProps({
  show: { type: Boolean, default: false },
})

const emit = defineEmits(['start', 'dismiss'])
</script>
