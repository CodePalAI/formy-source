<template>
  <span
    v-if="country"
    class="flag"
    :class="[`f-${file}`, `${sizeName}-flag`]"
    :style="{ backgroundImage: `url(${src})` }"
  />
</template>

<script setup>
import { countryFlagFile, countryFlagPath } from '~/lib/forms/country-flag.js'

// Replaces vue-country-flag-next's <country-flag> for the props Formy passes:
// the same element and classes, and the package's CSS below rule for rule.
// Only the image source changed (see lib/forms/country-flag.js).
const props = defineProps({
  country: { type: String, required: true },
  size: {
    type: String,
    default: 'normal',
    validator: (value) => ['small', 'normal', 'big'].includes(value)
  }
})

const publicAssetUrl = usePublicAssetUrl()
const file = computed(() => countryFlagFile(props.country))
const src = computed(() => publicAssetUrl(countryFlagPath(props.country)))
const sizeName = computed(() => (['small', 'big'].includes(props.size) ? props.size : 'normal'))
</script>

<style scoped>
/* The package's values, unchanged. It draws the flag at 52x39 and scales it
   down; the negative margins pull the layout box in to about the scaled size,
   and the radii are pre-scale (10px at 0.5 shows as 5px). The `.rounded` rules
   apply to Tailwind's `rounded` class, which callers pass. Unlayered, as the
   package's injected styles were: they still beat Tailwind utilities, and an
   important utility (`-mt-[9px]!`, `rounded-lg!`) still beats them. */
.flag {
  width: 52px;
  height: 39px;
  display: inline-block;
}

.small-flag {
  margin: -0.9em -1.2em -0.9em -1.2em;
  transform: scale(0.25);
}

.normal-flag {
  margin: 0em -0.9em -0.6em -0.7em;
  transform: scale(0.5);
}

.big-flag {
  margin: 0;
}

.small-flag.rounded {
  border-radius: 15px;
}

.normal-flag.rounded {
  border-radius: 10px;
}

.big-flag.rounded {
  border-radius: 8px;
}
</style>
