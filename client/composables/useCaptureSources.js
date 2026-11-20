import { resolvePublicAssetUrl } from '~/lib/public-asset-url'
import { captureSources } from '~/lib/seo/capture-variants.js'

// Returns a function that gives a product capture's <source> elements
// (lib/seo/capture-variants.js), loaded from the asset CDN like its <img>.
// A capture whose copies the build found older than it shows without them
// (runtimeConfig.public.captureCopiesStale, stale-module.mjs).
export const useCaptureSources = () => {
  const config = useRuntimeConfig()
  const cdnURL = config.app?.cdnURL
  const stale = config.public?.captureCopiesStale || []
  return (shot, { sizes } = {}) => captureSources(shot, {
    assetUrl: path => resolvePublicAssetUrl(path, cdnURL),
    sizes,
    stale,
  })
}
