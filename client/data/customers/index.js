// Customer stories (SEO + GEO plan item #40) that are published: one entry per
// story. EMPTY until a real business signs the consent form, approves the text
// of its story in writing, and the story passes every rule in
// lib/customers/customer-story.js (docs/customers/README.md). With no entry,
// every /customers/<slug> is a 404 and no story is in /sitemap.xml, /sitemap
// or llms.txt; test/unit/customer-stories.test.ts holds that.
//
// To publish one (docs/customers/README.md, "Publish"), in a single commit:
// the story as stories/<slug>.json; its logo under public/img/customers/ when
// the business allowed it; an import and an entry here; the slug in
// APPROVED_CUSTOMER_STORY_SLUGS in test/unit/customer-stories.test.ts; and the
// brief (docs/seo/briefs/customers/<slug>.md).
//
//   import exampleBusiness from './stories/<slug>.json'
//   export const CUSTOMER_STORIES = Object.freeze([exampleBusiness])
//
// To take one down (consent revoked, the business left, or a fact is no longer
// true): delete all of the above in one commit and deploy.
import { customerStoryProblems } from '../../lib/customers/customer-story.js'

export const CUSTOMER_STORIES = Object.freeze([])

// A story that fails a publication rule has no page, even if it was committed:
// every rule is checked again here, not only in the tests (which also check
// the approved text's hash, and that every capability and template exists).
export const publishedCustomerStories = () => CUSTOMER_STORIES.filter((story) => customerStoryProblems(story).length === 0)

export const getCustomerStory = (slug) => publishedCustomerStories().find((story) => story.slug === slug) ?? null
