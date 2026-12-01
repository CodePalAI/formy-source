<template>
  <div class="min-h-full bg-surface text-ink-800">
    <section class="border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 pb-10 pt-8 sm:px-6 sm:pb-12 sm:pt-12 lg:px-10">
      <div class="mx-auto max-w-4xl">
        <nav
          aria-label="Breadcrumb"
          class="text-sm text-ink-600"
        >
          <ol class="flex flex-wrap items-center gap-x-2">
            <li>
              <NuxtLink
                to="/"
                class="inline-flex min-h-11 items-center hover:text-brand-700"
              >
                Formy
              </NuxtLink>
            </li>
            <li aria-hidden="true">
              /
            </li>
            <li
              aria-current="page"
              class="font-semibold text-ink-700"
            >
              {{ PAGE_NAME }}
            </li>
          </ol>
        </nav>
        <h1 class="mt-3 text-balance text-3xl font-bold tracking-tight text-ink-950 sm:text-4xl lg:text-5xl">
          Hebrew form builder with built-in e-signatures
        </h1>
        <div
          class="mt-5 max-w-3xl space-y-3 text-base leading-8 text-ink-800 sm:text-lg"
          data-testid="hebrew-form-builder-answer"
        >
          <p>
            {{ FORMY_DESCRIPTION_EN }} Forms read right to left in Hebrew, or left to right in English, and are shared as a link.
          </p>
          <p>
            Formy's own interface is in Hebrew only. This page is a one-page English summary for readers who do not read Hebrew: who Formy is for, what the signature is in law, what is Israeli about the forms, what it costs and where the data is.
          </p>
        </div>
        <div class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-ink-600">
          <span
            class="inline-flex items-center gap-2"
            data-testid="hebrew-form-builder-byline"
          >
            <picture class="flex shrink-0">
              <source
                :srcset="publicAssetUrl(author.photo.avatarWebp)"
                type="image/webp"
              >
              <img
                :src="publicAssetUrl(author.photo.avatarJpg)"
                alt=""
                width="24"
                height="24"
                class="h-6 w-6 rounded-full object-cover"
                decoding="async"
                fetchpriority="low"
              >
            </picture>
            <span>
              By
              <NuxtLink
                :to="author.path"
                rel="author"
                class="font-semibold text-ink-800 underline-offset-4 hover:text-brand-700 hover:underline"
              >{{ authorName }}</NuxtLink>, {{ authorRole }}
            </span>
          </span>
          <span aria-hidden="true">•</span>
          <span>Published <time :datetime="PAGE_PUBLISHED_AT">{{ publishedLabel }}</time></span>
        </div>
        <ContentProvenanceNote
          :last-verified="PAGE_VERIFIED_AT"
          author="tomer-gal"
          locale="en"
          class="mt-3 text-ink-500"
        />
        <div class="mt-7 flex flex-wrap gap-3">
          <NuxtLink
            :to="cta.to"
            class="inline-flex min-h-12 items-center rounded-lg bg-brand-600 px-5 font-semibold text-white hover:bg-brand-700"
          >
            {{ cta.label }}
          </NuxtLink>
          <NuxtLink
            to="/pricing"
            class="inline-flex min-h-12 items-center rounded-lg border border-ink-200 bg-white px-5 font-semibold text-ink-800 hover:border-brand-300 hover:text-brand-700"
          >
            See the plans (in Hebrew)
          </NuxtLink>
        </div>
      </div>
    </section>

    <div class="mx-auto max-w-4xl space-y-12 px-5 py-10 sm:px-6 sm:py-12 lg:px-10">
      <section
        id="who"
        aria-labelledby="who-heading"
        class="scroll-mt-24 space-y-3 leading-7"
      >
        <h2
          id="who-heading"
          class="text-2xl font-bold text-ink-950"
        >
          Who Formy is for
        </h2>
        <p>
          Businesses and organizations in Israel whose paperwork is in Hebrew: customer intake, a quote the customer approves and signs, a work-completion confirmation, employee and supplier details, registrations and consent forms. And anyone, in Israel or elsewhere, who needs a form in Hebrew that reads right to left on a phone.
        </p>
        <p>It is the wrong tool if:</p>
        <ul class="list-disc space-y-2 ps-6">
          <li>your team needs the admin interface in English;</li>
          <li>your document requires a certified electronic signature (see below);</li>
          <li>you need to take a card payment inside the form: payments in forms are switched off on formy.co.il.</li>
        </ul>
      </section>

      <section
        id="what"
        aria-labelledby="what-heading"
        class="scroll-mt-24 space-y-3 leading-7"
      >
        <h2
          id="what-heading"
          class="text-2xl font-bold text-ink-950"
        >
          What Formy does
        </h2>
        <ul class="list-disc space-y-2 ps-6">
          <li>Builds a form from a Hebrew template, from a description you type in Hebrew to the AI form builder, or from an existing paper, PDF or Word form you upload. You check the draft in the editor before you publish.</li>
          <li>Conditional logic, calculated fields, required fields and multi-page forms.</li>
          <li>Shares a form as a link, a QR code or an embed on your website.</li>
          <li>Keeps every response in a table you can search and export to Excel or CSV, with a PDF of each response.</li>
          <li>Collects signatures inside the form, and sends a document to several people to sign in an order you set.</li>
          <li>Connects to Google Sheets, webhooks and Make on every plan; the plan each other connection needs is on the capabilities page.</li>
        </ul>
      </section>

      <section
        id="signature"
        aria-labelledby="signature-heading"
        class="scroll-mt-24 space-y-3 leading-7"
      >
        <h2
          id="signature-heading"
          class="text-2xl font-bold text-ink-950"
        >
          E-signatures, and their legal level
        </h2>
        <p>
          A signature field works inside the form on every plan, Free included ({{ freeSignedLimit }} signed documents a calendar month on Free). The signer signs on screen in the browser, on a phone or a computer, with nothing to install. A signing round passes one document to signers and approvers in a set order, with automatic email reminders, and an uploaded PDF can be signed on its own pages.
        </p>
        <p>
          Each signature is kept with an evidence trail: the server time, the IP address and browser, a SHA-256 fingerprint of the answers, each signer's consent and a hash-chained audit log. New forms add a completion certificate to the PDF by default.
        </p>
        <p
          class="rounded-lg border border-brand-200 bg-white p-4"
          data-testid="hebrew-form-builder-legal"
        >
          Israel's Electronic Signature Law, 5761-2001, recognizes three levels: an electronic signature, a secure electronic signature, and a certified electronic signature, which relies on a certificate from a registered certification authority. Formy provides the first level, an ordinary electronic signature with an evidence trail. Formy is not a certification authority and does not produce a certified electronic signature, and its optional one-time code shows access to a mailbox or phone, not a person's identity. Formy does not promise that a particular authority or recipient will accept a document; check what your document requires with a qualified adviser.
        </p>
        <p>
          In Hebrew:
          <NuxtLink
            to="/features/digital-signature"
            lang="he"
            class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
          >חתימה דיגיטלית ב-Formy</NuxtLink>.
        </p>
      </section>

      <section
        id="hebrew"
        aria-labelledby="hebrew-heading"
        class="scroll-mt-24 space-y-3 leading-7"
      >
        <h2
          id="hebrew-heading"
          class="text-2xl font-bold text-ink-950"
        >
          What is Hebrew and Israeli about the forms
        </h2>
        <ul class="list-disc space-y-2 ps-6">
          <li>A new form reads right to left, and the PDF of each response follows the form's direction. You can switch a form to English, left to right.</li>
          <li>Dates show as day/month/year, and times on a 24-hour clock unless you set a field to 12 hours.</li>
          <li>On a Hebrew form the phone field opens on Israel's +972 country code.</li>
          <li>Ready input masks for Israeli formats: a mobile number (999-999-9999), a landline (99-999-9999), a 9-digit ID number and a 7-digit postal code. A mask checks the format. On a field named or masked as an ID number, nine digits whose check digit fails get a gentle note under the field; the note does not block the submission.</li>
          <li>Form templates written in Hebrew.</li>
        </ul>
      </section>

      <section
        id="pricing"
        aria-labelledby="pricing-heading"
        class="scroll-mt-24 space-y-3 leading-7"
      >
        <h2
          id="pricing-heading"
          class="text-2xl font-bold text-ink-950"
        >
          Prices, in shekels
        </h2>
        <p>
          As of {{ verifiedLabel }}. The price is the final amount charged; no VAT is added at checkout. Paddle processes payments as Merchant of Record, so the invoice is Paddle's, not an Israeli tax invoice. Forms, and responses that need no signature, are unlimited on every plan.
        </p>
        <div class="overflow-x-auto rounded-lg border border-ink-100 bg-white">
          <table class="w-full min-w-[34rem] text-start text-sm">
            <caption class="sr-only">
              Formy plans and prices in Israeli new shekels
            </caption>
            <thead class="bg-surface-sunken text-ink-700">
              <tr>
                <th
                  scope="col"
                  class="px-4 py-3 text-start font-semibold"
                >
                  Plan
                </th>
                <th
                  scope="col"
                  class="px-4 py-3 text-start font-semibold"
                >
                  Billed monthly
                </th>
                <th
                  scope="col"
                  class="px-4 py-3 text-start font-semibold"
                >
                  Billed annually
                </th>
                <th
                  scope="col"
                  class="px-4 py-3 text-start font-semibold"
                >
                  Signed documents
                </th>
                <th
                  scope="col"
                  class="px-4 py-3 text-start font-semibold"
                >
                  Members included
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in priceRows"
                :key="row.key"
                class="border-t border-ink-100"
              >
                <th
                  scope="row"
                  class="px-4 py-3 text-start font-semibold text-ink-900"
                >
                  {{ row.name }}
                </th>
                <td class="px-4 py-3">
                  {{ row.monthly }}
                </td>
                <td class="px-4 py-3">
                  {{ row.yearly }}
                </td>
                <td class="px-4 py-3">
                  {{ row.signed }}
                </td>
                <td class="px-4 py-3">
                  {{ row.seats }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="text-sm text-ink-600">
          Billed annually is the monthly price when you pay for a year; on annual billing the year's signed documents are pooled. Unlimited has no signed-document or member quota and is priced by quote. The full comparison, with what each plan unlocks, is on the
          <NuxtLink
            to="/pricing"
            class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
          >pricing page</NuxtLink>
          (in Hebrew).
        </p>
      </section>

      <section
        id="data"
        aria-labelledby="data-heading"
        class="scroll-mt-24 space-y-3 leading-7"
      >
        <h2
          id="data-heading"
          class="text-2xl font-bold text-ink-950"
        >
          Where the data is
        </h2>
        <ul class="list-disc space-y-2 ps-6">
          <li>The Formy application and its database run on Amazon Web Services in the us-east-1 region, in the United States. There is no option to choose storage in Israel or the European Union.</li>
          <li>Traffic between your browser and Formy is encrypted with TLS 1.2 or later, data is encrypted at rest, and encrypted automatic backups are kept for 7 days.</li>
          <li>No third-party penetration test has been done.</li>
        </ul>
        <p>
          The same facts, in Hebrew, are on
          <NuxtLink
            to="/about#data"
            class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
          >the about page</NuxtLink>,
          in the
          <NuxtLink
            to="/privacy-policy"
            class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
          >privacy policy</NuxtLink>,
          which also lists the other services data is sent to, and in the
          <NuxtLink
            to="/security-policy"
            class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
          >security policy</NuxtLink>.
        </p>
      </section>

      <section
        id="language"
        aria-labelledby="language-heading"
        class="scroll-mt-24 space-y-3 leading-7"
      >
        <h2
          id="language-heading"
          class="text-2xl font-bold text-ink-950"
        >
          The product is in Hebrew
        </h2>
        <p>
          The editor, the dashboard, the help center and the guides are in Hebrew, and there is no English version of the admin interface. The people who fill in a form see it in the form's own language. The
          <NuxtLink
            to="/developers"
            class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
          >developer docs</NuxtLink>
          (API, webhooks, embedding and the MCP server) are in English.
        </p>
        <p>
          Formy is operated by CodePal, an Israeli VAT-registered business, and was founded in April 2026 by Tomer Gal and Adva Bar. Questions in English are welcome at
          <a
            href="mailto:support@formy.co.il"
            class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
          >support@formy.co.il</a>.
        </p>
      </section>

      <section
        aria-labelledby="more-heading"
        class="space-y-3 leading-7"
      >
        <h2
          id="more-heading"
          class="text-2xl font-bold text-ink-950"
        >
          More, in Hebrew
        </h2>
        <ul class="grid gap-3 sm:grid-cols-2">
          <li
            v-for="link in MORE_LINKS"
            :key="link.to"
          >
            <NuxtLink
              :to="link.to"
              class="block min-h-12 rounded-lg border border-ink-100 bg-white p-4 hover:border-brand-300"
            >
              <span class="font-semibold text-ink-900">{{ link.label }}</span>
              <span class="mt-1 block text-sm text-ink-600">{{ link.description }}</span>
            </NuxtLink>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors.js'
import { FORMY_DESCRIPTION_EN } from '~/data/formy-entity.js'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix.js'
import { englishDateLabel } from '~/lib/seo/content-provenance-note.js'

const PAGE_PATH = '/hebrew-form-builder'
const PAGE_NAME = 'Hebrew form builder'
// Written and checked against the code, the plan configuration and production
// on the day it was published (docs/seo/briefs/hebrew-form-builder.md).
const PAGE_PUBLISHED_AT = '2026-11-26'
const PAGE_VERIFIED_AT = '2026-11-26'

const MORE_LINKS = [
  { to: '/pricing', label: 'Pricing', description: 'Every plan and what it unlocks.' },
  { to: '/templates', label: 'Templates', description: 'Hebrew form templates, by type and by field.' },
  { to: '/compare', label: 'Comparisons', description: 'Formy next to other form and signing tools, each fact dated.' },
  { to: '/about', label: 'About Formy', description: 'The facts sheet: who runs Formy, prices, signature level and data.' },
  { to: '/features', label: 'All capabilities', description: 'What Formy does, by job and by plan, and what it does not do.' },
  { to: '/developers', label: 'Developer docs (English)', description: 'The API, webhooks, embedding and the MCP server.' },
]

definePageMeta({
  layout: 'developers',
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

// An English page: the whole document says so, and the layout marks the
// site's Hebrew navigation and footer as Hebrew.
useHead({ htmlAttrs: { lang: 'en', dir: 'ltr' } })

const runtimeConfig = useRuntimeConfig()
const publicAssetUrl = usePublicAssetUrl()
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}${PAGE_PATH}` : PAGE_PATH))
const author = TOMER_GAL
const authorName = author.alternateName || author.name
const authorRole = `${author.jobTitle} of Formy`
const publishedLabel = englishDateLabel(PAGE_PUBLISHED_AT)
const verifiedLabel = englishDateLabel(PAGE_VERIFIED_AT)

const { isAuthenticated, isLocalActorMode } = useCurrentActor()
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })
const cta = computed(() => (shouldGoDashboard.value
  ? { to: '/home', label: 'Open Formy' }
  : { to: { name: 'register', query: { ref: 'hebrew-form-builder' } }, label: 'Create a free account' }))

// The prices are read from the plan matrix (the mirror of api/config/plans.php
// that test/unit/formy-facts.test.ts holds to it), never typed here.
const shekels = (amount) => `₪${new Intl.NumberFormat('en-US').format(amount)}`
const count = (value) => new Intl.NumberFormat('en-US').format(value)
const { tiers, tier_order: tierOrder } = FALLBACK_PLAN_MATRIX
const freeSignedLimit = tiers.free.limits.signed_submissions_limit
const priceRows = tierOrder.map((key) => {
  const tier = tiers[key]
  const quoted = tier.price.monthly === null
  const free = tier.price.monthly === 0
  const signed = tier.limits.signed_submissions_limit
  return {
    key,
    name: tier.name,
    monthly: quoted ? 'By quote' : (free ? '₪0' : `${shekels(tier.price.monthly)} a month`),
    yearly: quoted ? 'By quote' : (free ? '₪0' : `${shekels(tier.price.yearly)} a month`),
    signed: signed === null
      ? 'No quota'
      : `${count(signed)} a ${tier.limits.signed_submissions_window === 'month' ? 'calendar month' : 'month'}`,
    seats: tier.limits.included_seats === null ? 'No quota' : count(tier.limits.included_seats),
  }
})

const seoTitle = 'Hebrew Form Builder with E-Signatures | Formy'
const seoDescription = 'Formy is an Israeli, Hebrew-first form builder with built-in e-signatures: right-to-left forms and PDFs, Israeli phone formats, prices in shekels.'

useOpnSeoMeta({
  title: seoTitle,
  description: seoDescription,
  canonical: canonicalUrl,
  ogLocale: 'en_US',
  ogImage: '/img/social-preview.jpg',
  breadcrumbs: [
    { name: 'Formy', url: '/' },
    { name: PAGE_NAME, url: PAGE_PATH },
  ],
  extraJsonLd: computed(() => [
    {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      '@id': `${canonicalUrl.value}#webpage`,
      url: canonicalUrl.value,
      name: 'Hebrew form builder with built-in e-signatures',
      description: seoDescription,
      inLanguage: 'en',
      datePublished: PAGE_PUBLISHED_AT,
      dateModified: PAGE_VERIFIED_AT,
      author: authorPersonJsonLd(author, seoOrigin.value, { image: 'avatar' }),
      ...(seoOrigin.value
        ? {
            isPartOf: { '@id': `${seoOrigin.value}/#website` },
            publisher: { '@id': `${seoOrigin.value}/#organization` },
            about: { '@id': `${seoOrigin.value}/#software-application` },
          }
        : {}),
    },
  ]),
})
</script>
