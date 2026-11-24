/**
 * NativeAudioPlayer tailwind-variants configuration.
 *
 * Mirrors the theme / size / borderRadius variant triple every other Formy
 * input theme exposes (see `image-input.theme.js`) so an audio block picks up
 * the same visual identity as the inputs surrounding it in the form.
 *
 * Spacing uses logical utilities (`ps-*` / `pe-*` come from the container's
 * symmetric padding here, and gaps are direction-agnostic) so the same theme
 * renders correctly inside Hebrew RTL forms. The transport row itself is
 * pinned LTR by the component — see the note there.
 */
export const nativeAudioPlayerTheme = {
  slots: {
    container: [
      'flex items-center w-full border',
      'transition-colors duration-200'
    ],
    button: [
      'shrink-0 flex items-center justify-center rounded-full',
      'text-current hover:opacity-80 transition-opacity',
      'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-form'
    ],
    icon: '',
    time: 'tabular-nums shrink-0',
    // The element's own height is the *pointer target*, not the visible track:
    // the track and thumb are drawn by the scoped ::-*-track/::-*-thumb rules,
    // sized by the --nap-track/--nap-thumb custom properties below. Sizing the
    // input itself down to the track thickness would leave a 2px grab area.
    progress: [
      'native-audio-player__progress flex-1 min-w-0 cursor-pointer',
      'focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-form'
    ]
  },
  variants: {
    theme: {
      default: {
        container: [
          'border-neutral-300 dark:border-neutral-600',
          'bg-white text-neutral-700 dark:bg-notion-dark-light dark:text-neutral-300',
          'shadow-xs'
        ]
      },
      simple: {
        container: [
          'border-neutral-300 dark:border-neutral-500/80',
          'bg-white text-neutral-700 dark:bg-notion-dark-light dark:text-neutral-100',
          'hover:border-neutral-400 dark:hover:border-neutral-400'
        ]
      },
      minimal: {
        container: [
          'border-2 border-transparent',
          'bg-neutral-100 text-neutral-700 dark:bg-notion-dark-light dark:text-neutral-300'
        ]
      },
      notion: {
        container: [
          'border-notion-input-border dark:border-notion-input-borderDark',
          'bg-notion-input-background dark:bg-notion-dark-light',
          'text-neutral-900 dark:text-neutral-100'
        ]
      },
      transparent: {
        container: [
          'border-0',
          'bg-transparent dark:bg-transparent',
          'text-neutral-700 dark:text-neutral-300',
          'shadow-[inset_0_-1px_0_0_rgb(212_212_212)] dark:shadow-[inset_0_-1px_0_0_rgb(82_82_82)]',
          '!rounded-none'
        ]
      }
    },
    size: {
      xs: {
        container: 'px-2 py-1 gap-1',
        time: 'text-xs min-w-[2rem]',
        icon: 'h-4 w-4',
        progress: 'h-4 [--nap-track:3px] [--nap-thumb:10px]'
      },
      sm: {
        container: 'px-2.5 py-1.5 gap-1.5',
        time: 'text-xs min-w-[2.25rem]',
        icon: 'h-4 w-4',
        progress: 'h-4 [--nap-track:3px] [--nap-thumb:10px]'
      },
      md: {
        container: 'px-3 py-2 gap-2',
        time: 'text-sm min-w-[2.25rem]',
        icon: 'h-5 w-5',
        progress: 'h-5 [--nap-track:4px] [--nap-thumb:12px]'
      },
      lg: {
        container: 'px-4 py-3 gap-2',
        time: 'text-base min-w-[2.5rem]',
        icon: 'h-6 w-6',
        progress: 'h-5 [--nap-track:5px] [--nap-thumb:14px]'
      }
    },
    borderRadius: {
      none: { container: 'rounded-none' },
      small: { container: 'rounded-lg' },
      full: { container: 'rounded-[20px]' }
    }
  },
  defaultVariants: {
    theme: 'default',
    size: 'md',
    borderRadius: 'small'
  }
}
