/**
 * ToggleSwitchInput tailwind-variants configuration
 */
export const toggleSwitchInputTheme = {
  slots: {
    label: '',
    help: 'text-neutral-600 dark:text-neutral-400'
  },
  variants: {
    size: {
      xs: { label: 'text-xs' },
      sm: { label: 'text-sm' },
      md: { label: 'text-base' },
      lg: { label: 'text-lg' }
    }
  },
  defaultVariants: {
    size: 'md'
  }
}
