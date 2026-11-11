import { useQueryClient, useQuery, useMutation } from '@tanstack/vue-query'
import { computed, toValue } from 'vue'
import { templatesApi } from '~/api/templates'
import { isFormyOwned } from '~/lib/templates/formy-owned.js'
import { mergeLocalOnlyTemplates } from '~/lib/templates/local-only-templates.js'
import { loadTemplateCardIndex, localizeTemplateCards } from '~/lib/templates/template-card-index.js'
import { getTemplateFieldFallback } from '~/lib/templates/template-field-fallbacks.js'
import { localizeTemplate } from '~/lib/templates/template-localization.js'
import { withoutConsolidatedTemplates } from '~/lib/seo/internal-ref.js'
import { isPublicFormNotFoundError, isPublicFormPermanentError } from '~/lib/forms/public-form-loading.js'

function firstDefinedTemplateMedia(...values) {
  for (const value of values) {
    if (typeof value === 'string') {
      if (value.trim().length > 0) {
        return value
      }

      continue
    }

    if (value != null) {
      return value
    }
  }

  return null
}

const normalizeTemplate = (template, slug = template?.slug) => {
  if (!template) {
    return template
  }

  const fieldFallback = getTemplateFieldFallback(slug)

  // An owned template's file is its whole definition: nothing fills it in.
  if (!fieldFallback || isFormyOwned(template)) {
    return template
  }

  const catalogMetadata = (template.creator_id == null || template.from_prod)
    ? fieldFallback.catalog_metadata
    : null
  const hasFallbackMedia = fieldFallback.image_url != null || fieldFallback.cover_image_url != null

  return {
    ...template,
    ...(catalogMetadata?.types ? { types: [...catalogMetadata.types] } : {}),
    ...(catalogMetadata?.industries ? { industries: [...catalogMetadata.industries] } : {}),
    ...(catalogMetadata?.related_templates ? { related_templates: [...catalogMetadata.related_templates] } : {}),
    ...(hasFallbackMedia
      ? {
          image_url: firstDefinedTemplateMedia(
            template.image_url,
            template.cover_image_url,
            fieldFallback.image_url,
            fieldFallback.cover_image_url,
          ),
          cover_image_url: firstDefinedTemplateMedia(
            template.cover_image_url,
            template.image_url,
            fieldFallback.cover_image_url,
            fieldFallback.image_url,
          ),
        }
      : {}),
  }
}

const normalizeTemplateList = (templates) => {
  if (!Array.isArray(templates)) {
    return templates
  }

  // Consolidated slugs 301 to a template that is already in this list (see
  // LEGACY_MARKETING_REDIRECTS). Keeping them would render a duplicate card
  // whose href is a permanent redirect — the exact internal link that kept
  // feeding Google's "Page with redirect" bucket.
  return withoutConsolidatedTemplates(templates).map(template => normalizeTemplate(template))
}

// Some templates only exist as locally authored catalog entries (the
// `fallback` record of data/templates/content/<slug>.json) and were never
// imported into the API catalog. Their `/templates/<slug>` pages render and
// are indexed, but without this merge they are absent from the gallery, the
// type hubs and the in-app picker — orphan pages users cannot find and Google
// barely links to.
const withLocalTemplates = (templates, localTemplates, params) =>
  withoutConsolidatedTemplates(mergeLocalOnlyTemplates(templates, localTemplates, params))

/**
 * The public catalog exactly as the gallery and `/templates` show it:
 * normalized, consolidated slugs removed and local-only templates merged in.
 * Pure, so a page can build a catalog view without a vue-query instance.
 *
 * @param {unknown} templates the `/templates` API response
 * @param {object} [params] the query params the response was fetched with
 * @param {Array<object>} [localTemplates] the local templates, in gallery
 *   order: the card index's `local` cards (template-card-index.js)
 * @returns {Array<object>}
 */
export function prepareTemplateCatalog(templates, params = {}, localTemplates = []) {
  if (!Array.isArray(templates) || templates.some(template => !template || typeof template.slug !== 'string' || !template.slug)) {
    throw new Error('Invalid template catalog response')
  }
  return withLocalTemplates(normalizeTemplateList(templates), localTemplates, params)
}

/**
 * The `/templates` API list, prepared by prepareTemplateCatalog() with the
 * local templates from the card index. With `cards`, as the Hebrew cards the
 * gallery, the hubs and the home shelf render (localizeTemplateCards()).
 *
 * Must run inside a Nuxt context: the API client reads the current actor.
 *
 * @param {object} [params] the `/templates` query params
 * @param {{ cards?: boolean }} [options]
 * @returns {Promise<Array<object>>}
 */
