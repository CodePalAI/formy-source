import { resolvePublicAssetUrl } from '~/lib/public-asset-url'

// Returns a resolver for a bound `:src`/`:poster` that holds a public-folder
// path such as '/img/...'. See lib/public-asset-url.js.
export const usePublicAssetUrl = () => {
  const cdnURL = useRuntimeConfig().app?.cdnURL
  return (path) => resolvePublicAssetUrl(path, cdnURL)
}
