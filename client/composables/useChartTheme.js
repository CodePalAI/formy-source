import { computed } from 'vue'

/**
 * Shared theming for the backoffice analytics charts. Keeps the categorical
 * palette consistent across every chart and resolves axis / grid / tooltip
 * colors for the active color mode so charts stay legible in dark mode.
 */
export function useChartTheme() {
  const colorMode = useColorMode()
  const isDark = computed(() => colorMode.value === 'dark')

  const text = computed(() => (isDark.value ? '#a3a3a3' : '#525252'))
  const grid = computed(() => (isDark.value ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)'))
  const surface = computed(() => (isDark.value ? '#171717' : '#ffffff'))

  // Brand teal first, then a distinct, accessible categorical sequence.
  const palette = [
    '#14b8a6', '#6366f1', '#f59e0b', '#ec4899',
    '#0ea5e9', '#84cc16', '#f43f5e', '#a855f7',
    '#f97316', '#22c55e',
  ]

  const colorAt = (index) => palette[index % palette.length]

  return { isDark, text, grid, surface, palette, colorAt }
}
