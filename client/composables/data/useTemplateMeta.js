import templateTypes from "~/data/forms/templates/types.json"
import industryTypes from "~/data/forms/templates/industries.json"
import localizedTemplateMetaHe from "~/data/forms/templates/meta.he.js"

const typesMap = new Map(Object.entries(templateTypes))
const industriesMap = new Map(Object.entries(industryTypes))

const resolveLocaleKey = (locale) => {
  if (!locale) return 'he'

  const normalizedLocale = String(locale).toLowerCase()

  if (normalizedLocale.startsWith('he')) {
    return 'he'
  }

  return 'he'
}

export function useTemplateMeta() {
  const { locale } = useI18n()

  const buildHebrewFallback = (name, group) => {
    if (!name) return null
    if (group === 'types') {
      return {
        meta_title: `תבניות ל${name} בעברית | Formy`,
        meta_description: `גלו תבניות ל${name} בעברית, מותאמות לעסקים בישראל ולתהליכים דיגיטליים מסודרים, ומוכנות לחיבור לאוטומציות.`,
        description: `מחפשים ${name} מוכנים לשימוש? תבניות Formy עוזרות לכם לבחור תבנית מתאימה, להתאים אותה למותג שלכם, לחבר אינטגרציות והמשך טיפול, ולעלות לאוויר עם חוויית מילוי בעברית — ברורה, נגישה ונוחה למובייל.`,
      }
    }
    return {
      meta_title: `תבניות ${name} בעברית | Formy`,
      meta_description: `גלו תבניות ${name} בעברית מתוך מאגר Formy, בעיצוב שמתאים לעסקים בישראל.`,
      description: `מחפשים תבניות ${name}? עם Formy אפשר לבחור תבנית מוכנה, להתאים אותה למותג שלכם ולעלות לאוויר במהירות עם חוויית מילוי נקייה ונוחה בעברית.`,
    }
  }

  const localizeMetaItem = (item, group) => {
    if (!item) return item

    const localeKey = resolveLocaleKey(locale.value)
    if (!localeKey) return item

    const translatedItem = localeKey === 'he'
      ? localizedTemplateMetaHe?.[group]?.[item.slug]
      : undefined

    if (localeKey !== 'he') {
      return translatedItem ? { ...item, ...translatedItem } : item
    }

    const merged = translatedItem ? { ...item, ...translatedItem } : { ...item }
    const heName = translatedItem?.name || item.name
    const fallback = buildHebrewFallback(heName, group)
    if (fallback) {
      const isEnglish = (value) => typeof value === 'string' && /[A-Za-z]/.test(value) && !/[\u0590-\u05FF]/.test(value)
      if (!translatedItem?.meta_title || isEnglish(merged.meta_title)) merged.meta_title = fallback.meta_title
      // Formy: the fallback copy is the same sentence on every hub with only
      // the name swapped. It may serve the meta tags, but a hub page shows it
      // to readers only when someone wrote it for that hub.
      if (!translatedItem?.meta_description || isEnglish(merged.meta_description)) {
        merged.meta_description = fallback.meta_description
        merged.generic_meta_description = true
      }
      if (!translatedItem?.description || isEnglish(merged.description)) {
        merged.description = fallback.description
        merged.generic_description = true
      }
    }
    return merged
  }

  const localizedTypesMap = new Map(
    Array.from(typesMap.entries()).map(([slug, item]) => [slug, localizeMetaItem(item, 'types')]),
  )
  const localizedIndustriesMap = new Map(
    Array.from(industriesMap.entries()).map(([slug, item]) => [slug, localizeMetaItem(item, 'industries')]),
  )

  const getTemplateTypes = (slugs) => {
    if (!slugs) return []
    return slugs
      .map((slug) => localizeMetaItem(typesMap.get(slug), 'types'))
      .filter((item) => item !== undefined)
  }

  const getTemplateIndustries = (slugs) => {
    if (!slugs) return []
    return slugs
      .map((slug) => localizeMetaItem(industriesMap.get(slug), 'industries'))
      .filter((item) => item !== undefined)
  }

  return {
    types: localizedTypesMap,
    industries: localizedIndustriesMap,
    getTemplateTypes,
    getTemplateIndustries,
  }
} 