export function fetchTemplateCatalog(params = {}, { cards = false } = {}) {
  // `onlymy` lists the caller's own templates, which never include local ones.
  const cardIndex = cards || !params.onlymy ? loadTemplateCardIndex() : null
  return Promise.all([templatesApi.list(params), cardIndex]).then(([templates, index]) => {
    const catalog = prepareTemplateCatalog(templates, params, index?.local)
    return cards ? localizeTemplateCards(catalog, index) : catalog
  })
}

// One template's content file, through the lazily imported registry. The one
// place the app reaches the registry (test/unit/template-catalog-sources.test.ts
// pins it): template pages read it here, and so do the industry hub guides
// (lib/templates/industry-hub-guide.js).
export const loadTemplateContent = slug => import('~/lib/templates/template-content-registry.js')
  .then(registry => registry.loadTemplateContent(slug))

const applyTemplateTransform = (template, transform, helpers) => {
  if (!template || typeof transform !== 'function') {
    return template
  }

  return transform(template, helpers)
}

const mergeWithFallback = (template, fallbackTemplate) => {
  if (!fallbackTemplate) {
    return template
  }

  if (!template || typeof template !== 'object') {
    return fallbackTemplate
  }

  const merged = { ...fallbackTemplate, ...template }

  const apiStructure = template.structure
  const fallbackStructure = fallbackTemplate.structure
  const apiHasProperties = Array.isArray(apiStructure?.properties) && apiStructure.properties.length > 0

  if (fallbackStructure && (!apiStructure || !apiHasProperties)) {
    merged.structure = {
      ...fallbackStructure,
      ...(apiStructure || {}),
      properties: apiHasProperties ? apiStructure.properties : fallbackStructure.properties,
    }
  }

  return merged
}

/**
 * One template as detail() resolves it: the API's record over its local one
 * (the content file's `fallback`), or the local one alone when the API has no
 * record of it, then `transform(template, { localize })` with `localize` bound
 * to the template's own Hebrew content. A Formy-owned template is its content
 * file alone: the API serves the same file, so an older or failing answer can
 * never stand in for it.
 *
 * Must run inside a Nuxt context: the API client reads the current actor.
 *
 * @param {string} slug
 * @param {{ transform?: Function, requestOptions?: object }} [options]
 * @returns {Promise<object|null>}
 */
export function fetchTemplateDetail(slug, { transform, requestOptions = {} } = {}) {
  // The template's content file loads alongside the API request. A page
  // hydrating from its payload runs neither.
  const contentLoad = loadTemplateContent(slug)
  const templateLoad = Promise.resolve(templatesApi.get(slug, requestOptions))
  // Handled below, once the content is in; a failed request must not
  // count as unhandled meanwhile.
  templateLoad.catch(() => {})

  return contentLoad.then((content) => {
    const fallbackTemplate = content?.fallback || null
    const helpers = { localize: template => localizeTemplate(template, content?.he) }

    if (isFormyOwned(fallbackTemplate)) {
      return applyTemplateTransform(fallbackTemplate, transform, helpers)
    }

    return templateLoad.then((template) => {
      if (!template || typeof template !== 'object' || Array.isArray(template) || template.slug !== slug) {
        throw new Error('Invalid template detail response')
      }
      const resolved = mergeWithFallback(template, fallbackTemplate)

      if (!resolved) {
        return resolved
      }

      return applyTemplateTransform(
        normalizeTemplate(resolved, slug),
        transform,
        helpers,
      )
    }).catch((error) => {
      if (fallbackTemplate && (!isPublicFormPermanentError(error) || isPublicFormNotFoundError(error))) {
        return applyTemplateTransform(normalizeTemplate(fallbackTemplate, slug), transform, helpers)
      }

      throw error
    })
  })
}

