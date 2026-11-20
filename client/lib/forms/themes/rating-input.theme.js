/**
 * RatingInput tailwind-variants configuration
 */
export const ratingInputTheme = {
  slots: {
    // The icon fills its star, so the star is what carries the size. `flex-1`
    // with `min-w-0` lets a ten-star rating shrink to fit one row on a phone
    // instead of wrapping into a ragged 8 + 2 grid, and the per-size `max-w`
    // keeps it at exactly today's size wherever there is room.
    icon: 'w-full h-full',
    // Each star colour is 3:1 or more against the form's card, white or
    // #2e2e2e, and against focused mode's 95% card over any page: neutral-500
    // and yellow-700 at 4.2:1 or more in light, neutral-400 and yellow-400 at
    // 4.3:1 or more in dark. A rating card over a transparent background takes
    // the host page's colour, which the form cannot know.
    star: 'cursor-pointer inline-flex items-center justify-center flex-1 min-w-0 aspect-square text-neutral-500 dark:text-neutral-400 focus-visible:ring-2 focus-visible:ring-form/100 focus-visible:rounded-full focus-visible:outline-none'
  },
  variants: {
    theme: {
      minimal: {
        star: 'border-2 border-transparent focus-visible:ring-0 focus-visible:border-form rounded-full'
      }
    },
    size: {
      xs: { star: 'max-w-4' },
      sm: { star: 'max-w-6' },
      md: { star: 'max-w-8' },
      lg: { star: 'max-w-10' }
    },
    disabled: {
      true: {
        star: '!cursor-not-allowed'
      }
    },
    isActive: {
      true: {
        star: '!text-yellow-700 dark:!text-yellow-400'
      }
    },
    // The chosen colour on an outline (RatingInput.vue): a preview, never solid
    isHover: {
      true: {
        star: '!text-yellow-700 dark:!text-yellow-400'
      }
    }
  },
  defaultVariants: {
    size: 'md',
    disabled: false,
    isActive: false,
    isHover: false
  }
}