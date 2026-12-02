const secondaryAction = [
  'inline-flex items-center gap-1.5 min-h-11 px-3 rounded-lg',
  'text-sm font-medium text-neutral-700 dark:text-neutral-200',
  'hover:bg-neutral-100 dark:hover:bg-neutral-800',
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-form/100'
]

/**
 * RepeaterInput tailwind-variants configuration.
 *
 * A group is a list of entries, and the whole point of the layout is that an
 * entry reads as one thing. The owner asked for the second budget line to
 * appear *beside* the first rather than under it, and that instinct is right:
 * stacked, three allocations look like nine unrelated questions, and a
 * respondent has to count fields to work out where one line ends.
 *
 * Cards stay alongside each other. Narrow forms scroll the group, not the page,
 * so adding a third item never moves it underneath the first two.
 */
export const repeaterInputTheme = {
  slots: {
    container: 'flex w-full min-w-0 max-w-full flex-col gap-3',
    navigation: 'flex flex-wrap items-center justify-end gap-2',
    navigationButton: [secondaryAction, 'aria-disabled:text-neutral-400 dark:aria-disabled:text-neutral-500 aria-disabled:pointer-events-none'],
    list: 'flex w-full min-w-0 max-w-full flex-row flex-nowrap gap-3 items-stretch overflow-x-auto overscroll-x-contain p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-form/100 rounded-lg',
    /**
     * Three items fit when space permits; otherwise retain readable input widths.
     */
    entry: 'relative flex flex-col gap-2 grow shrink-0 basis-[max(14rem,calc((100%_-_1.5rem)/3))] min-w-0 max-w-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-form/100',
    entryHeader: 'flex items-center justify-between gap-2 min-h-6',
    entryLabel: 'text-xs font-medium text-neutral-500 dark:text-neutral-400 select-none',
    entryFields: 'flex flex-col gap-2 min-w-0',
    computedValue: 'block min-h-10 break-words py-2 text-sm tabular-nums text-neutral-700 dark:text-neutral-200',
    /**
     * 44x44 is the platform minimum for a touch target, and this one deletes
     * data. Its icon is smaller than its hit area on purpose.
     */
    removeButton: [
      'shrink-0 inline-flex items-center justify-center',
      'size-11 -m-2.5 rounded-lg',
      'text-neutral-400 hover:text-red-600 dark:hover:text-red-400',
      'hover:bg-red-50 dark:hover:bg-red-950/40',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-form/100',
      'transition-colors motion-reduce:transition-none',
      'disabled:opacity-40 disabled:pointer-events-none'
    ],
    footer: 'flex flex-wrap items-center justify-between gap-x-4 gap-y-2',
    addButton: [
      'inline-flex items-center gap-1.5',
      'min-h-11 px-3 -ms-3 rounded-lg',
      'text-sm font-medium text-form',
      'hover:bg-form/5 dark:hover:bg-form/10',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-form/100',
      'transition-colors motion-reduce:transition-none',
      'disabled:opacity-40 disabled:pointer-events-none disabled:hover:bg-transparent'
    ],
    /**
     * The live total, when the owner configured one.
     *
     * Tabular figures so the number does not jump around by a pixel as the
     * respondent types, which on a running total reads as a glitch.
     */
    total: 'text-sm tabular-nums text-neutral-600 dark:text-neutral-300',
    totalValue: 'font-semibold text-neutral-900 dark:text-neutral-100',
    totalOver: 'text-amber-600 dark:text-amber-400',
    hint: 'text-xs text-neutral-500 dark:text-neutral-400',
    undo: secondaryAction
  },
  variants: {
    computedStyle: {
      input: { computedValue: 'rounded-md border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 px-3' },
      text: { computedValue: '' }
    },
    theme: {
      default: {
        entry: 'border border-neutral-300 dark:border-neutral-600 bg-white dark:bg-notion-dark-light rounded-lg p-3 shadow-xs'
      },
      simple: {
        entry: 'border border-neutral-300 dark:border-neutral-600 bg-white dark:bg-notion-dark-light rounded-lg p-3'
      },
      notion: {
        entry: 'border border-notion-input-border dark:border-notion-input-borderDark bg-notion-input-background dark:bg-notion-dark-light rounded-lg p-3'
      },
      minimal: {
        entry: 'border-2 border-transparent bg-neutral-100 dark:bg-notion-dark-light rounded-lg p-3'
      },
      /**
       * Transparent draws no boxes anywhere else on the form, so an entry gets
       * a single inline-start rule instead of a card. It still bounds the
       * entry; it just does it the way this theme bounds things.
       */
      transparent: {
        entry: 'border-s-2 border-neutral-200 dark:border-neutral-700 ps-3 py-1 rounded-none'
      }
    },
    size: {
      xs: { entryLabel: 'text-[11px]', total: 'text-xs', addButton: 'text-xs' },
      sm: { entryLabel: 'text-xs', total: 'text-xs', addButton: 'text-sm' },
      md: { entryLabel: 'text-xs', total: 'text-sm', addButton: 'text-sm' },
      lg: { entryLabel: 'text-sm', total: 'text-base', addButton: 'text-base' }
    },
    borderRadius: {
      none: { entry: 'rounded-none' },
      small: { entry: 'rounded-lg' },
      full: { entry: 'rounded-[20px]' }
    },
    hasError: {
      true: { entry: '!border-red-500' }
    },
    disabled: {
      true: {
        entry: '!bg-neutral-200 dark:!bg-neutral-800 !cursor-not-allowed'
      }
    }
  },
  defaultVariants: {
    theme: 'default',
    size: 'md',
    borderRadius: 'small',
    hasError: false,
    disabled: false
  }
}
