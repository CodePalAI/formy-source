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
    star: 'cursor-pointer inline-flex items-center justify-center flex-1 min-w-0 aspect-square text-neutral-200 dark:text-neutral-700 focus-visible:ring-2 focus-visible:ring-form/100 focus-visible:rounded-full focus-visible:outline-none'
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
        star: '!text-yellow-400'
      }
    },
    isHover: {
      true: {
        star: '!text-yellow-200 !dark:text-yellow-800'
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