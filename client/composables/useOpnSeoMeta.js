import { useSubdomainRedirect } from '~/composables/useSubdomainRedirect'
import { usePageCard } from '~/composables/usePageCard'
import { pathIsIndexableMarketingRoute, shouldIndexDeployment } from '~/lib/seo/indexability-contract.js'
import { robotsWithPreviewDirectives } from '~/lib/seo/robots-directives.js'
import { buildBreadcrumbListJsonLd, toAbsoluteSeoUrl } from '~/lib/seo/serp-appearance.js'

const resolveValue = (val) => {
  if (typeof val === 'function') return val()
  return unref(val)
}

const normalizeHreflang = (locale) => {
  if (!locale) return null
  const normalized = String(locale).replace('_', '-').trim()
  if (!normalized) return null
  const [language, region] = normalized.split('-')
  if (!language) return null
  if (!region) return language.toLowerCase()
  return `${language.toLowerCase()}-${region.toUpperCase()}`
}

const inferImageMimeType = (url) => {
  if (typeof url !== 'string') return null
  const cleaned = url.split('?')[0].split('#')[0].toLowerCase()
  if (cleaned.endsWith('.png')) return 'image/png'
  if (cleaned.endsWith('.webp')) return 'image/webp'
  if (cleaned.endsWith('.gif')) return 'image/gif'
  if (cleaned.endsWith('.svg')) return 'image/svg+xml'
  if (cleaned.endsWith('.jpg') || cleaned.endsWith('.jpeg')) return 'image/jpeg'
  return null
}

const normalizeMetaObject = (meta) => {
  const resolved = resolveValue(meta)
  if (resolved && typeof resolved === 'object') return resolved
  return {}
}

const normalizeRoutePath = (path) => {
  const raw = String(path || '/').trim()
  if (!raw || raw === '/') return '/'
  return raw.replace(/\/+$/, '') || '/'
}

