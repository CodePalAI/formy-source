/**
 * OptionSelectorInput tailwind-variants configuration
 */
export const optionSelectorInputTheme = {
  slots: {
    container: '',
    option: [
      'w-full transition-colors',
      'relative'
    ],
    button: [
      'flex flex-col items-center justify-center transition-colors',
      'text-neutral-500 focus:outline-hidden w-full h-full'
    ],
    label: ''
  },
  variants: {
    theme: {
      default: {
        container: 'border-neutral-300 bg-white dark:border-neutral-700 dark:bg-notion-dark-light',
        option: ['border-neutral-300', 'hover:bg-neutral-100']
      },
      minimal: {
        container: 'border-neutral-200 bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900/70',
        option: ['border-2 border-transparent', 'bg-neutral-100', 'hover:bg-neutral-200/50 dark:bg-neutral-900/60 dark:hover:bg-neutral-800/70']
      },
      notion: {
        container: 'border-notion-input-border bg-white dark:border-notion-input-borderDark dark:bg-notion-dark',
        option: ['border-notion-input-border dark:border-notion-input-borderDark', 'hover:backdrop-brightness-95']
      },
      transparent: {
        container: 'border-neutral-300 bg-transparent dark:border-neutral-700',
        option: ['border-neutral-300', 'bg-transparent', 'hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-900/50']
      }
    },
    size: {
      xs: { button: 'p-1', label: 'text-[0.7rem]' },
      sm: { button: 'p-1.5', label: 'text-xs' },
      md: { button: 'p-2', label: 'text-sm' },
      lg: { button: 'p-3', label: 'text-base' }
    },
    seamless: {
      true: {
        container: 'relative overflow-hidden rounded-lg border shadow-xs',
        option: [
          'border-none shadow-none rounded-none',
          'focus-within:z-10',
          'first:rounded-s-lg last:rounded-e-lg',
          "not-first:before:content-[''] not-first:before:absolute not-first:before:inset-y-2 not-first:before:start-0 not-first:before:w-px not-first:before:bg-neutral-300/75"
        ]
      },
      false: { option: 'rounded-lg border shadow-xs' }
    },
    selected: {
      true: { option: ['bg-form/10', 'hover:bg-form/10', 'relative z-10'] }
    },
    disabled: {
      true: { button: 'opacity-50 pointer-events-none' }
    }
  },
  compoundVariants: [
    {
      seamless: false,
      selected: true,
      class: {
        option: 'border-form'
      }
    },
    {
      seamless: true,
      selected: true,
      class: {
        option: 'ring-1 ring-inset ring-form before:opacity-0'
      }
    },
    {
      seamless: true,
      theme: 'notion',
      class: {
        option: 'not-first:before:bg-notion-input-border dark:not-first:before:bg-notion-input-borderDark'
      }
    }
  ],
  defaultVariants: {
    theme: 'default',
    size: 'sm',
    seamless: false,
    selected: false,
    disabled: false
  }
}

