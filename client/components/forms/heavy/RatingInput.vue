<template>
  <input-wrapper v-bind="inputWrapperProps">
    <template #label>
      <slot name="label" />
    </template>

    <!--
      A `slider` is a leaf role: it must not contain focusable descendants, and
      each star here is separately focusable and labelled. axe reports the
      combination as `nested-interactive`. Picking one of N labelled options is
      a radiogroup, which is allowed to own focusable children, so the stars
      become radios and keep their roving tabindex.
    -->
    <div
      class="stars-outer flex flex-nowrap items-center"
      :id="inputId"
      role="radiogroup"
      :aria-label="fieldAriaLabel($t('forms.ratingInput.group_aria', { value: compVal, max: starsCount }))"
      :aria-required="ariaRequired"
      :aria-invalid="ariaInvalid"
      :aria-describedby="ariaDescribedBy"
    >
      <div
        v-for="i in starsCount"
        :key="i"
        :class="ui.star({
          disabled: disabled,
          isActive: i <= compVal,
          isHover: i > compVal && i <= hoverRating,
          class: props.ui?.slots?.star
        })"
        role="radio"
        :aria-disabled="disabled ? 'true' : undefined"
        :aria-checked="i === compVal"
        :tabindex="getStarTabIndex(i)"
        :aria-label="$t('forms.ratingInput.star_aria', { value: i })"
        @click="setRating(i)"
        @mouseenter="onMouseHover(i)"
        @mouseleave="hoverRating = -1"
        @keydown="handleKeydown($event, i)"
      >
        <!--
          A chosen star is solid and every other star an outline, so the
          choice shows in the shape as well as the colour. Forced colors give
          every star the same colour.
        -->
        <Icon
          :name="i <= compVal ? 'heroicons:star-solid' : 'heroicons:star'"
          :class="ui.icon({ class: props.ui?.slots?.icon })"
        />
      </div>
    </div>

    <template #help>
      <slot name="help" />
    </template>
    <template #error>
      <slot name="error" />
    </template>
  </input-wrapper>
</template>

<script>
import { inputProps, useFormInput } from "../useFormInput.js"
import { ratingInputTheme } from "~/lib/forms/themes/rating-input.theme.js"
import { AUTO_ADVANCE_FEEDBACK_MS } from "~/lib/forms/focused-auto-next.js"
import { getChoiceNavigationIndex } from '~/lib/forms/choice-navigation.js'

export default {
  name: "RatingInput",
  components: {},

  props: {
    ...inputProps,
    numberOfStars: { type: Number, default: 5 },
  },

  setup(props, context) {
    const formInput = useFormInput(props, context, {
      variants: ratingInputTheme
    })
    return {
      ...formInput,
      props
    }
  },

  data() {
    return {
      hoverRating: -1,
      autoAdvanceTimer: null,
    }
  },

  computed: {
    starsCount() {
      const count = Math.floor(Number(this.numberOfStars))
      if (!Number.isFinite(count) || count < 1) {
        return 5
      }
      // A row of stars stops being scannable long before this, and the editor
      // caps the authored value lower still. This is the backstop for a field
      // saved before that cap existed — without it, `rating_max_value: 500`
      // rendered 500 focusable radios into the page.
      return Math.min(count, 20)
    },
  },

  mounted() {
    if (!this.compVal) this.compVal = 0
  },

  updated() {
    // Guarded, because this hook runs *because of* the write it makes. An
    // unconditional assignment re-triggered the render it was reacting to and
    // spun the component until Vue's recursive-update warning fired.
    if (this.compVal === null || this.compVal === undefined || this.compVal === '') {
      this.compVal = 0
    }
  },

  beforeUnmount() {
    if (this.autoAdvanceTimer) clearTimeout(this.autoAdvanceTimer)
  },

  methods: {
    /**
     * Let the respondent see their answer register before the focused renderer
     * slides to the next question; advancing on the same tick makes a mis-click
     * impossible to notice, let alone undo.
     */
    scheduleAutoAdvance() {
      if (this.autoAdvanceTimer) clearTimeout(this.autoAdvanceTimer)
      this.autoAdvanceTimer = setTimeout(() => {
        this.autoAdvanceTimer = null
        this.$emit('input-filled')
      }, AUTO_ADVANCE_FEEDBACK_MS)
    },
    onMouseHover(i) {
      this.hoverRating = this.disabled ? -1 : i
    },
    setRating(val) {
      if (this.disabled) {
        return
      }
      if (this.compVal === val) {
        this.compVal = 0
      } else {
        this.compVal = val
        if (val && val > 0) {
          this.scheduleAutoAdvance()
        }
      }
    },
    handleKeydown(event, currentStar) {
      if (this.disabled || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return

      const navigationIndex = getChoiceNavigationIndex(event.key, currentStar - 1, {
        count: this.starsCount,
        direction: getComputedStyle(event.currentTarget).direction,
        wrap: false,
      })
      if (navigationIndex !== null) {
        event.preventDefault()
        if (navigationIndex >= 0 && navigationIndex !== currentStar - 1) this.focusOnStar(navigationIndex + 1)
        return
      }
      let nextStar = currentStar

      switch (event.key) {
        case 'Enter':
        case ' ':
          event.preventDefault()
          this.setRating(currentStar)
          return
        case '0':
        case 'Backspace':
        case 'Delete':
          event.preventDefault()
          this.setRating(0)
          return
        default: {
          // Handle number keys 1-9
          const num = parseInt(event.key)
          if (num >= 1 && num <= this.starsCount) {
            event.preventDefault()
            this.setRating(num)
            nextStar = num
          } else {
            return
          }
          break
        }
      }

      // Move focus to the next star
      if (nextStar !== currentStar) {
        this.focusOnStar(nextStar)
      }
    },
    focusOnStar(starNumber) {
      // Find the star element and focus it
      this.$nextTick(() => {
        const starElements = this.$el.querySelectorAll('[role="radio"]')
        const starElement = starElements[starNumber - 1]
        if (starElement) {
          starElement.focus()
        }
      })
    },
    getStarTabIndex(starNumber) {
      if (this.disabled) return '-1'
      // Make the current value focusable, or first star if no value
      const targetStar = Number.isInteger(this.compVal) && this.compVal >= 1 && this.compVal <= this.starsCount
        ? this.compVal
        : 1
      return starNumber === targetStar ? '0' : '-1'
    },
  },
}
</script>
