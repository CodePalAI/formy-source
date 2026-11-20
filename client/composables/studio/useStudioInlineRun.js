/**
 * Whether a change goes from its plan to its preview, run and results in the
 * dock beside the library map (`runtimeConfig.public.studio.inlineRun`, set
 * from NUXT_PUBLIC_STUDIO_INLINE_RUN; see infra/README.md). Only an explicit
 * `false` turns it off, so a mistyped value keeps the one-panel flow; off,
 * the dock shows the plan alone and the request's page runs it, as before.
 */
export function studioInlineRun(value) {
  return !(value === false || String(value ?? '').trim().toLowerCase() === 'false')
}

export function useStudioInlineRun() {
  return studioInlineRun(useRuntimeConfig().public?.studio?.inlineRun)
}