export function useTemplates() {
  const queryClient = useQueryClient()

  const normalizePaginatedTemplates = (response) => {
    if (!response?.data || !Array.isArray(response.data)) {
      return response
    }

    return {
      ...response,
      data: withoutConsolidatedTemplates(response.data).map(template => normalizeTemplate(template)),
    }
  }

  // Queries
  //
  // `localize: 'card'` lists the templates as the Hebrew cards a list renders
  // (fetchTemplateCatalog()). Without it, the API's records as it returns them
  // and each local template as its card: detail() loads a complete record.
  const list = (options = {}) => {
    const { localize, ...queryOptions } = options
    const params = queryOptions.params || {}
    const cards = localize === 'card'

    return useQuery({
      queryKey: cards ? ['templates', 'list', params, 'he-card'] : ['templates', 'list', params],
      queryFn: () => fetchTemplateCatalog(params, { cards }),
      onSuccess: (data) => {
        data?.forEach(template => {
          queryClient.setQueryData(['templates', template.id], template)
          queryClient.setQueryData(['templates', 'slug', template.slug], template)
        })
      },
      ...queryOptions
    })
  }

  // `transform(template, { localize })` receives the resolved template and a
  // `localize` bound to the template's own Hebrew content (localizeTemplate()).
  const detail = (slug, options = {}) => {
    const { transform, enabled = true, requestOptions = {}, ...queryOptions } = options
    const resolvedSlug = computed(() => toValue(slug))

    return useQuery({
      queryKey: computed(() => ['templates', 'slug', resolvedSlug.value]),
      queryFn: () => fetchTemplateDetail(resolvedSlug.value, { transform, requestOptions }),
      enabled: computed(() => Boolean(resolvedSlug.value) && Boolean(toValue(enabled))),
      onSuccess: (template) => {
        if (template) {
          queryClient.setQueryData(['templates', template.id], template)
        }
      },
      ...queryOptions
    })
  }

  const detailById = (id, options = {}) => {
    return useQuery({
      queryKey: ['templates', id],
      queryFn: () => {
        // Since there's no getById in the API, we get from cached list
        const cachedTemplates = queryClient.getQueryData(['templates', 'list'])
        return cachedTemplates?.find(t => t.id === id) || null
      },
      enabled: !!id,
      onSuccess: (template) => {
        if (template) {
          queryClient.setQueryData(['templates', 'slug', template.slug], template)
        }
      },
      ...options
    })
  }

  // Paginated list
  const paginatedList = (page = ref(1), filters = ref({}), options = {}) => {
    return useQuery({
      queryKey: ['templates', 'list', { page: page.value, ...filters.value }],
      queryFn: async () => normalizePaginatedTemplates(
        await templatesApi.list({ page: page.value, ...filters.value }),
      ),
      keepPreviousData: true,
      onSuccess: (data) => {
        data?.data?.forEach(template => {
          queryClient.setQueryData(['templates', template.id], template)
          queryClient.setQueryData(['templates', 'slug', template.slug], template)
        })
      },
      ...options
    })
  }

  // Mutations
  const cacheTemplate = (response) => {
    const template = normalizeTemplate(response.data)
    queryClient.setQueryData(['templates', template.id], template)
    queryClient.setQueryData(['templates', 'slug', template.slug], template)
    return template
  }

  const create = (options = {}) => {
    return useMutation({
      mutationFn: (data) => templatesApi.create(data),
      onSuccess: (response) => {
        cacheTemplate(response)
        return invalidateList()
      },
      ...options
    })
  }

  const update = (options = {}) => {
    return useMutation({
      mutationFn: ({ id, data }) => templatesApi.update(id, data),
      onSuccess: (response) => {
        const retiredSlugs = queryClient.getQueryCache().findAll({
          queryKey: ['templates', 'slug'],
          predicate: query => query.state.data?.id === response.data.id
            && query.queryKey[2] !== response.data.slug,
        }).map(query => query.queryKey)

        return Promise.all(retiredSlugs.map(queryKey =>
          queryClient.cancelQueries({ queryKey, exact: true }),
        )).then(() => {
          retiredSlugs.forEach(queryKey => queryClient.setQueryData(queryKey, null))
          const template = cacheTemplate(response)
          return Promise.all([
            invalidateList(),
            invalidateDetail(template.id),
            ...retiredSlugs.map(queryKey => queryClient.invalidateQueries({ queryKey, exact: true })),
          ])
        })
      },
      ...options
    })
  }

  const remove = (options = {}) => {
    return useMutation({
      mutationFn: (id) => templatesApi.delete(id),
      onSuccess: (_, deletedId) => {
        queryClient.removeQueries({
          queryKey: ['templates'],
          predicate: query => query.queryKey[1] === deletedId
            || (query.queryKey[1] === 'slug' && query.state.data?.id === deletedId),
        })
        return invalidateList()
      },
      ...options
    })
  }

  const invalidateAll = () => queryClient.invalidateQueries({ queryKey: ['templates'] })

  const invalidateDetail = (id) => queryClient.invalidateQueries({
    queryKey: ['templates'],
    predicate: query => query.queryKey[1] === id
      || (query.queryKey[1] === 'slug' && query.state.data?.id === id),
  })

  const invalidateList = () => queryClient.invalidateQueries({ queryKey: ['templates', 'list'] })

  const getTemplateBySlug = (slug) => {
    return queryClient.getQueryData(['templates', 'slug', slug])
  }

  const getTemplateById = (id) => {
    return queryClient.getQueryData(['templates', id])
  }

  return {
    // Queries
    list,
    detail,
    detailById,
    paginatedList,
    
    // Mutations
    create,
    update,
    remove,
    
    // Utilities
    invalidateAll,
    invalidateDetail,
    invalidateList,
    getTemplateBySlug,
    getTemplateById
  }
} 