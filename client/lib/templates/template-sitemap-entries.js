import { pathIsInSitemapExclude } from '../seo/indexability-contract.js'

/**
 * The /sitemap entries of the template pages: one per slug of
 * `templateContent` (slug → the template's own Hebrew content, as the card
 * index's `ownHe` holds it), labelled with the Hebrew name.
 */
export function buildTemplateSitemapEntries({ templateContent = {} } = {}) {
  const rawEntries = Object.entries(templateContent).filter(([slug]) => (
    !pathIsInSitemapExclude(`/templates/${slug}`)
  )).map(([slug, templateData]) => {
    let label = templateData?.name || slug

    if (slug === 'form-101') {
      label = 'טופס 101 להורדה PDF להדפסה'
    }
    else if (slug === 'form-116') {
      label = 'טופס 116 - בקשה לפקיד שומה לתיאום מס לעובד עם מספר מעסיקים'
    }
    else if (slug === 'form-119') {
      label = 'טופס 119 - בקשה להקלה במס לזכאי לתואר אקדמי או לתעודת מקצוע'
    }
    else if (slug === 'form-5329') {
      label = 'טופס 5329 - דוח פרטים אישיים והצהרה על מקורות הכנסה'
    }
    else if (slug === 'form-1345') {
      label = 'טופס 1345 - דיווח לרשות המסים בעקבות חוות דעת מומחה'
    }
    else if (slug === 'form-1346') {
      label = 'טופס 1346 - דיווח על נקיטת עמדה החייבת בדיווח'
    }
    else if (slug === 'form-250') {
      label = 'טופס בל/250 - מתן טיפול רפואי לנפגע בעבודה'
    }

    return {
      slug,
      url: `/templates/${slug}`,
      label,
    }
  })

  const labelCounts = rawEntries.reduce((counts, entry) => {
    counts[entry.label] = (counts[entry.label] || 0) + 1
    return counts
  }, {})

  return rawEntries
    .map((entry) => (labelCounts[entry.label] > 1
      ? { url: entry.url, label: `${entry.label} (${entry.slug})` }
      : { url: entry.url, label: entry.label }))
    .sort((firstEntry, secondEntry) => firstEntry.label.localeCompare(secondEntry.label, 'he'))
}