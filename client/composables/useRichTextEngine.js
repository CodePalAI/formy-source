const SUPPORTED_RICH_TEXT_ENGINES = new Set(['quill', 'tiptap'])

/**
 * Pure helper used by `useRichTextEngine`. Exported for unit tests.
 * Normalizes the configured engine flag and falls back to `quill` when the
 * value isn't in the locked allowlist.
 *
 * @param {string | null | undefined} configured
 * @returns {'quill' | 'tiptap'}
 */
export function resolveRichTextEngine(configured) {
  const normalized = String(configured || 'quill').trim().toLowerCase()
  return SUPPORTED_RICH_TEXT_ENGINES.has(normalized) ? normalized : 'quill'
}

export function useRichTextEngine() {
  const config = useRuntimeConfig()

  const engine = computed(() => resolveRichTextEngine(config.public.richTextEngine))

  const isQuill = computed(() => engine.value === 'quill')
  const isTiptap = computed(() => engine.value === 'tiptap')

  return {
    engine,
    isQuill,
    isTiptap,
  }
}