export const useOpnSeoMeta = (meta = {}, alwaysEnabled = false) => {
  const { shouldRedirect } = useSubdomainRedirect()

  if (!alwaysEnabled && shouldRedirect()) {
    return
  }

  const config = useRuntimeConfig()
  const route = useRoute()

  const origin = String(config.public?.appUrl || '').trim().replace(/\/+$/, '')
  const seoCfg = config.public?.seo || {}
  const appName = config.public?.appName || 'Formy'

  const optionsRef = computed(() => {
    const payload = normalizeMetaObject(meta)
    const { canonical, noindex, breadcrumbs, extraJsonLd, pageCard, ...metaForSeo } = payload
    return { canonical, noindex, breadcrumbs, extraJsonLd, pageCard, metaForSeo }
  })

  // The page's own share card (lib/seo/page-images.js) is its og:image, over
  // whatever image the caller names, unless the caller passes
  // `pageCard: false`.
  const pageCard = usePageCard()
  // An indexable page on the production site lets Google show a large image,
  // a full snippet and any video preview (lib/seo/robots-directives.js).
  const isIndexableDeployment = shouldIndexDeployment({
    env: config.public?.env,
    host: '',
    appUrl: config.public?.appUrl,
  })

  const canonical = computed(() => {
    const callerCanonical = resolveValue(optionsRef.value.canonical)
    if (callerCanonical === false) return null
    if (callerCanonical) return toAbsoluteSeoUrl(callerCanonical, origin)
    if (!origin) return null
    const routePath = normalizeRoutePath(route.path)
    return `${origin}${routePath}`
  })

  const seoPayload = computed(() => {
    const { noindex, metaForSeo } = optionsRef.value
    const callerOgUrl = resolveValue(metaForSeo.ogUrl)
    const ogUrl = callerOgUrl || canonical.value

    const card = resolveValue(optionsRef.value.pageCard) === false ? null : pageCard.value
    const callerOgImage = card ? card.src : resolveValue(metaForSeo.ogImage)
    const callerTwitterImage = card ? null : resolveValue(metaForSeo.twitterImage)
    const defaultOgImage = toAbsoluteSeoUrl(seoCfg.defaultOgImage ?? null, origin)
    const ogImage = toAbsoluteSeoUrl(callerOgImage ?? defaultOgImage, origin)
    const twitterImage = toAbsoluteSeoUrl(callerTwitterImage ?? ogImage, origin)
    const isDefaultOgImage = Boolean(ogImage) && ogImage === defaultOgImage

    const titleValue = resolveValue(metaForSeo.title)
    const callerOgImageAlt = card ? card.alt : resolveValue(metaForSeo.ogImageAlt)
    const callerTwitterImageAlt = card ? card.alt : resolveValue(metaForSeo.twitterImageAlt)
    const defaultImageAlt = titleValue ? `${titleValue} - ${appName}` : appName
    const ogImageAlt = callerOgImageAlt ?? (ogImage ? defaultImageAlt : null)
    const twitterImageAlt = callerTwitterImageAlt ?? ogImageAlt
    const inferredImageType = inferImageMimeType(ogImage)
    const robots = robotsWithPreviewDirectives(
      resolveValue(noindex) ? 'noindex, nofollow' : resolveValue(metaForSeo.robots),
      { indexable: isIndexableDeployment && pathIsIndexableMarketingRoute(route.path) },
    )

    return {
      ogType: 'website',
      ogLocale: seoCfg.defaultLocale || 'he_IL',
      ogSiteName: appName,
      twitterCard: 'summary_large_image',
      ...(seoCfg.twitterSite ? { twitterSite: seoCfg.twitterSite } : {}),
      ...(seoCfg.twitterCreator ? { twitterCreator: seoCfg.twitterCreator } : {}),
      ...(metaForSeo.title
        ? {
            ogTitle: metaForSeo.title,
            twitterTitle: metaForSeo.title,
          }
        : {}),
      ...(metaForSeo.description
        ? {
            ogDescription: metaForSeo.description,
            twitterDescription: metaForSeo.description,
          }
        : {}),
      ...metaForSeo,
      ogImage,
      twitterImage,
      ogImageAlt,
      twitterImageAlt,
      // Null clears app-level dimensions instead of describing a custom image
      // with the default social card's size.
      ogImageWidth: card ? card.width : resolveValue(metaForSeo.ogImageWidth) ?? (isDefaultOgImage ? seoCfg.ogImageWidth : null),
      ogImageHeight: card ? card.height : resolveValue(metaForSeo.ogImageHeight) ?? (isDefaultOgImage ? seoCfg.ogImageHeight : null),
      ogImageType: card ? card.type : resolveValue(metaForSeo.ogImageType) ?? inferredImageType,
      ...(ogUrl ? { ogUrl: toAbsoluteSeoUrl(ogUrl, origin) } : {}),
      ...(robots || 'robots' in metaForSeo ? { robots } : {}),
    }
  })

  useSeoMeta({})
  useHead(computed(() => {
    const { title, titleTemplate, ...meta } = seoPayload.value

    return {
      title,
      titleTemplate,
      _flatMeta: meta,
    }
  }))

  const isNoIndexPage = computed(() => {
    const robots = String(resolveValue(seoPayload.value.robots) || '').toLowerCase()
    return robots.split(/[,\s]+/).some(directive => directive === 'noindex' || directive === 'none')
  })

  useHead(computed(() => {
    if (!canonical.value) return {}
    const links = [{ rel: 'canonical', href: canonical.value, key: 'canonical' }]
    if (!isNoIndexPage.value) {
      const hreflang = normalizeHreflang(resolveValue(seoPayload.value.ogLocale))
      if (hreflang) {
        links.push({ rel: 'alternate', hreflang, href: canonical.value, key: `alternate-${hreflang}` })
      }
      links.push({ rel: 'alternate', hreflang: 'x-default', href: canonical.value, key: 'alternate-x-default' })
    }
    return { link: links }
  }))

  useHead(computed(() => {
    const rawItems = resolveValue(optionsRef.value.breadcrumbs)
    if (!Array.isArray(rawItems) || !rawItems.length) return {}
    // Resolve each crumb's reactive name/url, then hand off to the shared,
    // unit-tested builder (lib/seo/serp-appearance.js). BreadcrumbList is the
    // one rich result Google still renders, so its shape lives in a single
    // guarded place rather than inline here.
    const resolvedItems = rawItems.map((item) => ({
      name: resolveValue(item.name),
      url: resolveValue(item.url),
    }))
    const breadcrumbList = buildBreadcrumbListJsonLd(resolvedItems, {
      origin,
      currentUrl: canonical.value,
    })
    if (!breadcrumbList) return {}
    return {
      script: [
        {
          key: 'formy-breadcrumbs-jsonld',
          type: 'application/ld+json',
          innerHTML: JSON.stringify(breadcrumbList),
        },
      ],
    }
  }))

  useHead(computed(() => {
    const blocks = resolveValue(optionsRef.value.extraJsonLd)
    if (!blocks) return {}
    const jsonLdBlocks = Array.isArray(blocks) ? blocks : [blocks]
    const script = jsonLdBlocks
      .map((block, index) => {
        const payload = resolveValue(block)
        if (!payload) return null
        const withContext = payload['@context']
          ? payload
          : { '@context': 'https://schema.org', ...payload }
        return {
          key: `formy-extra-jsonld-${index}`,
          type: 'application/ld+json',
          innerHTML: JSON.stringify(withContext),
        }
      })
      .filter(Boolean)

    if (!script.length) return {}
    return { script }
  }))
}
