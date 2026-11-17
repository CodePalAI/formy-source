<template>
  <div :dir="direction" class="flex flex-1 flex-col">
    <!-- The page owns its <main> (layouts/templates.vue). TemplatePageFooter
         and the sticky action sit after it: the custom-build form and the
         site footer are the same on every template page, not this page's
         content. The content below keeps its indentation to keep history
         readable. -->
    <main
      id="main"
      tabindex="-1"
      class="flex-1"
    >
    <Breadcrumb
      v-if="localizedTemplate"
      :path="breadcrumbs"
    >
      <template #left>
        <div
          v-if="showAuthenticatedCtas && canEditTemplate"
          class="ms-5"
        >
          <UButton
            color="neutral"
            size="sm"
            @click.prevent="showFormTemplateModal = true"
            :label="$t('templates_page.edit_template')"
          />
          <form-template-modal
            v-if="form"
            :form="form"
            :template="template"
            :show="showFormTemplateModal"
            @close="showFormTemplateModal = false"
          />
        </div>
      </template>
      <template #right>
        <TrackClick
          v-if="showAuthenticatedCtas && canEditTemplate"
          name="copy_template_button_clicked"
          class="me-5"
        >
          <UButton
            size="sm"
            variant="outline"
            @click.prevent="copyTemplateUrl"
            :label="$t('templates_page.copy_url')"
          />
        </TrackClick>
        <TrackClick
          v-if="templateDownloadUrl"
          name="template_download_button_clicked"
          class="me-5"
        >
          <UButton
            :color="isDownloadPrimaryTemplate && !templateOnlineService ? 'primary' : 'neutral'"
            size="sm"
            :variant="isDownloadPrimaryTemplate && !templateOnlineService ? 'solid' : 'outline'"
            :href="templateDownloadUrl"
            target="_blank"
            external
            leading-icon="i-heroicons-arrow-down-tray"
            :label="templateDownloadLabel"
          />
        </TrackClick>
        <TrackClick
          name="use_template_button_clicked"
          class="me-5"
        >
          <UButton
            size="sm"
            :color="isDownloadPrimaryTemplate ? 'neutral' : 'primary'"
            :variant="isDownloadPrimaryTemplate ? 'outline' : 'solid'"
            :to="templateFillCtaTo"
            :href="templateFillCtaHref"
            :target="templateFillCtaTarget"
            :external="isExternalTemplateFillCta"
            :label="templateFillCtaLabel"
          />
        </TrackClick>
      </template>
    </Breadcrumb>

    <div
      v-if="isTemplateLoading && !templateUnavailable"
      role="status"
      class="flex min-h-64 flex-col items-center justify-center gap-3 py-12 text-neutral-500"
      data-testid="template-detail-loading"
    >
      <Loader class="h-8 w-8" aria-hidden="true" />
      <span>{{ $t('common.loading') }}</span>
    </div>
    <section
      v-else-if="templateUnavailable"
      role="alert"
      class="mx-auto my-12 flex w-full max-w-3xl flex-col items-center gap-3 rounded-xl border border-red-200 bg-red-50/50 px-6 py-10 text-center"
      data-testid="template-detail-error"
    >
      <h1 class="text-xl font-semibold text-neutral-900">{{ $t('templates_page.load_error') }}</h1>
      <p class="text-sm text-neutral-600">{{ $t('common.load_error_description') }}</p>
      <UButton
        color="neutral"
        variant="outline"
        icon="i-heroicons-arrow-path"
        :label="$t('common.retry')"
        :loading="templateFetching"
        @click="refetchTemplate"
      />
    </section>
    <TemplateNotFound
      v-else-if="isTemplateNotFound"
      :title="$t('templates_page.not_found_title')"
      :description="$t('templates_page.not_found_description')"
    />
    <template v-else-if="localizedTemplate">
      <section class="relative border-b bg-neutral-50 pt-8 pb-[250px] sm:pt-16">
        <div class="px-4 mx-auto sm:px-6 lg:px-8 max-w-7xl">
          <!-- The text and its action come first in the DOM, so a phone shows
               the decision before the cover image and the reading order puts
               the heading first. The row direction keeps the desktop layout:
               copy on the reading-start side, cover on the other. A template
               with no cover or hero video has no header image: its text is
               centred, and on a phone the form's own picture below is the
               first image (docs/seo/images/README.md, "The template header"). -->
          <div
            :class="[
              'flex flex-col items-center justify-center max-w-5xl gap-6 mx-auto md:gap-12',
              isRtl ? 'md:flex-row' : 'md:flex-row-reverse',
            ]"
          >
            <div
              :class="templateHeaderMedia ? 'flex-1 text-center md:text-start relative' : 'w-full max-w-3xl text-center relative'"
            >
              <h1
                class="text-[1.75rem] font-bold leading-tight text-balance text-neutral-900 sm:text-4xl"
              >
                {{ templateHeading }}
              </h1>
              <p
                class="mt-2 text-base font-normal text-neutral-600 sm:text-lg"
                :class="!templateHeaderMedia && 'text-balance'"
              >
                {{ cleanQuotes(templateLead) }}
              </p>
              <p
                v-if="templateSourceReview || templateGuideAuthor"
                class="mt-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-sm"
                :class="templateHeaderMedia && 'md:justify-start'"
              >
                <span
                  v-if="templateGuideAuthor"
                  class="inline-flex items-center gap-2 text-neutral-600"
                  data-testid="template-guide-byline"
                >
                  <picture class="flex shrink-0">
                    <source :srcset="publicAssetUrl(templateGuideAuthor.photo.avatarWebp)" type="image/webp">
                    <img
                      :src="publicAssetUrl(templateGuideAuthor.photo.avatarJpg)"
                      alt=""
                      width="24"
                      height="24"
                      class="h-6 w-6 rounded-full object-cover"
                      decoding="async"
                      fetchpriority="low"
                    >
                  </picture>
                  <span>
                    מאת
                    <NuxtLink
                      :to="templateGuideAuthor.path"
                      rel="author"
                      class="font-semibold text-neutral-800 underline decoration-neutral-300 underline-offset-4 hover:text-neutral-900 hover:decoration-neutral-500"
                    >{{ templateGuideAuthor.name }}</NuxtLink>, {{ templateGuideAuthor.role }}
                  </span>
                </span>
                <OwnerReviewNote
                  v-if="templateGuideAuthor"
                  tag="span"
                  class="text-neutral-600"
                />
                <a
                  v-if="templateSourceReview?.sourceUrl"
                  :href="templateSourceReview.sourceUrl"
                  target="_blank"
                  rel="noopener"
                  class="inline-flex min-h-11 items-center gap-1 text-neutral-600 underline decoration-neutral-300 underline-offset-4 hover:text-neutral-900 hover:decoration-neutral-500"
                  title="קישור למקור הרשמי אינו מעיד על בדיקה או אישור של התבנית בידי הרשות. לפני שימוש יש לבדוק את הדרישות במקור הרשמי."
                  data-testid="template-official-source"
                >
                  <UIcon
                    name="i-heroicons-link"
                    class="h-4 w-4 text-neutral-500"
                    aria-hidden="true"
                  />
                  {{ templateSourceReview.sourceText }}<span class="sr-only"> (נפתח בכרטיסייה חדשה)</span>
                </a>
                <span
                  v-else-if="templateSourceReview?.sourceText"
                  class="inline-flex items-center gap-1 text-neutral-500"
                  title="קישור למקור הרשמי אינו מעיד על בדיקה או אישור של התבנית בידי הרשות. לפני שימוש יש לבדוק את הדרישות במקור הרשמי."
                >
                  <UIcon
                    name="i-heroicons-link"
                    class="h-4 w-4 text-neutral-500"
                    aria-hidden="true"
                  />
                  {{ templateSourceReview.sourceText }}
                </span>
                <span
                  v-if="templateSourceReview?.updatedText"
                  class="text-neutral-500"
                >
                  עודכן {{ templateSourceReview.updatedText }}
                </span>
              </p>
              <div
                v-if="isDownloadPrimaryTemplate"
                class="mt-6 flex w-full flex-col items-center justify-center gap-3 sm:flex-row sm:flex-wrap"
                :class="templateHeaderMedia && 'md:justify-start'"
              >
                <!-- The government's own online service comes first where
                     the page override names one (online_service); the PDF
                     is then the second way to file. -->
                <TrackClick
                  v-if="templateOnlineService"
                  name="template_online_service_button_clicked_hero"
                  class="w-full sm:w-auto"
                >
                  <UButton
                    class="w-full justify-center sm:w-auto min-h-12"
                    color="primary"
                    size="lg"
                    :href="templateOnlineService.url"
                    target="_blank"
                    external
                    trailing-icon="i-heroicons-arrow-top-right-on-square"
                    :label="templateOnlineService.label"
                  />
                </TrackClick>
                <TrackClick
                  name="template_download_button_clicked_hero"
                  class="w-full sm:w-auto"
                >
                  <UButton
                    class="w-full justify-center sm:w-auto min-h-12"
                    :color="templateOnlineService ? 'neutral' : 'primary'"
                    :variant="templateOnlineService ? 'outline' : 'solid'"
                    size="lg"
                    :href="templateDownloadUrl"
                    target="_blank"
                    external
                    leading-icon="i-heroicons-arrow-down-tray"
                    :label="templateDownloadLabel"
                  />
                </TrackClick>
                <TrackClick
                  name="use_template_button_clicked_hero"
                  class="w-full sm:w-auto"
                >
                  <UButton
                    class="w-full justify-center sm:w-auto min-h-12"
                    color="neutral"
                    size="lg"
                    variant="outline"
                    :to="templateFillCtaTo"
                    :href="templateFillCtaHref"
                    :target="templateFillCtaTarget"
                    :external="isExternalTemplateFillCta"
                    :label="templateFillCtaLabel"
                  />
                </TrackClick>
              </div>
              <div
                v-else
                ref="heroUseCta"
                class="mt-5 flex w-full flex-col items-center gap-2"
                :class="templateHeaderMedia && 'md:items-start'"
                data-testid="template-hero-cta"
              >
                <TrackClick
                  name="use_template_button_clicked_hero"
                  class="w-full sm:w-auto"
                >
                  <UButton
                    class="w-full justify-center sm:w-auto min-h-12"
                    color="primary"
                    size="lg"
                    :to="templateFillCtaTo"
                    :href="templateFillCtaHref"
                    :target="templateFillCtaTarget"
                    :external="isExternalTemplateFillCta"
                    :label="templateFillCtaLabel"
                  />
                </TrackClick>
                <p
                  v-if="hasHebrewTemplateStructure && !isExternalTemplateFillCta"
                  class="text-sm text-neutral-600"
                >
                  {{ freePlanNote }}
                </p>
              </div>
              <p
                v-if="templatePdfEditionNote"
                class="mt-3 text-sm text-neutral-500"
              >
                {{ templatePdfEditionNote }}
              </p>
              <template-tags
                :template="localizedTemplate"
                :display-all="true"
                class="flex flex-wrap items-center justify-center gap-3 mt-5"
                :class="templateHeaderMedia && 'md:justify-start'"
              />
            </div>

            <TemplateVideo
              v-if="templateVideo?.placement === 'hero'"
              :video="templateVideo"
              variant="hero"
            />
            <div
              v-else-if="templateHeroCover"
              class="aspect-[16/9] shrink-0 rounded-lg shadow-xs overflow-hidden group w-full max-w-sm relative md:aspect-[4/3]"
            >
              <picture class="contents">
                <source
                  v-for="source in templateHeroCover.sources"
                  :key="source.type"
                  :type="source.type"
                  :srcset="source.srcset"
                  :sizes="source.sizes"
                >
                <img
                  class="object-cover w-full h-full transition-transform duration-200 motion-safe:group-hover:scale-110 absolute inset-0"
                  :src="templateHeroCover.src"
                  :srcset="templateHeroCover.srcset"
                  :sizes="templateHeroCover.sizes"
                  :alt="templateCover.alt"
                  :width="templateHeroCover.width"
                  :height="templateHeroCover.height"
                  fetchpriority="high"
                  loading="eager"
                  data-testid="template-hero-cover"
                >
              </picture>
            </div>
          </div>
        </div>
      </section>

      <!-- On a phone the live preview runs the full width of the screen, as the
           form itself does for a respondent, so its fields have the same room
           as the real form and the form's picture (docs/seo/images/README.md).
           From sm up it sits in a padded card. -->
      <section v-if="!isForm101Template" class="w-full max-w-5xl relative mx-auto sm:px-6 lg:px-8 -mt-[210px]">
        <div
          class="py-4 mx-auto bg-white shadow-lg sm:p-6 lg:p-8 sm:rounded-xl sm:ring sm:ring-inset sm:ring-neutral-200 isolate"
        >
          <p class="px-4 text-sm font-medium text-center text-neutral-600 -mt-2 mb-2 sm:px-0">
            {{ hasHebrewTemplateStructure ? $t('templates_page.preview_demo_caption') : $t('templates_page.preview_unavailable_title') }}
          </p>
          <div class="mb-4">
            <div
              ref="templatePreviewParent"
              class="border-y bg-white dark:bg-notion-dark w-full shadow-xs transition-all overflow-y-auto flex flex-col sm:border sm:rounded-lg"
            >
              <div
                v-if="hasHebrewTemplateStructure"
                :class="[
                  'flex flex-col',
                  form?.presentation_style === 'focused'
                    ? 'h-[650px] sm:h-[830px]'
                    : (isPreviewCollapsed ? '' : 'min-h-[520px]'),
                ]"
              >
                <!-- A long template shows about one screen of the real form.
                     The clipped part is inert, so keyboard and screen-reader
                     users reach the disclosure button instead of fields they
                     cannot see; a tap anywhere on the preview opens it too.
                     The height is fixed from the structure, so the server
                     render and the hydrated form take the same space. -->
                <div
                  :class="[
                    'relative flex grow flex-col',
                    isPreviewCollapsed ? 'h-[32rem] cursor-pointer overflow-hidden sm:h-[40rem]' : '',
                  ]"
                  data-testid="template-preview-clip"
                  @click="isPreviewCollapsed && expandPreview()"
                >
                  <div
                    id="template-preview-form"
                    ref="templatePreviewForm"
                    class="flex grow flex-col focus:outline-none"
                    role="group"
                    :aria-label="$t('templates_page.preview_group_label')"
                    :aria-busy="livePreviewPainted ? undefined : 'true'"
                    tabindex="-1"
                    :inert="isPreviewCollapsed || undefined"
                  >
                    <template v-if="isClientMounted">
                      <OpenCompleteForm
                        :key="previewFormKey"
                        ref="open-complete-form"
                        :form="form"
                        :mode="FormMode.TEMPLATE"
                        :dark-mode="darkMode"
                        class="w-full grow min-h-0"
                      >
                        <template #before-submit>
                          <p
                            class="mb-1 text-center text-sm text-neutral-600 dark:text-neutral-300"
                            data-template-preview-note
                          >
                            {{ $t('templates_page.preview_demo_submit_note') }}
                          </p>
                        </template>
                        <!-- Demo submit ends with a purpose-built success state:
                             it makes clear nothing was actually sent and invites the
                             visitor to create their own copy of this template. -->
                        <template #after-submit="{ restart }">
                          <TemplateDemoSuccess
                            :use-template-to="createFormWithTemplateUrl"
                            :template-slug="localizedTemplate.slug"
                            :free-submission-limit="freeSubmissionLimit"
                            :collects-signatures="templateCollectsSignatures"
                            @restart="restart"
                          />
                        </template>
                      </OpenCompleteForm>
                    </template>
                    <div
                      v-else
                      class="w-full grow min-h-0 bg-white"
                      :class="previewStandIn && 'hidden sm:block'"
                    />
                    <!-- On a phone the server box shows the form's own picture
                         until the live form has painted: the template figure
                         further down, which pictures this very form, at the
                         screen's width. It is the first image there, so it
                         loads first; from sm up the picture takes the empty
                         source and fetches nothing. The figure below carries
                         the description, so this copy is silent. -->
                    <div
                      v-if="previewStandIn"
                      class="pointer-events-none bg-white transition-opacity duration-150 ease-linear sm:hidden"
                      :class="[
                        isClientMounted && 'absolute inset-0 overflow-hidden',
                        livePreviewPainted && 'opacity-0',
                      ]"
                      data-testid="template-preview-stand-in"
                    >
                      <picture>
                        <source
                          :media="PREVIEW_STAND_IN_WIDE"
                          :srcset="EMPTY_IMAGE"
                        >
                        <source
                          v-for="source in previewStandIn.sources"
                          :key="source.type"
                          :type="source.type"
                          :srcset="source.srcset"
                          :sizes="source.sizes"
                        >
                        <img
                          :src="previewStandIn.src"
                          :srcset="previewStandIn.srcset"
                          :sizes="previewStandIn.sizes"
                          :width="previewStandIn.width"
                          :height="previewStandIn.height"
                          alt=""
                          loading="eager"
                          fetchpriority="high"
                          class="block h-auto w-full"
                        >
                      </picture>
                    </div>
                  </div>
                  <div
                    v-if="isPreviewCollapsed"
                    class="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-white via-white/90 to-transparent dark:from-notion-dark dark:via-notion-dark/90"
                    aria-hidden="true"
                  />
                  <!-- Tapping the picture does nothing until the form is live;
                       on a slow phone, after a moment, this says why. It sits at
                       the top of the preview, the part the first screen shows. -->
                  <p
                    v-if="previewStandIn && !livePreviewPainted"
                    class="template-preview-loading pointer-events-none absolute inset-x-0 top-2.5 flex justify-center sm:hidden"
                    aria-hidden="true"
                  >
                    <span class="rounded-full border border-transparent bg-white px-3 py-1 text-sm text-neutral-600 shadow-sm ring-1 ring-neutral-900/10">
                      {{ $t('templates_page.preview_loading') }}
                    </span>
                  </p>
                </div>
                <div
                  v-if="isPreviewCollapsed"
                  class="relative flex justify-center px-4 pb-5 pt-1"
                >
                  <UButton
                    color="neutral"
                    variant="outline"
                    size="lg"
                    class="min-h-11"
                    trailing-icon="i-heroicons-chevron-down-20-solid"
                    aria-controls="template-preview-form"
                    aria-expanded="false"
                    :label="$t('templates_page.preview_show_all', { count: templatePreview.fieldCount })"
                    data-testid="template-preview-expand"
                    @click.stop="expandPreview({ focus: true })"
                  />
                </div>
              </div>
              <div
                v-else
                class="flex min-h-[320px] flex-col items-center justify-center px-6 py-12 text-center"
              >
                <span class="flex h-12 w-12 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                  <UIcon name="i-heroicons-document-text" class="h-6 w-6" aria-hidden="true" />
                </span>
                <p class="mt-4 max-w-md text-base font-semibold text-ink-900">
                  {{ $t('templates_page.preview_unavailable_title') }}
                </p>
                <p class="mt-2 max-w-lg text-sm leading-6 text-ink-600">
                  {{ $t('templates_page.preview_unavailable_description') }}
                </p>
              </div>
            </div>
          </div>
        </div>

        <div class="absolute bottom-0 translate-y-full inset-x-0">
          <div
            ref="previewEndCta"
            class="px-4 mx-auto sm:px-6 lg:px-8 max-w-7xl -mt-[20px]"
          >
            <div class="flex items-center justify-center">
              <div class="mx-auto w-full max-w-[360px] space-y-2">
                <template v-if="isDownloadPrimaryTemplate && !templateOnlineService">
                  <TrackClick name="template_download_button_clicked">
                    <UButton
                      block
                      class="min-h-12"
                      color="primary"
                      :href="templateDownloadUrl"
                      target="_blank"
                      external
                      leading-icon="i-heroicons-arrow-down-tray"
                      :label="templateDownloadLabel"
                    />
                  </TrackClick>
                  <TrackClick name="use_template_button_clicked">
                    <UButton
                      block
                      class="min-h-12"
                      color="neutral"
                      variant="outline"
                      :to="templateFillCtaTo"
                      :href="templateFillCtaHref"
                      :target="templateFillCtaTarget"
                      :external="isExternalTemplateFillCta"
                      :label="templateFillCtaLabel"
                    />
                  </TrackClick>
                </template>
                <template v-else>
                  <TrackClick name="use_template_button_clicked">
                    <UButton
                      block
                      class="min-h-12"
                      :to="templateFillCtaTo"
                      :href="templateFillCtaHref"
                      :target="templateFillCtaTarget"
                      :external="isExternalTemplateFillCta"
                      :label="templateFillCtaLabel"
                    />
                  </TrackClick>
                  <TrackClick
                    v-if="templateDownloadUrl"
                    name="template_download_button_clicked"
                  >
                    <UButton
                      block
                      class="min-h-12"
                      color="neutral"
                      variant="outline"
                      :href="templateDownloadUrl"
                      target="_blank"
                      external
                      leading-icon="i-heroicons-arrow-down-tray"
                      :label="templateDownloadLabel"
                    />
                  </TrackClick>
                </template>
              </div>
            </div>
            <div class="flex items-center justify-center">
              <ul class="text-start mx-auto text-neutral-500 text-xs mt-4 space-y-1">
                <li class="flex items-center gap-1.5">
                  <LandingIcon
                    name="check"
                    class="h-3.5 w-3.5 shrink-0 text-emerald-600"
                    :stroke-width="2.6"
                  />
                  <span>{{ freePlanNote }}</span>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      <section class="pt-20 pb-12 bg-white sm:pb-16">
        <div class="px-4 mx-auto sm:px-6 lg:px-8 max-w-7xl">
          <!-- A template's own data files add its tutorial video right after
               the form preview and its sources after the FAQ. A page without
               them renders this block exactly as before. -->
          <TemplatePageInsert>
            <template
              v-if="templateVideo && templateVideo.placement !== 'hero'"
              #before
            >
              <div class="max-w-4xl mx-auto mt-16">
                <TemplateVideo :video="templateVideo" />
              </div>
            </template>
            <template
              v-if="templateSources.length"
              #after
            >
              <div class="max-w-4xl mx-auto mt-12 sm:mt-16">
                <TemplateSources :sources="templateSources" />
              </div>
            </template>
            <div
              class="max-w-4xl mx-auto mt-16 space-y-12 sm:mt-16 sm:space-y-16"
            >
              <TemplateCapabilityChips
                v-if="templateChips.length || templateQuestionCap"
                :chips="templateChips"
                :question-cap="templateQuestionCap"
              />

              <section
                v-if="enhancedTemplateConfig?.facts?.length"
                :aria-labelledby="enhancedTemplateConfig.ariaId"
                class="border-y border-brand-100 bg-brand-50/50 py-5 text-start text-sm text-neutral-700 sm:py-6"
              >
                <h2
                  :id="enhancedTemplateConfig.ariaId"
                  class="px-1 text-lg font-bold text-neutral-900"
                >
                  {{ enhancedTemplateConfig.title }}
                </h2>
                <dl class="mt-4 grid gap-4 sm:grid-cols-2">
                  <div
                    v-for="fact in enhancedTemplateConfig.facts"
                    :key="fact.label"
                    class="border-s-2 border-brand-200 ps-4"
                  >
                    <dt class="text-xs font-semibold uppercase tracking-wider text-brand-700">
                      {{ fact.label }}
                    </dt>
                    <dd class="mt-2 leading-6 text-neutral-700">
                      {{ fact.value }}
                    </dd>
                  </div>
                </dl>
              </section>

              <div
                v-if="resolvedJumpLinks.length"
                class="rounded-lg border border-neutral-200 bg-neutral-50 p-4 text-sm text-neutral-700"
              >
                <p class="font-semibold text-neutral-900">
                  {{ enhancedTemplateConfig.jumpLabel }}
                </p>
                <div class="mt-3 flex flex-wrap gap-2">
                  <template v-if="isForm101Template">
                    <button
                      v-for="link in resolvedJumpLinks"
                      :key="link.href"
                      type="button"
                      class="inline-flex min-h-9 items-center rounded-full border border-neutral-200 bg-white px-3 py-1.5 text-xs font-semibold text-brand-700 transition-colors hover:border-brand-300 hover:text-brand-800"
                      @click="scrollToTemplateSection(link.href)"
                    >
                      {{ link.label }}
                    </button>
                  </template>
                  <template v-else>
                    <a
                      v-for="link in resolvedJumpLinks"
                      :key="link.href"
                      :href="link.href"
                      class="inline-flex min-h-9 items-center rounded-full border border-neutral-200 bg-white px-3 py-1.5 text-xs font-semibold text-brand-700 transition-colors hover:border-brand-300 hover:text-brand-800"
                    >
                      {{ link.label }}
                    </a>
                  </template>
                </div>
              </div>

              <Form101EmployerPacket v-if="isForm101Template" />

              <div
                v-if="templateDescriptionPieces"
                class="space-y-6"
              >
                <template
                  v-for="(piece, pieceIndex) in templateDescriptionPieces"
                  :key="pieceIndex"
                >
                  <div
                    class="nf-text template-description"
                    v-html="piece.html"
                  />
                  <PageImageFigure
                    v-for="bodyFigure in piece.figures"
                    :key="bodyFigure.id"
                    :figure="bodyFigure"
                    frame="plain"
                    :sizes="templateBodyFigureLayout(bodyFigure).sizes"
                    :class="templateBodyFigureLayout(bodyFigure).class"
                    :style="templateBodyFigureLayout(bodyFigure).style"
                  />
                </template>
              </div>
              <div
                v-else
                class="nf-text template-description"
                v-html="safeTemplateDescription"
              />

              <PageImageFigure
                v-if="templateFigure"
                :figure="templateFigure"
                frame="phone"
              />

              <section
                v-if="activeHowTo?.step?.length"
                id="howto"
                aria-labelledby="howto-heading"
                class="rounded-2xl border border-brand-100 bg-brand-50/40 p-6 text-start sm:p-8"
              >
                <h2
                  id="howto-heading"
                  class="text-xl font-bold tracking-tight text-neutral-900 sm:text-2xl"
                >
                  {{ activeHowTo.name }}
                </h2>
                <p
                  v-if="activeHowTo.description"
                  class="mt-3 text-base leading-7 text-neutral-700"
                >
                  {{ activeHowTo.description }}
                </p>
                <p
                  v-if="activeHowTo.supply?.length"
                  class="mt-3 text-sm leading-6 text-neutral-600"
                >
                  <span class="font-semibold text-neutral-800">מה כדאי להכין: </span>
                  {{ activeHowTo.supply.map((item) => item.name).join(' · ') }}
                </p>
                <p
                  v-if="activeHowToTotalTimeLabel"
                  class="mt-2 text-sm font-medium text-brand-700"
                >
                  {{ activeHowToTotalTimeLabel }}
                </p>
                <ol class="mt-6 space-y-5">
                  <li
                    v-for="(howToStep, howToIndex) in activeHowTo.step"
                    :id="`howto-step-${howToIndex + 1}`"
                    :key="howToIndex"
                    class="flex gap-4"
                  >
                    <span
                      class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-600 text-sm font-bold text-white"
                      aria-hidden="true"
                    >{{ howToIndex + 1 }}</span>
                    <div class="flex-1">
                      <p class="font-semibold text-neutral-900">
                        {{ howToStep.name }}
                      </p>
                      <p class="mt-1 leading-7 text-neutral-700">
                        {{ howToStep.text }}
                      </p>
                    </div>
                  </li>
                </ol>
              </section>

              <ToolsTaxCoordinationCalculator v-if="isForm116Template" />

              <ToolsSeveranceCalculator v-if="isTerminationLetterTemplate" class="mt-8" />

              <template v-if="localizedTemplate.questions?.length > 0">
                <hr class="mt-12 border-neutral-200">
                <div>
                  <div class="text-center">
                    <h2
                      class="text-xl font-bold tracking-tight text-neutral-900 sm:text-2xl"
                    >
                      {{ $t('templates_page.faq') }}
                    </h2>
                  </div>
                  <dl class="mt-12 space-y-10">
                    <div
                      v-for="(ques, quesKey) in localizedTemplate.questions"
                      :key="quesKey"
                      class="space-y-4"
                    >
                      <dt class="font-semibold text-neutral-900">
                        {{ ques.question }}
                      </dt>
                      <dd
                        class="mt-2 leading-6 text-neutral-600"
                        v-html="ques.answer"
                      />
                    </div>
                  </dl>
                </div>
              </template>
            </div>
          </TemplatePageInsert>
          <!-- How this page was made (SEO + GEO plan item #6): its description
               is written with AI tools, and a template's own cover is a
               generated still. No date: no template page has a claims check
               on record (scripts/seo/page-provenance-inventory.mjs). A guide
               with a byline shows its owner-review line by the byline. -->
          <ContentProvenanceNote
            class="max-w-4xl mx-auto mt-12 text-neutral-600 sm:mt-16"
            :extra="templateCoverNote"
            :review="!templateGuideAuthor"
          />
        </div>
      </section>

      <section
        v-if="shouldShowRelatedTemplates"
        class="py-12 bg-white border-t border-neutral-200 sm:py-16"
      >
        <div class="px-4 mx-auto sm:px-6 lg:px-8 max-w-7xl">
          <div class="flex items-center justify-between">
            <h2
              class="text-xl font-bold tracking-tight text-neutral-900 sm:text-2xl"
            >
              {{ $t('templates_page.related_templates') }}
            </h2>
            <UButton
              :to="{ name: 'templates' }"
              color="white"
              size="sm"
              :trailing-icon="relatedTemplatesButtonIcon"
              :label="$t('templates_page.view_all')"
            />
          </div>

          <div
            class="grid grid-cols-1 gap-8 mt-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 sm:gap-y-12"
          >
            <single-template
              v-for="related in relatedTemplates"
              :key="related.slug"
              :template="related"
              :thumb="relatedThumbFor(related.slug)"
            />
          </div>
        </div>
      </section>

      <section v-if="!isForm101Template" class="py-12 bg-white border-t border-neutral-200 sm:py-16">
        <div class="px-4 mx-auto sm:px-6 lg:px-8 max-w-7xl">
          <div class="text-center">
            <h2
              class="text-xl font-bold tracking-tight text-neutral-900 sm:text-2xl"
            >
              {{ $t('templates_page.how_it_works') }}
            </h2>
          </div>

          <div class="grid grid-cols-1 mt-12 md:grid-cols-2 gap-x-8 gap-y-12 max-w-5xl mx-auto">
            <div
              class="flex flex-col items-center gap-4 text-center lg:items-start sm:text-start sm:items-start xl:flex-row"
            >
              <div
                class="inline-flex items-center justify-center w-10 h-10 text-base font-bold bg-white rounded-full shadow-xs ring ring-inset ring-neutral-200 text-brand-600 shrink-0"
              >
                1
              </div>
              <div>
                <h3 class="text-base font-bold leading-tight text-neutral-900">
                  {{ $t('templates_page.step1_title') }}
                </h3>
                <p class="mt-2 text-sm font-normal text-neutral-600">
                  <NuxtLink
                    :to="createFormWithTemplateUrl"
                    class="font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 t-fast hover:text-brand-800 hover:decoration-brand-500"
                  >
                    {{ $t('templates_page.step1_link') }}
                  </NuxtLink>
                  {{ $t('templates_page.step1_body_suffix') }}
                </p>
              </div>
            </div>

            <div
              class="flex flex-col items-center gap-4 text-center lg:items-start sm:text-start sm:items-start xl:flex-row"
            >
              <div
                class="inline-flex items-center justify-center w-10 h-10 text-base font-bold bg-white rounded-full shadow-xs ring ring-inset ring-neutral-200 text-brand-600 shrink-0"
              >
                2
              </div>
              <div>
                <h3 class="text-base font-bold leading-tight text-neutral-900">
                  {{ $t('templates_page.step2_title') }}
                </h3>
                <p class="mt-2 text-sm font-normal text-neutral-600">
                  {{ $t('templates_page.step2_body') }}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </template>
    </main>

    <TemplatePageFooter
      class="mt-8"
      :template-slug="hasHebrewTemplateStructure ? (localizedTemplate?.slug || '') : ''"
      :legacy-slug="hasHebrewTemplateStructure ? (legacySlug || '') : ''"
      :template-name="localizedTemplate?.name || ''"
    />

    <TemplateStickyCta
      v-if="showStickyCta"
      :to="templateFillCtaTo"
      :href="templateFillCtaHref"
      :target="templateFillCtaTarget"
      :external="isExternalTemplateFillCta"
      :label="templateFillCtaLabel"
      :hero-target="heroUseCta"
      :end-target="previewEndCta"
    />
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, ref, onBeforeUnmount, onMounted, provide, nextTick, watch } from "vue"
import { useRoute } from "vue-router"
import FormTemplateModal from "~/components/open/forms/components/templates/FormTemplateModal.vue"
import TemplateTags from "~/components/pages/templates/TemplateTags.vue"
import SingleTemplate from "~/components/pages/templates/SingleTemplate.vue"
import TemplateDemoSuccess from "~/components/pages/templates/TemplateDemoSuccess.vue"
import TemplatePageFooter from "~/components/pages/templates/TemplatePageFooter.vue"
import Form101EmployerPacket from "~/components/pages/templates/Form101EmployerPacket.vue"
import TemplateStickyCta from "~/components/pages/templates/TemplateStickyCta.vue"
import TemplateCapabilityChips from "~/components/pages/templates/TemplateCapabilityChips.vue"
import TemplatePageInsert from "~/components/pages/templates/TemplatePageInsert.js"
import PageImageFigure from "~/components/pages/PageImageFigure.vue"
import { pageFigureImageObject, pageFigurePicture, pageFigurePreload } from '~/lib/seo/page-images.js'
import { descriptionWithFigures } from '~/lib/templates/template-description-sections.js'
import ContentProvenanceNote from "~/components/global/ContentProvenanceNote.vue"
import OwnerReviewNote from "~/components/global/OwnerReviewNote.vue"
import { FormMode } from "~/lib/forms/FormModeStrategy.js"
import { formCollectsSignatures } from "~/lib/forms/submissionRetention.js"
import { cleanQuotes } from "~/lib/utils"
import OpenCompleteForm from "~/components/open/forms/OpenCompleteForm.vue"
import Breadcrumb from "~/components/app/Breadcrumb.vue"
import TrackClick from "~/components/global/TrackClick.vue"
import { handleDarkMode, useDarkMode } from "~/lib/forms/public-page.js"
import { useTemplateRequestState } from "~/composables/data/useTemplateRequestState"
import { useTemplatePageExtras } from "~/composables/data/useTemplatePageExtras"
import { useTemplatePageImages } from "~/composables/useTemplatePageImages"
import { useTemplateThumbs } from "~/composables/useTemplateThumbs"
import { importDuringHydration } from '~/lib/browser/hydration-import.js'
import { usePlanMatrix } from "~/composables/usePlanMatrix"
import { signedAllowance } from '~/lib/billing/plan-presentation'
import { templatePageTransform } from '~/lib/templates/template-detail.js'
import { isFormyOwned } from '~/lib/templates/formy-owned.js'
import { settledTemplatePageRobots, templatePageRobots } from '~/lib/templates/template-page-robots.js'
import { loadRelatedTemplateCards } from '~/lib/templates/template-related-cards.js'
import { indexableTemplatesFirst } from '~/lib/templates/template-thumbs.js'
import { canonicalTemplateSlug } from '~/lib/seo/internal-ref.js'
import { getGovFormSource } from '~/data/seo/gov-form-sources'
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors'
import { OWNED_OFFICIAL_FORM_GUIDES, isBylinedTemplateGuide, isOwnedOfficialFormGuide } from '~/data/seo/template-guide-bylines'
import { ogCardForTemplateSlug } from '~/data/seo/og-cards'
import { nestHeadingsUnder } from '~/lib/seo/demote-headings'
import { deriveTemplateTitle, deriveTemplateDescription } from '~/lib/seo/serp-appearance.js'
import { resolveJumpLinks } from '~/lib/seo/jump-links.js'
import { resolveTemplateSectionSchema } from '~/lib/seo/template-schema.js'
import { TEMPLATE_DETAIL_REF } from '~/lib/auth/template-intent'
import { templatePreviewSummary } from '~/lib/templates/preview-summary'
import { legacyPackageSlug } from '~/lib/templates/legacy-template-package.js'
import { freePlanQuestionCap, templateCapabilityChips } from '~/lib/templates/template-capability-chips.js'

definePageMeta({
  layout: 'templates',
})

// Only a template with its own data files renders these, so no other page
// downloads them. A crawler that misses their code keeps the server markup
// rather than an empty slot (hydration-import.js).
const nuxtApp = useNuxtApp()
const TemplateVideo = defineAsyncComponent(() => importDuringHydration(() => import("~/components/pages/templates/TemplateVideo.vue"), nuxtApp))
const TemplateSources = defineAsyncComponent(() => importDuringHydration(() => import("~/components/pages/templates/TemplateSources.vue"), nuxtApp))

// Formy: this page already renders the canonical <h1> for the template
// name. Force every form-block heading inside the embedded preview to start
// at <h2> so the page never ships with two <h1> tags (a recurring GSC and
// accessibility regression — duplicates make Google ignore the on-page
// heading and screen readers announce the wrong page title).
provide('formHeadingDemoteLevel', 1)

const route = useRoute()
const internalNavigationRef = useInternalNavigationRef()
const { detail } = useTemplates()
const { direction, isRtl } = useAppDirection()
const { t } = useI18n()
const { free: freePlan, matrix: planMatrix } = usePlanMatrix()
// Free-tier signed-submission cap rendered under the template CTA so the
// landing copy never drifts from the backend-enforced quota in
// `api/config/plans.php`.
const freeSubmissionLimit = computed(() => freePlan.value.signedLimit)

const templateQuery = detail(() => route.params.slug, {
  // The API authorizes draft access. Review the actual unpublished record,
  // not a curated replacement (or null for a newly generated catalog slug).
  transform: templatePageTransform,
  requestOptions: { retry: false },
})
const {
  data: template,
  isPending: isTemplateLoading,
  isFetching: templateFetching,
  refetch: refetchTemplate,
  suspense: templateSuspense,
} = templateQuery

// The template's own files under data/templates/: its tutorial video, its
// page override, merged last over every localized source of the page, and its
// cover. A template without them gets exactly the page it had before they
// existed.
const {
  extras: templatePageExtras,
  runtime: templatePageRuntime,
} = await useTemplatePageExtras(route.params.slug)
const templateVideo = computed(() => templatePageExtras.value.video)
// Where the video, poster and cover files load from (template-media.js).
const templateMediaSettings = templatePageRuntime ? templatePageRuntime.templateMediaConfig(useRuntimeConfig()) : null
// A draft revision (publicly_listed: false) is reviewed as the API holds it,
// without the curated page copy or cover, as it is without the localized copy.
const templatePageOverride = computed(() => (
  template.value?.publicly_listed === false ? null : templatePageExtras.value.override
))
// { slug, version, alt }: the cover's 1280 JPG becomes the template's
// image_url, so every reader of it shows the cover.
const templateCover = computed(() => (
  template.value?.publicly_listed === false ? null : templatePageExtras.value.cover || null
))
const localizedTemplate = computed(() => (templatePageRuntime
  ? templatePageRuntime.applyTemplateCover(
      templatePageRuntime.applyTemplatePageOverride(template.value, templatePageOverride.value),
      templateCover.value,
      templateMediaSettings,
    )
  : template.value))
// The slug this page's own per-template packages are selected by (the is*Template
// flags and the slug-keyed registries below): none for a Formy-owned template,
// which renders from its own files alone (lib/templates/legacy-template-package.js).
const legacySlug = computed(() => legacyPackageSlug(localizedTemplate.value))
const legacyRouteSlug = computed(() => legacyPackageSlug(localizedTemplate.value, route.params.slug))
// An owned template's quick facts, section navigation, steps and glossary are
// its page override's alone (template-page-override.js, "an owned template's
// page blocks").
const isOwnedTemplate = computed(() => isFormyOwned(localizedTemplate.value))
// An owned page that guides an official form (data/seo/template-guide-bylines.js)
// gets the government form pages' hero, breadcrumb and byline through the flags
// below, since no per-slug package applies to it.
const isOwnedOfficialFormGuideTemplate = computed(() => isOwnedTemplate.value && isOwnedOfficialFormGuide(localizedTemplate.value?.slug))
// Its facts box and section navigation are named by the form, as the other
// government form pages' are, since their facts are the official form's.
const ownedBlockName = computed(() => (isOwnedOfficialFormGuideTemplate.value
  && OWNED_OFFICIAL_FORM_GUIDES.find(guide => guide.slug === localizedTemplate.value?.slug)?.label)
  || localizedTemplate.value?.name)
// The answer-first paragraph under the H1, and the visible "מקורות" list.
const templateLead = computed(() => templatePageOverride.value?.intro || localizedTemplate.value?.short_description)
const templateSources = computed(() => templatePageOverride.value?.sources || [])
// { url, label }: the government's online service, offered before the PDF.
const templateOnlineService = computed(() => templatePageOverride.value?.online_service || null)

// Formy: template descriptions in the catalog frequently start with an
// `<h1>` (form authors mirror the template name in their rich-text intro).
// The page already owns the canonical <h1> a few sections above, so the
// description is re-nested beneath it. Skipping this regressed ~26 template
// URLs in GSC (duplicate-H1 → page outline ignored).
//
// Re-nesting rather than blind-shifting matters: plenty of descriptions are
// authored from <h2> down, and shifting those by one emitted <h1> → <h3> and
// skipped a level (axe: heading-order).
const safeTemplateDescription = computed(() => nestHeadingsUnder(localizedTemplate.value?.description || '', 1))

// The "jump to section" chips are hard-coded per template, but the body they
// point into comes from the localized catalog — so a chip survives even after
// the section it targets is renamed, re-authored without an `id`, or dropped.
// Ten live template pages were rendering 87 chips between them whose anchor
// existed nowhere in the document; clicking one just appended a dead `#hash`.
// Only offer a chip we can actually land on, and drop the whole bar when none
// of them resolve.
const resolvedJumpLinks = computed(
  () => resolveJumpLinks(enhancedTemplateConfig.value?.jumpLinks, safeTemplateDescription.value),
)

const scrollToTemplateSection = (href) => {
  if (!import.meta.client || typeof href !== 'string' || !href.startsWith('#')) {
    return
  }
  document.getElementById(href.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

if (import.meta.server) {
  await templateSuspense()
}

const { unavailable: templateUnavailable } = useTemplateRequestState(templateQuery, route.params.slug)
const isTemplateNotFound = computed(() => !template.value && !isTemplateLoading.value && !templateUnavailable.value)
const templateRobots = computed(() => templatePageRobots({
  template: localizedTemplate.value,
  unavailable: templateUnavailable.value,
  slug: route.params.slug,
}))
// The head keeps the server's answer while the browser's copy of the template
// is still loading (lib/templates/template-page-robots.js).
const serverTemplateRobots = useState(
  `template-robots:${route.params.slug}`,
  () => (import.meta.server ? templateRobots.value : null),
)
const pageTemplateRobots = computed(() => settledTemplatePageRobots({
  pending: isTemplateLoading.value,
  serverRobots: serverTemplateRobots.value,
  template: localizedTemplate.value,
  unavailable: templateUnavailable.value,
  slug: route.params.slug,
}))

if (import.meta.server) {
  useResponseHeader('Cache-Control').value = 'private, no-store'
  if (templateRobots.value) {
    useResponseHeader('X-Robots-Tag').value = templateRobots.value
  }
  if (isTemplateNotFound.value) {
    const event = useRequestEvent()
    if (event) {
      setResponseStatus(event, 404, 'Template Not Found')
    }
  }
}

const form = computed(() => {
  if (!localizedTemplate.value) {
    return null
  }
  return localizedTemplate.value.structure
})
// The form's first screen on a phone, and the share card that shows it, while
// both picture this form (docs/seo/images/README.md, "Templates"), and the
// figures inside the page's text ("Figures inside template pages").
const {
  figure: templateFigure,
  showCard: showTemplateCard,
  bodyFigures: templateBodyFigures,
} = await useTemplatePageImages(`/templates/${route.params.slug}`, form)
// A capture inside the text, at the CSS width it had on the screen (its 1x
// file) or narrower where the text is narrower, never wider, so its words stay
// the size they were; a diagram at the 400 CSS px it is drawn at
// (scripts/seo/page-images/diagram.mjs). The figure is 2px wider than a
// capture, for the plain frame's 1px border on each side, so the image is
// drawn pixel for pixel. The text is 100vw - 32px wide below 640px, and wider
// than any capture (at most 560px) from there on.
const TEMPLATE_FIGURE_FRAME_BORDERS = 2
function templateBodyFigureLayout(figure) {
  if (figure?.kind === 'diagram') {
    return { class: 'mx-auto max-w-[25rem]', style: null, sizes: '(min-width: 432px) 400px, calc(100vw - 32px)' }
  }
  const width = figure?.kind === 'capture' ? Math.min(...(figure.files || []).map(file => file.width)) : Number.NaN
  if (!Number.isFinite(width)) return null
  const gutter = 32 + TEMPLATE_FIGURE_FRAME_BORDERS
  return {
    class: 'mx-auto',
    style: { maxWidth: `${width + TEMPLATE_FIGURE_FRAME_BORDERS}px` },
    sizes: `(min-width: ${width + gutter}px) ${width}px, calc(100vw - ${gutter}px)`,
  }
}
// The description, cut where its figures show: each just past the paragraph
// its record names (`after`), or at the end of its section. Null while the
// page shows none, and the description renders whole, as it always has. A
// figure whose section the description no longer has shows nowhere, and the
// check fails on it.
const templateDescriptionPieces = computed(() => descriptionWithFigures(
  safeTemplateDescription.value,
  templateBodyFigures.value.filter(figure => templateBodyFigureLayout(figure)),
))
const hasHebrewTemplateStructure = computed(() => (
  Boolean(form.value) && Array.isArray(form.value?.properties)
))
// Free meters only the documents someone is asked to sign. The note under the
// CTA names that allowance for a template that collects a signature, or whose
// questions are unknown; any other template's responses are unlimited.
const templateCollectsSignatures = computed(() => (
  !hasHebrewTemplateStructure.value || formCollectsSignatures(form.value)
))
const freePlanNote = computed(() => (
  templateCollectsSignatures.value
    ? t('templates_page.no_submissions_limit', { count: freeSubmissionLimit.value })
    : t('templates_page.free_unlimited_responses')
))

const publicAssetUrl = usePublicAssetUrl()

// A template with a cover file shows it in the hero as a <picture> (AVIF, WebP
// and JPG at 640w and 1280w) unless a hero video takes the box.
const templateHeroCover = computed(() => (
  templateCover.value && templateVideo.value?.placement !== 'hero'
    ? templatePageRuntime.templateCoverPicture(
        templateCover.value.slug,
        templateCover.value.version,
        templateMediaSettings,
        { sizes: templatePageRuntime.TEMPLATE_COVER_HERO_SIZES },
      )
    : null
))
// The page's provenance note says when the hero is a generated cover (SEO +
// GEO plan item #6). Like every cover helper, the sentence comes with the
// runtime, which only a page with extras loads.
const templateCoverNote = computed(() => (templateHeroCover.value ? templatePageRuntime.COVER_AI_DISCLOSURE : ''))

// The cover is the LCP element, but an <img> in <body> is found only after the
// app's module preloads in <head>, which then queue ahead of it on the same
// connection. Preloading it from <head> requests it first. The href resolves
// exactly as the <img> src does, so the preload is used rather than fetched
// twice, and the gate matches the template branch that renders the hero, so
// error and not-found pages preload nothing. A cover file's <picture> is
// preloaded as its AVIF candidates with the picture's own sizes, so the
// browser preloads the very file the picture then picks.
//
// A hero video takes the cover's place, and its poster the LCP role. The
// preload is then the poster's AVIF, the source every current browser picks
// from the player's <picture>; `type` makes any other browser skip the preload
// rather than fetch a file it will not use. A tutorial with a 9:16 cut shows
// that cut's poster on a phone held upright, so it gets one preload for each
// shape, each with the player's own media query: every visitor fetches one.
const templateHeroPosterUrls = computed(() => (
  templateMediaSettings && templateVideo.value?.placement === 'hero'
    ? templatePageRuntime.templatePosterUrls(templateVideo.value.media.poster, templateMediaSettings)
    : null
))
const templateHeroPortraitPosterUrls = computed(() => (
  templateHeroPosterUrls.value && templateVideo.value.portrait
    ? templatePageRuntime.templatePosterUrls(templateVideo.value.portrait.poster, templateMediaSettings)
    : null
))
const templateHeroPreloadHref = computed(() => {
  if (!localizedTemplate.value || templateUnavailable.value) {
    return null
  }
  if (templateHeroPosterUrls.value) {
    return templateHeroPosterUrls.value.avif
  }
  return templateHeroCover.value ? templateHeroCover.value.preload.href : null
})

// A template with no cover or hero video has no picture in its header
// (docs/seo/images/README.md, "The template header"). On a wide screen the
// header is text; on a phone the first picture is the form's own, in the
// preview's server box: the phone figure, which pictures this form on a 390px
// screen, drawn at the screen's width until the live form has painted. Only
// while the figure pictures this form (its hash gate, useTemplatePageImages),
// and only where the live form looks like it: a light, classic form. Form 101
// has a page of its own.
const templateHeaderMedia = computed(() => (
  templateVideo.value?.placement === 'hero' || Boolean(templateHeroCover.value)
))
const PREVIEW_STAND_IN_SIZES = '100vw'
const PREVIEW_STAND_IN_WIDE = '(min-width: 40rem)'
const EMPTY_IMAGE = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
// The preview is busy until the live form has painted. The stand-in stays up
// to that frame, so no blank frame falls between the two, then fades out over
// 150ms, as the live form at a width other than 390px is laid out a little
// differently from its picture. A form that has not appeared after 3s ends the
// wait all the same. The stand-in belongs to the server's HTML and its
// hydration: a visit from another page of the site renders the live form at
// once, so it shows and fetches none.
const livePreviewPainted = ref(false)
const previewStandInRemoved = ref(!(import.meta.server || nuxtApp.isHydrating))
const LIVE_PREVIEW_WAIT_MS = 3000
const PREVIEW_STAND_IN_FADE_MS = 150
const previewStandInFigure = computed(() => (
  templateFigure.value
  && !previewStandInRemoved.value
  && !templateHeaderMedia.value
  && hasHebrewTemplateStructure.value
  && legacySlug.value !== 'form-101'
  && form.value.presentation_style !== 'focused'
  && !['dark', 'auto'].includes(form.value.dark_mode)
    ? templateFigure.value
    : null
))
const previewStandIn = computed(() => (
  previewStandInFigure.value
    ? pageFigurePicture(previewStandInFigure.value, { assetUrl: publicAssetUrl, sizes: PREVIEW_STAND_IN_SIZES })
    : null
))
// The stand-in is a phone's LCP image, found in <body> only after the app's
// module preloads, so it is preloaded from <head> as the cover is, for phones
// only: from sm up the picture fetches nothing.
const previewStandInPreload = computed(() => (
  previewStandIn.value && localizedTemplate.value && !templateUnavailable.value
    ? pageFigurePreload(previewStandInFigure.value, {
        assetUrl: publicAssetUrl,
        sizes: PREVIEW_STAND_IN_SIZES,
        media: `not all and ${PREVIEW_STAND_IN_WIDE}`,
      })
    : null
))
useHead(() => ({
  link: [
    ...(templateHeroPreloadHref.value
      ? [
          {
            key: 'template-hero-image',
            rel: 'preload',
            as: 'image',
            href: templateHeroPreloadHref.value,
            ...(templateHeroPosterUrls.value ? { type: 'image/avif' } : {}),
            ...(!templateHeroPosterUrls.value && templateHeroCover.value
              ? {
                  imagesrcset: templateHeroCover.value.preload.imagesrcset,
                  imagesizes: templateHeroCover.value.preload.imagesizes,
                  type: templateHeroCover.value.preload.type,
                }
              : {}),
            ...(templateHeroPortraitPosterUrls.value
              ? { media: `not all and ${templatePageRuntime.TEMPLATE_VIDEO_PORTRAIT_MEDIA}` }
              : {}),
            fetchpriority: 'high',
          },
          ...(templateHeroPortraitPosterUrls.value
            ? [{
                key: 'template-hero-image-portrait',
                rel: 'preload',
                as: 'image',
                href: templateHeroPortraitPosterUrls.value.avif,
                type: 'image/avif',
                media: templatePageRuntime.TEMPLATE_VIDEO_PORTRAIT_MEDIA,
                fetchpriority: 'high',
              }]
            : []),
        ]
      : []),
    ...(previewStandInPreload.value
      ? [{ key: 'template-preview-stand-in', ...previewStandInPreload.value }]
      : []),
  ],
}))

const templatePreviewParent = ref(null)
const templatePreviewForm = ref(null)
const heroUseCta = ref(null)
const previewEndCta = ref(null)
const isClientMounted = ref(false)
const templatePreview = computed(() => templatePreviewSummary(form.value))
const previewExpanded = ref(false)
const isPreviewCollapsed = computed(() => (
  hasHebrewTemplateStructure.value && templatePreview.value.collapsible && !previewExpanded.value
))
watch(() => route.params.slug, () => { previewExpanded.value = false })
const expandPreview = ({ focus = false } = {}) => {
  previewExpanded.value = true
  // The disclosure button goes away once the form is open, so keyboard focus
  // moves to the form itself rather than being dropped on the page.
  if (focus) nextTick(() => templatePreviewForm.value?.focus({ preventScroll: true }))
}
const darkMode = useDarkMode(templatePreviewParent)

// The wait for the live form, and the stand-in's removal, end with the page.
let previewFrame = 0
let previewTimer = 0
let pageUnmounted = false
onMounted(() => {
  isClientMounted.value = true
  if (template.value?.structure?.dark_mode) {
    handleDarkMode(template.value.structure.dark_mode, templatePreviewParent.value)
  }
  const started = performance.now()
  const painted = () => {
    livePreviewPainted.value = true
    previewTimer = setTimeout(() => { previewStandInRemoved.value = true }, PREVIEW_STAND_IN_FADE_MS + 50)
  }
  const waitForForm = () => {
    if (pageUnmounted) return
    if (templatePreviewForm.value?.querySelector('form') || performance.now() - started > LIVE_PREVIEW_WAIT_MS) {
      previewFrame = requestAnimationFrame(() => { previewFrame = requestAnimationFrame(painted) })
      return
    }
    previewFrame = requestAnimationFrame(waitForForm)
  }
  nextTick(waitForForm)
})
onBeforeUnmount(() => {
  pageUnmounted = true
  cancelAnimationFrame(previewFrame)
  clearTimeout(previewTimer)
})

// Catalog metadata still carries a handful of consolidated slugs. Resolving
// them to the page that actually serves keeps every related card on a 200
// instead of pointing Google at a permanent redirect.
const relatedTemplateSlugs = computed(() => {
  const own = localizedTemplate.value?.slug
  const slugs = (localizedTemplate.value?.related_templates || []).map(canonicalTemplateSlug)
  return [...new Set(slugs)].filter((slug) => slug && slug !== own)
})
const relatedTemplateSlugsQuery = computed(() => relatedTemplateSlugs.value.join(','))
// The related cards render on the server, so crawlers and visitors get them
// as plain links. The page asks the cached first-party route for exactly these
// cards (server/routes/_templates/cards.get.js) instead of downloading the
// whole catalog in the browser, and the local templates join them from the
// card index (lib/templates/template-related-cards.js). The payload carries
// only the final cards, and a page without related templates loads and
// carries nothing.
const relatedTemplateCards = useState(`template-related-cards:${route.params.slug}`)
// The server render, and a client visit that already knows the template, wait
// for the cards. Hydration reuses the server's cards from the payload.
if (relatedTemplateSlugsQuery.value && !nuxtApp.isHydrating
  && relatedTemplateCards.value?.query !== relatedTemplateSlugsQuery.value) {
  relatedTemplateCards.value = await loadRelatedTemplateCards(relatedTemplateSlugsQuery.value)
}
if (import.meta.client) {
  // A template that loads after the page did, or a server render that could
  // not reach the catalog: fetch the cards once the page is interactive.
  const refreshRelatedTemplateCards = (query) => {
    const current = relatedTemplateCards.value
    if (query && (current?.query !== query || !current.complete)) {
      loadRelatedTemplateCards(query).then((loaded) => {
        if (relatedTemplateSlugsQuery.value === query) relatedTemplateCards.value = loaded
      })
    }
  }
  onMounted(() => {
    refreshRelatedTemplateCards(relatedTemplateSlugsQuery.value)
    watch(relatedTemplateSlugsQuery, refreshRelatedTemplateCards)
  })
}
// The cards keep the order the template lists them in, except that templates
// whose page left the index come last (indexableTemplatesFirst): their cards
// have no image of their own.
const relatedTemplates = computed(() => {
  if (!relatedTemplateSlugs.value.length) {
    return []
  }
  const loaded = relatedTemplateCards.value?.query === relatedTemplateSlugsQuery.value
    ? relatedTemplateCards.value.cards
    : []
  return Array.isArray(loaded) ? indexableTemplatesFirst(loaded) : []
})

const shouldShowRelatedTemplates = computed(() => relatedTemplates.value.length > 0)
const { thumbFor: relatedThumbFor } = await useTemplateThumbs(
  `related:${route.params.slug}`,
  () => relatedTemplates.value.map((card) => card.slug),
)

const showFormTemplateModal = ref(false)
const { data: user } = useAuth().user()
const { isLocalActorMode } = useCurrentActor()
const showAuthenticatedCtas = useMarketingCtaAuth({
  isAuthenticated: computed(() => Boolean(user.value)),
  isLocalActorMode,
})
const ctaUser = computed(() => showAuthenticatedCtas.value ? user.value : null)

// An owned template is edited in its content file in the repository; the API
// refuses an edit to its row.
const canEditTemplate = computed(
  () => user.value && !isFormyOwned(template.value)
    && (user.value.admin || user.value.template_editor || template.value?.creator_id === user.value.id),
)

const relatedTemplatesButtonIcon = computed(() => (
  isRtl.value ? 'i-heroicons-arrow-left-20-solid' : 'i-heroicons-arrow-right-20-solid'
))

const previewFormKey = computed(() => {
  if (!form.value) {
    return `template-preview:${route.params.slug}`
  }

  const firstBlock = form.value.properties?.[0]

  return [
    route.params.slug,
    form.value.layout_rtl ? 'rtl' : 'ltr',
    form.value.title || '',
    form.value.submit_button_text || '',
    firstBlock?.name || '',
    firstBlock?.content || '',
  ].join('::')
})

// A visitor who reached this page without an internal ref (search, an AI
// assistant, a shared link) is attributed to the template page itself, so the
// signup and the template selection both name where the decision was made.
const templateCtaRef = computed(() => internalNavigationRef.value || TEMPLATE_DETAIL_REF)

const createFormWithTemplateUrl = computed(() => {
  if (!hasHebrewTemplateStructure.value) {
    return {
      name: ctaUser.value ? 'forms-create' : 'forms-create-guest',
      query: { ref: templateCtaRef.value },
    }
  }

  if (!ctaUser.value) {
    return {
      name: "register",
      query: {
        redirect: route.fullPath,
        template: route.params.slug,
        ref: templateCtaRef.value,
      },
    }
  }

  return {
    name: "forms-create",
    query: {
      template: route.params.slug,
      ref: templateCtaRef.value,
    },
  }
})

const isExternalTemplateUrl = (url) => typeof url === 'string' && /^https?:\/\//i.test(url)

const templateFillCtaUrl = computed(() => localizedTemplate.value?.fill_cta_url || createFormWithTemplateUrl.value)
const isExternalTemplateFillCta = computed(() => isExternalTemplateUrl(templateFillCtaUrl.value))
const templateFillCtaTo = computed(() => (isExternalTemplateFillCta.value ? undefined : templateFillCtaUrl.value))
const templateFillCtaHref = computed(() => (isExternalTemplateFillCta.value ? templateFillCtaUrl.value : undefined))
const templateFillCtaTarget = computed(() => (isExternalTemplateFillCta.value ? '_blank' : undefined))
const templateFillCtaLabel = computed(() => (
  localizedTemplate.value?.fill_cta_label
  || (hasHebrewTemplateStructure.value
    ? t('templates_page.use_template')
    : t('templates_page.create_blank'))
))
const templateDownloadUrl = computed(() => localizedTemplate.value?.download_url || null)
const templateDownloadLabel = computed(() => localizedTemplate.value?.download_label || t('templates_page.download_template'))
const isForm101Template = computed(() => legacySlug.value === 'form-101')
const isWorkLogTemplate = computed(() => legacySlug.value === 'work-log-form-template')
const isResidentsMeetingTemplate = computed(() => legacySlug.value === 'residents-meeting-protocol-form-template')
const isBuildingCommitteeReceiptTemplate = computed(() => legacySlug.value === 'building-committee-receipt-template')
const isCommitteeElectionTemplate = computed(() => legacySlug.value === 'committee-election-protocol-form-template')
const isJointAccountTemplate = computed(() => legacySlug.value === 'joint-account-opening-form-template')
const isCarSaleAgreementTemplate = computed(() => legacySlug.value === 'car-sale-agreement-form-template')
const isPriceQuoteTemplate = computed(() => legacySlug.value === 'price-quote-form-template')
const isFirearmsHealthDeclarationTemplate = computed(() => legacySlug.value === 'firearms-health-declaration-form-template')
const isWorkCompletionTemplate = computed(() => legacySlug.value === 'work-completion-confirmation-form-template')
const isNdaTemplate = computed(() => legacySlug.value === 'non-disclosure-agreement-nda-request-template')
const isDiscSurveyTemplate = computed(() => legacySlug.value === 'disc-survey-form-template')
const isForm116Template = computed(() => legacySlug.value === 'form-116')
const isForm119Template = computed(() => legacySlug.value === 'form-119')
const isForm135Template = computed(() => legacySlug.value === 'form-135')
const isForm1345Template = computed(() => legacySlug.value === 'form-1345')
const isForm1346Template = computed(() => legacySlug.value === 'form-1346')
const isForm250Template = computed(() => legacySlug.value === 'form-250')
const isForm5329Template = computed(() => legacySlug.value === 'form-5329')
const isEmploymentAgreementTemplate = computed(() => legacySlug.value === 'employment-agreement-form-template')
const isEmployeeOnboardingTemplate = computed(() => legacySlug.value === 'employee-onboarding-form-template')
const isEmploymentConfirmationTemplate = computed(() => legacySlug.value === 'employment-confirmation-letter-template')
const isTerminationLetterTemplate = computed(() => legacySlug.value === 'termination-letter-template')
const isRentalAgreementTemplate = computed(() => legacySlug.value === 'rental-agreement-form-template')
const isAlumniCareerSurveyTemplate = computed(() => legacySlug.value === 'alumni-career-development-survey-template')
const isCourseEvaluationTemplate = computed(() => legacySlug.value === 'course-evaluation-survey-template')
const isCharitableSurveyTemplate = computed(() => legacySlug.value === 'charitable-program-evaluation-survey-template')
const isAlumniFeedbackTemplate = computed(() => legacySlug.value === 'alumni-feedback-and-suggestions-form-template')
const isCustomerFeedbackTemplate = computed(() => legacySlug.value === 'customer-feedback-and-survey-form-template')
const isProductFeedbackTemplate = computed(() => legacySlug.value === 'product-feedback-feature-evaluation-survey-template')
const isPatientSatisfactionTemplate = computed(() => legacySlug.value === 'patient-satisfaction-survey-template')
const isGarbageCollectionTemplate = computed(() => legacySlug.value === 'garbage-collection-form-template')
const isGamingPreferencesTemplate = computed(() => legacySlug.value === 'gaming-preferences-and-suggestions-form-template')
const isGamingTournamentTemplate = computed(() => legacySlug.value === 'gaming-tournament-registration-form-template')
const isGameBetaTesterTemplate = computed(() => legacySlug.value === 'game-beta-tester-application-form-template')
const isGameMerchTemplate = computed(() => legacySlug.value === 'game-merchandise-purchase-form-template')
const isProductReviewTemplate = computed(() => legacySlug.value === 'product-review-template')
const isParentTeacherTemplate = computed(() => legacySlug.value === 'parent-teacher-conference-request-form-template')
const isPatientRegistrationTemplate = computed(() => legacySlug.value === 'patient-registration-form-template')
const isPrescriptionRefillTemplate = computed(() => legacySlug.value === 'prescription-refill-request-form-template')
const isFieldTripTemplate = computed(() => legacySlug.value === 'field-trip-permission-slip-form-template')
const isProductReturnTemplate = computed(() => legacySlug.value === 'product-return-and-exchange-form-template')
const isPoliticalPetitionTemplate = computed(() => legacySlug.value === 'political-petition-form-template')
const isGovernmentFormTemplate = computed(() => isForm101Template.value || isForm116Template.value || isForm119Template.value || isForm135Template.value || isForm1345Template.value || isForm1346Template.value || isForm250Template.value || isForm5329Template.value || isOwnedOfficialFormGuideTemplate.value)
const isDownloadPrimaryTemplate = computed(() => (isGovernmentFormTemplate.value || isWorkLogTemplate.value) && Boolean(templateDownloadUrl.value))
// Phones get the use action pinned once the hero's button scrolls away. Pages
// whose first action is a download keep their own hero instead.
const showStickyCta = computed(() => (
  Boolean(localizedTemplate.value) && !templateUnavailable.value && !isDownloadPrimaryTemplate.value
))
// What the form is built with (SEO + GEO plan item #10), read from the very
// definition the preview renders and "use template" copies, against the plan
// matrix and production switches the server rendered with. Form 101's page
// offers no form (docs/seo/form-101-employer-boundaries.mdx), so it has none.
const templateFeatureFlags = useState('featureFlags', () => ({}))
const showsBuiltWith = computed(() => hasHebrewTemplateStructure.value && !isForm101Template.value)
const templateChips = computed(() => (showsBuiltWith.value
  ? templateCapabilityChips(form.value, { matrix: planMatrix?.value, flags: templateFeatureFlags.value })
  : []))
const templateQuestionCap = computed(() => (showsBuiltWith.value
  ? freePlanQuestionCap(form.value, { matrix: planMatrix?.value })
  : null))
// What the visitor actually receives when they press the primary download CTA, rendered
// directly under the button so the first screen confirms the promise the SERP snippet
// makes. Government facts come from `pdfEdition` in data/seo/gov-form-sources.js, which is
// only populated for a file that was opened and read — never assumed. Static registry
// data with no Date/locale/browser input, so the first render is deterministic and SSR
// and hydration cannot diverge. The original work-log asset has its own blank-page label.
const templatePdfEditionNote = computed(() => {
  if (!templateDownloadUrl.value) return null
  // The note describes the file the catalog links. A page override that
  // links another file drops it rather than describe the wrong one.
  const overrideDownloadUrl = templatePageOverride.value?.download_url
  if (overrideDownloadUrl && overrideDownloadUrl !== template.value?.download_url
    && overrideDownloadUrl !== getGovFormSource(legacyRouteSlug.value)?.pdfUrl) {
    return null
  }
  if (isWorkLogTemplate.value) return 'דף A4 ריק למילוי ידני, בעברית וב-RTL. יצירת יומן דיגיטלי היא מסלול נפרד הדורש חשבון.'
  const edition = getGovFormSource(legacyRouteSlug.value)?.pdfEdition
  if (!edition) return null
  const parts = ['PDF רשמי, חינם וללא הרשמה']
  if (edition.catalogueNumber && edition.revision) {
    parts.push(`מהדורה ${edition.catalogueNumber} · עדכון ${edition.revision}`)
  }
  if (edition.pages) parts.push(`${edition.pages} עמודי A4`)
  if (edition.fillable === false) parts.push('להדפסה ולמילוי ידני')
  return parts.join(' · ')
})
const templateHeading = computed(() => localizedTemplate.value?.h1 || localizedTemplate.value?.name || '')
const templateSeoTitle = computed(() => localizedTemplate.value?.seo_title || deriveTemplateTitle(localizedTemplate.value?.name))
const templateSeoDescription = computed(() => localizedTemplate.value?.seo_description || deriveTemplateDescription(localizedTemplate.value?.short_description))
const form101SeoKeywords = [
  'טופס 101',
  'טופס 101 2026',
  'טופס 101 לשנת המס 2026',
  'טופס 101 דיגיטלי',
  'טופס 101 דיגיטלי לעובדים',
  'טופס 101 אלקטרוני',
  '101 אלקטרוני',
  '101 דיגיטלי',
  'תיק עובד דיגיטלי',
  'תיק עובד באינטרנט',
  'טופס 101 מקוון',
  'טופס 101 למילוי',
  'טופס 101 להורדה',
  'טופס 101 PDF',
  'טופס 101 להדפסה',
  'איך למלא טופס 101',
  'טופס 101 רשות המסים',
  'טופס 101 עובד חדש',
  'טופס 101 למעסיק',
  'מערכת טופס 101',
  'מערכת לניהול טופס 101',
  'טופס 101 אונליין',
  'טופס 101 שליחה למעסיק',
  'טופס 101 מקבלי פנסיה',
  'טופס 101 לגמלאים',
  'טופס 101 לגמלאים מקוון',
  'טופס 101 פנסיונרים',
  'טופס 101 עובדי מדינה',
  'טופס 101 שבס',
  'טופס 101 משרד החינוך',
  'הפניקס טופס 101 דיגיטלי',
  'חילן טופס 101',
  'מסמכים לטופס 101',
  'עדכון טופס 101',
  'טופס 101 נקודות זיכוי',
  'טופס 101 תיאום מס',
  'אי הגשת טופס 101',
  'מערכת טופס 101',
  'טופס 101 דיגיטלי למעסיקים',
  'שליחת טופס 101 לעובד',
  'מילוי טופס 101 מרחוק',
  'טופס 101 שינויים במהלך השנה',
  'טופס 101 עובדים',
  'טופס 101 לעובדי מדינה',
  'כרטיס עובד 101',
  'עדכון טופס 101 לאחר לידה',
  'כרטיס עובד',
  'תיאום מס',
]
// Per-slug Hebrew keyword sets for GSC-converting templates. Surfacing these
// in `<meta name="keywords">` and JSON-LD `keywords` doesn't move rankings
// directly, but it broadens the entity/topic signal Google attaches to the
// page and gives us a single place to tune long-tail coverage when GSC shows
// near-miss queries on these URLs.
const templateExtraKeywordsBySlug = {
  'alumni-travel-interest-survey-template': [
    'סקר עניין בטיול בוגרים',
    'סקר טיול בוגרים',
    'טיול בוגרים',
    'ארגון טיול בוגרים',
    'איך מארגנים טיול בוגרים',
    'טופס עניין בטיול אלומני',
    'סקר טיולים לבוגרים',
    'טיול בוגרים אוניברסיטה',
    'טיול בוגרי מכללה',
    'אגודת בוגרים טיול',
    'סקר עניין לטיול קבוצתי',
    'סקר עניין בעברית',
    'טופס סקר טיול בעברית',
    'תבנית סקר טיול בוגרים',
    'סקר טיול בוגרים חינם',
    'בדיקת ביקוש לטיול בוגרים',
  ],
  'work-log-form-template': [
    'יומן עבודה דיגיטלי',
    'יומן עבודה למילוי מהנייד',
    'טופס יומן עבודה',
    'דוח עבודה דיגיטלי',
    'דוח עבודה יומי',
    'יומן עבודה לאנשי שטח',
    'יומן עבודה לטכנאים',
    'יומן עבודה לקבלנים',
    'טופס דיווח שעות עבודה',
    'דוח שטח דיגיטלי',
    'תבנית יומן עבודה',
    'יומן עבודה אונליין',
  ],
  'customer-complaint-form-template': [
    'טופס תלונות לקוחות',
    'טופס תלונת לקוח',
    'תבנית תלונת לקוח',
    'טופס תלונות לקוחות לדוגמה',
    'טופס פניות לקוחות',
    'טופס שירות לקוחות',
    'דוגמה לטופס תלונה',
    'טופס תלונה אונליין',
  ],
  'equipment-maintenance-request-form-template': [
    'טופס בקשת תחזוקת ציוד',
    'טופס דיווח תקלה',
    'טופס תחזוקה',
    'טופס תקלה בציוד',
    'דיווח תקלות תפעול',
    'טופס פתיחת קריאת שירות',
    'דיווח תקלה IT',
    'טופס דיווח תקלה לדוגמה',
  ],
  'employee-onboarding-form-template': [
    'טופס קליטת עובד',
    'טופס קליטת עובד חדש',
    'תבנית קליטת עובדים',
    'טופס onboarding',
    'onboarding בעברית',
    'טופס תחילת עבודה',
    'טופס משאבי אנוש',
    'טופס קליטה לעובד חדש',
    'כרטיס עובד מקוון',
    'תיק עובד דיגיטלי',
    'תיק עובד באינטרנט',
    'כרטיס עובד 101',
  ],
  'audience-feedback-and-satisfaction-survey-template': [
    'סקר משוב מהקהל',
    'סקר שביעות רצון מהקהל',
    'סקר משוב לאירוע',
    'סקר משוב אחרי כנס',
    'סקר משוב לאחר הרצאה',
    'סקר משוב לסדנה',
    'סקר משוב לוובינר',
    'סקר שביעות רצון מאירוע',
    'שאלון משוב למשתתפים',
    'טופס משוב לאירוע',
    'תבנית סקר משוב לקהל',
    'סקר משוב לכנס בעברית',
    'מדידת שביעות רצון משתתפים',
    'NPS לאירוע',
    'סקר אנונימי לאירוע',
    'שאלות לסקר משוב לאירוע',
  ],
  'joint-account-opening-form-template': [
    'פרוטוקול פתיחת חשבון משותף',
    'פרוטוקול פתיחת חשבון בנק משותף',
    'טופס פתיחת חשבון משותף',
    'פתיחת חשבון בנק משותף',
    'הסכם חשבון משותף',
    'חשבון משותף לזוג',
    'חשבון בנק משותף לזוג',
    'חשבון משותף לבני זוג',
    'חשבון משותף עסקי',
    'חשבון משותף לשותפים',
    'זכויות חתימה בחשבון משותף',
    'הסכם בין בעלי חשבון משותף',
    'טופס פתיחת חשבון בנק משותף לדוגמה',
    'תבנית פרוטוקול חשבון משותף',
    'חשבון משותף למשפחה',
    'פרוטוקול פתיחת חשבון בנק לחברה',
    'פרוטוקול פתיחת חשבון לחברה',
    'פרוטוקול דירקטוריון פתיחת חשבון בנק',
    'מורשי חתימה בחשבון חברה',
    'פרוטוקול פתיחת חשבון ועד בית',
    'פרוטוקול פתיחת חשבון בנק ועד בית',
    'שילובי חתימה בחשבון משותף',
  ],
  'firearms-health-declaration-form-template': [
    'טופס הצהרת בריאות לנשק',
    'הצהרת בריאות לנשק',
    'הצהרת בריאות לרישיון נשק',
    'טופס בריאות רישיון נשק',
    'הצהרת בריאות וכשירות רפואית',
    'הצהרת בריאות לנשק בחתימת רופא',
    'הצהרת בריאות לחידוש רישיון נשק',
    'טופס הצהרת בריאות לנשק להורדה',
    'תבנית הצהרת בריאות לרישיון נשק',
  ],
  'employee-feedback-and-satisfaction-survey-template': [
    'סקר שביעות רצון עובדים',
    'סקר משוב עובדים',
    'שאלון שביעות רצון עובדים',
    'סקר עובדים',
    'סקר אקלים ארגוני',
    'סקר מעורבות עובדים',
    'eNPS',
    'מדד שביעות רצון עובדים',
    'סקר שביעות רצון עובדים אנונימי',
    'שאלות לסקר שביעות רצון עובדים',
    'תבנית סקר שביעות רצון עובדים',
    'סקר חוויית עובד',
    'סקר שביעות רצון עובדים בעברית',
    'סקר שביעות רצון עובדים חינם',
  ],
  'healthcare-provider-feedback-form-template': [
    'טופס משוב לצוות רפואי',
    'סקר שביעות רצון צוות רפואי',
    'משוב מאנשי צוות רפואי',
    'סקר משוב לצוות בריאות',
    'שאלון משוב לצוות רפואי',
    'משוב צוות מרפאה',
    'טופס משוב לאחיות ורופאים',
    'סקר אקלים ארגוני בבריאות',
    'תבנית משוב לצוות רפואי',
    'סקר שביעות רצון עובדים במערכת הבריאות',
  ],
  'patient-satisfaction-survey-template': [
    'סקר שביעות רצון מטופלים',
    'שאלון שביעות רצון מטופלים',
    'סקר חוויית מטופל',
    'סקר שביעות רצון מטופלים בעברית',
    'תבנית סקר שביעות רצון מטופלים',
    'שאלות לסקר שביעות רצון מטופלים',
    'סקר משוב מטופלים',
    'סקר שביעות רצון מרפאה',
    'מדידת חוויית מטופל',
    'HCAHPS בעברית',
  ],
  'customer-onboarding-form-template': [
    'טופס קליטת לקוח',
    'טופס קליטת לקוח חדש',
    'טופס פתיחת לקוח',
    'טופס פתיחת לקוח חדש',
    'תבנית קליטת לקוחות',
    'טופס קליטת לקוחות לדוגמה',
    'טופס onboarding ללקוחות',
    'onboarding לקוחות בעברית',
    'טופס קליטה דיגיטלי',
    'טופס פתיחת כרטיס לקוח',
    'טופס לקוח חדש לעסק',
    'טופס איסוף פרטי לקוח',
    'טופס קליטת לקוח לפרילנסרים',
    'טופס קליטת לקוח לעורכי דין',
    'טופס קליטת לקוח למשרד רואי חשבון',
    'טופס קליטה אונליין',
  ],
}
const templateSlugKeywords = computed(() => {
  const slug = legacySlug.value
  return slug ? templateExtraKeywordsBySlug[slug] || null : null
})
const form1345SeoKeywords = [
  'טופס 1345',
  'טופס 1345 PDF',
  'טופס 1345 להורדה',
  'טופס 1345 רשות המסים',
  'טופס 1345 חוות דעת מומחה',
  'דיווח חוות דעת מומחה',
  'סעיף 131ד',
  'סעיף 131ד לפקודת מס הכנסה',
  'חוות דעת מומחה במס',
  'דיווח לפי 131ד',
  'חובת דיווח חוות דעת',
  'תכנון מדף',
  'דוח שנתי מס הכנסה',
  'נספח לדוח שנתי',
  'פקיד שומה',
  'מייצג מס',
  'רואה חשבון דיווח מס',
  'יועץ מס',
  'gov.il itc1345',
]
const form1346SeoKeywords = [
  'טופס 1346',
  'טופס 1346 PDF',
  'טופס 1346 להורדה',
  'טופס 1346 רשות המסים',
  'טופס 1346 לשנת 2025',
  'עמדה חייבת בדיווח',
  'נקיטת עמדה חייבת בדיווח',
  'דיווח עמדה חייבת בדיווח',
  'דיווח על נקיטת עמדה החייבת בדיווח',
  'סעיף 131ה',
  'סעיף 131ה לפקודת מס הכנסה',
  'רשימת עמדות חייבות בדיווח',
  'יתרון מס',
  'דיווח לרשות המסים',
  'נספח לדוח שנתי',
  'מייצג מס',
  'gov.il itc1346',
]
const form250SeoKeywords = [
  'טופס 250',
  'טופס בל 250',
  'טופס בל/250',
  'בל/250',
  'טופס 250 ביטוח לאומי',
  'טופס 250 PDF',
  'טופס 250 להורדה',
  'מה זה טופס 250',
  'בקשה למתן טיפול רפואי לנפגע עבודה',
  'מתן טיפול רפואי לנפגע בעבודה',
  'תעודה רפואית ראשונה',
  'תעודה רפואית ראשונה לנפגע בעבודה',
  'טופס תאונת עבודה',
  'תאונת עבודה ביטוח לאומי',
  'איך למלא טופס 250',
  'הודעה על תאונת עבודה',
  'טופס בל/211',
  'טופס בל/283',
]
const form5329SeoKeywords = [
  'טופס 5329',
  'טופס 5329 PDF',
  'טופס 5329 להורדה',
  'טופס 5329 רשות המסים',
  'טופס 5329 מס הכנסה',
  'דוח פרטים אישיים',
  'הצהרה על מקורות הכנסה',
  'דוח פרטים אישיים והצהרה על מקורות הכנסה',
  'דו"ח פרטים אישיים והצהרה על מקורות הכנסה',
  'איך למלא טופס 5329',
  'מילוי טופס 5329',
  'שאלון הכנה לטופס 5329',
  'כמה זמן יש להגיש טופס 5329',
  'אי הגשת טופס 5329',
  'מי צריך למלא טופס 5329',
  'טופס 5329 פתיחת תיק',
  'טופס 5329 עצמאי',
  'טופס 5329 ניכויים',
  'טופס 5329 שכיר',
  'סעיף 135 לפקודת מס הכנסה',
  'בן זוג רשום',
  'טופס 4435',
  'טופס 4440',
  'טופס 5329 מסמכים נדרשים',
  'טופס 5329 שע"מ',
  'טופס 5329 מייצג',
  'טופס 5329 רואה חשבון',
  'טופס 5329ב',
  'gov.il itc5329',
]
const form116SeoKeywords = [
  'טופס 116',
  'טופס 116 2026',
  'טופס 116 לשנת המס 2026',
  'טופס 116 דיגיטלי',
  'טופס 116 מקוון',
  'טופס 116 למילוי',
  'טופס 116 להורדה',
  'טופס 116 PDF',
  'טופס 116 להדפסה',
  // The `טופס 116א` family. Google autocomplete (gl=il, hl=he, captured 2026-07-31)
  // returns `טופס 116א` as the second refinement of the `טופס 116` stem — ahead of
  // `להורדה`, `מס הכנסה` and `pdf` — and it carries a full refinement family of its own.
  // GSC (country=isr, 2026-06-30..2026-07-28) has this page at position 4.9 on
  // `טופס 116א להורדה` with zero clicks — the only page-one position in the whole 116
  // cluster — so this page owns the download/fill intent for 116א. The bare informational
  // `מה זה טופס 116א` demand stays with /blog/form-116-explained; see keyword-map.json.
  'טופס 116א',
  'טופס 116א להורדה',
  'טופס 116א מקוון',
  'טופס 116א למילוי',
  'טופס 116א להדפסה',
  'טופס 116א מס הכנסה',
  'טופס 116א נטול יכולת',
  'טופס 116א רשות המסים',
  'בקשה לזיכוי ממס בגין קרוב נטול יכולת',
  'זיכוי בגין קרוב נטול יכולת',
  'זיכוי מס בגין קרוב עם מוגבלות',
  'זיכוי לפי סעיף 44 החזקת קרוב במוסד',
  'נקודות זיכוי לפי סעיף 45 נטול יכולת',
  'איך למלא טופס 116',
  'טופס 116 רשות המסים',
  'טופס 116 פקיד שומה',
  'בקשה לתיאום מס',
  'טופס תיאום מס',
  'תיאום מס בין מעסיקים',
  'תיאום מס למעסיק נוסף',
  'תיאום מס לעובד עם שני מעסיקים',
  'אישור תיאום מס',
  'תיאום מס לפנסיונרים',
  'תיאום מס לקצבה',
  'תיאום מס שכר דירה',
  'תיאום מס ריבית',
  'תיאום מס דיבידנד',
  'תיאום מס מקוון',
  'תיאום מס דיגיטלי',
  'הקלה בניכוי מס במשכורת',
  'מס מקסימלי 47 אחוז',
  'טופס 116 הוראות מילוי',
  'טופס 116 לעובד שכיר',
  'טופס 116 מעסיק נוסף',
  'gov.il itc116',
  'טופס 116 לעולה חדש',
  'טופס 116 לחייל משוחרר',
  'טופס 116 ליישוב מזכה',
  'תיאום מס לעובד עם פנסיה',
  'תיאום מס לעובד שמשכיר דירה',
  'תיאום מס לעובד חדש',
  'איפה להגיש טופס 116',
  'כל זכות טופס 116',
  'כל זכות תיאום מס',
  'תיאום מס שנתי',
  'הפחתת ניכוי מס במעסיק נוסף',
  'טופס 116 רטרואקטיבי',
  'החזר מס מעסיק נוסף',
  'טופס 116 לעצמאי',
  'הבדל בין טופס 101 לטופס 116',
  'מחשבון תיאום מס',
  'מחשבון תיאום מס 2026',
  'מחשבון חיסכון מס',
  'כמה חוסכים מתיאום מס',
  'כמה מנכים בלי תיאום מס',
  'חישוב תיאום מס לשני מעסיקים',
]
const form119SeoKeywords = [
  'טופס 119',
  'טופס 119 להורדה',
  'טופס 119 PDF',
  'טופס 119 להדפסה',
  'איך למלא טופס 119',
  'טופס 119 הוראות מילוי',
  'טופס 119 רשות המסים',
  'gov.il itc119',
  'איפה להגיש טופס 119',
  'טופס 119 דרך המעסיק',
  'טופס 119 לעובד שסיים תואר',
  'טופס 119 סטודנט שסיים תואר',
  'הקלה במס תואר אקדמי',
  'הקלה במס לבעלי תואר',
  'הקלות מס לבוגר תואר',
  'נקודות זיכוי תואר ראשון',
  'נקודות זיכוי לאחר תואר ראשון',
  'נקודות זיכוי תואר שני',
  'נקודות זיכוי תואר שלישי',
  'נקודות זיכוי תעודת מקצוע',
  'טופס 119 תעודת מקצוע',
  'טופס 119 תעודת הוראה',
  'טופס 119 התמחות',
  'תעודת זכאות לתואר',
  'שווי נקודת זיכוי 2026',
  'סעיף 40ג',
  'סעיף 40ד',
  'סעיף 40ה',
]
const employmentAgreementSeoKeywords = [
  'הסכם עבודה אישי',
  'הסכם עבודה אישי לדוגמה',
  'הסכם עבודה אישי word',
  'הסכם עבודה אישי PDF',
  'הסכם עבודה אישי להורדה',
  'תבנית הסכם עבודה אישי',
  'דוגמה להסכם עבודה אישי',
  'חוזה עבודה',
  'חוזה עבודה לדוגמה',
  'חוזה העסקה',
  'חוזה העסקה לדוגמה',
  'תבנית חוזה עבודה',
  'נוסח הסכם עבודה',
  'הסכם העסקה אישי',
  'הסכם עבודה דיגיטלי',
  'הסכם עבודה אונליין',
  'חוק הודעה לעובד',
  'חוק הודעה לעובד ולמועמד לעבודה',
  'הודעה לעובד על תנאי עבודה',
  'טופס הודעה לעובד',
  'סעיפי חובה בחוזה עבודה',
  'מה חייב להופיע בחוזה עבודה',
  'מה צריך להיות בהסכם עבודה',
  'תקופת ניסיון בחוזה עבודה',
  'הודעה מוקדמת בחוזה עבודה',
  'הסכם עבודה למשרה מלאה',
  'הסכם עבודה למשרה חלקית',
  'הסכם עבודה שעתי',
  'חוזה עבודה לתקופה קצובה',
  'הסכם עבודה אישי מול הסכם קיבוצי',
  'חוזה עבודה צו הרחבה',
  'חוזה עבודה למשאבי אנוש',
  'הסכם עבודה לעובד חדש',
  'הסכם עבודה לקליטת עובד',
  'חתימה דיגיטלית על חוזה עבודה',
  'חוזה העסקה דיגיטלי',
  'תנאים סוציאליים בחוזה עבודה',
  'הפרשות לפנסיה בחוזה עבודה',
  'האם חובה חוזה עבודה בכתב',
  'הסכם העסקת עובד',
  'חוזה העסקה לעובד',
  'הסכם העסקה לדוגמה',
  'שכר בחוזה עבודה',
  'רכיבי שכר בהסכם עבודה',
  'מועד תשלום שכר בחוזה עבודה',
]
const employeeOnboardingSeoKeywords = [
  'טופס קליטת עובד חדש',
  'טופס קליטת עובד',
  'טופס עובד חדש',
  'טופס קליטה לעובד חדש',
  'תבנית קליטת עובד',
  'תבנית קליטת עובדים',
  'תהליך קליטת עובד',
  'צ׳קליסט קליטת עובד',
  'טופס onboarding',
  'onboarding בעברית',
  'טופס תחילת עבודה',
  'טופס משאבי אנוש',
  'טופס קליטה למעסיקים',
  'קליטת עובדים ללא חתימה',
  'טופס פרטי עובד',
  'טופס איסוף פרטי עובד',
  'מה כולל טופס קליטת עובד',
  'קליטת עובד חדש בעסק',
  'טופס קליטת עובד למשאבי אנוש',
  'איסוף פרטי עובד ללא חתימה',
]
const rentalAgreementSeoKeywords = [
  'חוזה שכירות',
  'הסכם שכירות',
  'חוזה שכירות לדוגמה',
  'הסכם שכירות לדוגמה',
  'הסכם שכירות לדוגמא חינם',
  'נוסח הסכם שכירות',
  'נוסח חוזה שכירות',
  'תבנית חוזה שכירות',
  'טופס חוזה שכירות',
  'חוזה שכירות להורדה',
  'חוזה שכירות להדפסה',
  'חוזה שכירות קצר להדפסה',
  'חוזה שכירות word',
  'חוזה שכירות PDF',
  'חוזה שכירות דיגיטלי',
  'חוזה שכירות אונליין',
  'חוזה שכירות מקוון',
  'חוזה שכירות למגורים',
  'חוזה שכירות לדירה',
  'הסכם שכירות דירה',
  'חוזה שכירות לעסק',
  'חוזה שכירות לעסק word',
  'חוזה שכירות מסחרי',
  'חוזה שכירות לחנות',
  'חוזה שכירות למשרד',
  'חוזה שכירות קצר טווח',
  'נספח הארכת חוזה שכירות',
  'נספח הארכת חוזה שכירות word',
  'הארכת חוזה שכירות',
  'נספח לחוזה שכירות',
  'חידוש חוזה שכירות',
  'סעיפים בחוזה שכירות',
  'מה חייב לכלול חוזה שכירות',
  'פיקדון בחוזה שכירות',
  'בטוחות בחוזה שכירות',
  'שטר חוב שכירות',
  'ערבות בנקאית שכירות',
  'חוק שכירות הוגנת',
  'חתימה דיגיטלית על חוזה שכירות',
  'חתימה על חוזה שכירות אונליין',
  'חוזה שכירות בין משכיר לשוכר',
  'חוזה שכירות חינם',
  'חוזה שכירות חינם 2026',
  'חוזה שכירות בלתי מוגנת',
  'חוזה שכירות סטנדרטי',
  'חוזה שכירות 2026',
]
// The page override's keywords leave out what this template does not deliver,
// such as a Word file.
const rentalAgreementJsonLdKeywords = computed(() => (
  templatePageOverride.value?.keywords?.length ? templatePageOverride.value.keywords : rentalAgreementSeoKeywords
))
const charitableSurveySeoKeywords = [
  'סקר הערכת תוכנית',
  'הערכת תוכנית חברתית',
  'סקר הערכת תוכנית בעברית',
  'שאלון הערכת תוכנית',
  'מדידת השפעה חברתית',
  'מדידה והערכה לעמותות',
  'סקר משוב לעמותה',
  'סקר הערכת פרויקט',
  'הערכת תוכנית חינוכית',
  'סקר הערכת קורס',
  'סקר אנונימי',
  'סקר NPS',
  'שאלון משוב למשתתפים',
  'טופס משוב למתנדבים',
  'מודל לוגי',
  'תפוקות מול תוצאות',
  'דיווח השפעה לתורמים',
  'סקר סיום תוכנית',
  'הערכת תוכנית מנטורינג',
  'סקר הערכת אירוע קהילתי',
]
const parentTeacherSeoKeywords = [
  'טופס פגישת הורים מורים',
  'טופס בקשת פגישה עם המורה',
  'תיאום פגישת הורים',
  'שיחת הורים מורה',
  'בקשת פגישה עם מחנכת',
  'טופס יום הורים',
  'תיאום יום הורים',
  'טופס שיחות הורים',
  'בקשת פגישה בית ספר',
  'טופס תיאום פגישה למורה',
  'פגישת הורים מורים בעברית',
  'טופס פנייה למחנך',
  'תיאום שיחה אישית בבית ספר',
  'טופס בקשת שיחה עם יועצת',
  'ניהול בקשות לפגישות הורים',
  'טופס תיאום פגישות לבית ספר',
  'שיחת מעקב הורים מורה',
  'טופס לקביעת פגישה עם מורה מקצועי',
  'תבנית טופס שיחת הורים',
  'בקשת פגישה עם רכז שכבה',
]
const fieldTripSeoKeywords = [
  'טופס אישור הורים לטיול',
  'אישור הורים לטיול',
  'טופס אישור הורים לטיול בית ספר',
  'אישור הורים לטיול בית ספר',
  'אישור יציאה לטיול',
  'טופס אישור יציאה לטיול',
  'אישור הורים ליציאה לטיול',
  'טופס הסכמת הורים',
  'הסכמת הורים לטיול',
  'הסכמת הורים לטיול בית ספר',
  'טופס אישור הורים לטיול להורדה',
  'טופס אישור הורים לטיול מקוון',
  'אישור הורים לטיול קייטנה',
  'אישור הורים לטיול דיגיטלי',
  'אישור השתתפות בטיול',
  'טופס הצהרת בריאות לטיול',
  'אישור הורים לתנועת נוער',
  'טופס אישור הורים ליום כיף',
  'תבנית אישור הורים לטיול',
  'אישור הורים לטיול עם חתימה דיגיטלית',
]
const garbageCollectionSeoKeywords = [
  'טופס בקשת פינוי אשפה',
  'בקשת פינוי אשפה',
  'טופס פינוי אשפה',
  'טופס פינוי גזם',
  'בקשת פינוי גזם',
  'טופס פינוי פסולת גושית',
  'פינוי פסולת גושית',
  'טופס פינוי פסולת',
  'פינוי אשפה אונליין',
  'טופס פינוי אשפה לרשות מקומית',
  'טופס פינוי אשפה לוועד בית',
  'טופס פינוי פסולת לחברת ניהול',
  'בקשת פינוי מחזור',
  'טופס פינוי פסולת אלקטרונית',
  'פינוי פסולת מסוכנת',
  'מוקד 106 פינוי אשפה',
  'תיאום פינוי אשפה',
  'טופס פינוי פסולת בעברית',
  'תבנית טופס פינוי אשפה',
  'פינוי פסולת לעסקים',
  'בקשת פינוי אשפה חריגה',
  'דיווח לפינוי פסולת',
]

const productReturnSeoKeywords = [
  'טופס החזרת מוצר',
  'טופס החזרה והחלפה',
  'טופס החלפת מוצר',
  'בקשת החזרת מוצר',
  'טופס החזרת מוצר בעברית',
  'טופס החזרת מוצר אונליין',
  'טופס החזרות לחנות אונליין',
  'מדיניות החזרות והחלפות',
  'טופס ביטול עסקה והחזר כספי',
  'החזרת מוצר פגום',
  'החלפת מוצר שגוי',
  'טופס החזרה לאיקומרס',
  'ניהול החזרות והחלפות',
  'טופס החזר כספי',
  'תבנית טופס החזרת מוצר',
  'בקשת החלפה או החזר',
  'טופס שירות לקוחות החזרות',
  'זכות החזרת מוצר',
  'טופס החזרה לחנות',
  'טופס בקשת החזרה',
  'החזרת מוצר תוך 14 יום',
  'טופס החזרות למותג',
]

const employmentConfirmationSeoKeywords = [
  'אישור העסקה',
  'נוסח אישור העסקה',
  'אישור העסקה לדוגמה',
  'דוגמה לאישור העסקה',
  'מכתב אישור העסקה',
  'תבנית אישור העסקה',
  'אישור העסקה word',
  'אישור העסקה PDF',
  'אישור העסקה להורדה',
  'אישור העסקה למילוי',
  'אישור העסקה אונליין',
  'אישור העסקה דיגיטלי',
  'אישור מעסיק',
  'מכתב אישור מעסיק',
  'נוסח אישור מעסיק',
  'מה זה אישור מעסיק',
  'אישור מעסיק על תקופת העסקה',
  'אישור העסקה לבנק',
  'אישור העסקה למשכנתא',
  'אישור העסקה לשגרירות',
  'אישור העסקה לויזה',
  'אישור העסקה לשכירות',
  'טופס אישור העסקה',
  'טופס אישור העסקה לעובד',
  'אישור עבודה',
  'מכתב אישור עבודה',
  'אישור העסקה לעובד',
  'אישור העסקה לעובד שסיים',
  'אישור תקופת העסקה',
  'אישור העסקה עם שכר',
  'אישור העסקה חתום',
]

const templateSeoKeywords = computed(() => {
  if (templatePageOverride.value?.keywords?.length) return templatePageOverride.value.keywords.join(', ')
  if (isForm101Template.value) return form101SeoKeywords.join(', ')
  if (isForm116Template.value) return form116SeoKeywords.join(', ')
  if (isForm119Template.value) return form119SeoKeywords.join(', ')
  if (isForm1345Template.value) return form1345SeoKeywords.join(', ')
  if (isForm1346Template.value) return form1346SeoKeywords.join(', ')
  if (isForm250Template.value) return form250SeoKeywords.join(', ')
  if (isForm5329Template.value) return form5329SeoKeywords.join(', ')
  if (isEmploymentAgreementTemplate.value) return employmentAgreementSeoKeywords.join(', ')
  if (isEmploymentConfirmationTemplate.value) return employmentConfirmationSeoKeywords.join(', ')
  if (isEmployeeOnboardingTemplate.value) return employeeOnboardingSeoKeywords.join(', ')
  if (isRentalAgreementTemplate.value) return rentalAgreementSeoKeywords.join(', ')
  if (isWorkLogTemplate.value) return workLogSeoKeywords.join(', ')
  if (isResidentsMeetingTemplate.value) return residentsMeetingSeoKeywords.join(', ')
  if (isPriceQuoteTemplate.value) return priceQuoteSeoKeywords.join(', ')
  if (isBuildingCommitteeReceiptTemplate.value) return buildingCommitteeReceiptSeoKeywords.join(', ')
  if (isCommitteeElectionTemplate.value) return committeeElectionSeoKeywords.join(', ')
  if (isCarSaleAgreementTemplate.value) return carSaleAgreementSeoKeywords.join(', ')
  if (isWorkCompletionTemplate.value) return workCompletionSeoKeywords.join(', ')
  if (isNdaTemplate.value) return ndaSeoKeywords.join(', ')
  if (isDiscSurveyTemplate.value) return discSurveySeoKeywords.join(', ')
  if (isAlumniCareerSurveyTemplate.value) return alumniCareerSurveySeoKeywords.join(', ')
  if (isCharitableSurveyTemplate.value) return charitableSurveySeoKeywords.join(', ')
  if (isParentTeacherTemplate.value) return parentTeacherSeoKeywords.join(', ')
  if (isFieldTripTemplate.value) return fieldTripSeoKeywords.join(', ')
  if (isGarbageCollectionTemplate.value) return garbageCollectionSeoKeywords.join(', ')
  if (isProductReturnTemplate.value) return productReturnSeoKeywords.join(', ')
  if (isAlumniFeedbackTemplate.value) return alumniFeedbackSeoKeywords.join(', ')
  if (isCustomerFeedbackTemplate.value) return customerFeedbackSeoKeywords.join(', ')
  if (isProductFeedbackTemplate.value) return productFeedbackSeoKeywords.join(', ')
  if (isCourseEvaluationTemplate.value) return courseEvaluationSeoKeywords.join(', ')
  if (isPatientSatisfactionTemplate.value) return patientSatisfactionSeoKeywords.join(', ')
  if (isGamingPreferencesTemplate.value) return gamingPreferencesSeoKeywords.join(', ')
  if (isGamingTournamentTemplate.value) return gamingTournamentSeoKeywords.join(', ')
  if (isGameBetaTesterTemplate.value) return gameBetaTesterSeoKeywords.join(', ')
  if (isGameMerchTemplate.value) return gameMerchSeoKeywords.join(', ')
  if (isProductReviewTemplate.value) return productReviewSeoKeywords.join(', ')
  if (isPatientRegistrationTemplate.value) return patientRegistrationSeoKeywords.join(', ')
  if (isPrescriptionRefillTemplate.value) return prescriptionRefillSeoKeywords.join(', ')
  if (isPoliticalPetitionTemplate.value) return politicalPetitionSeoKeywords.join(', ')
  if (templateSlugKeywords.value) return templateSlugKeywords.value.join(', ')
  return null
})
const form101QuickFacts = [
  {
    label: 'שנת מס ומהדורה',
    value: 'שדה שנת המס ב-PDF ריק; חותמת 11.2025 היא מהדורת הקובץ, לא שנת ההצהרה.',
  },
  {
    label: 'למי זה רלוונטי',
    value: 'עובדים שכירים, עובדים חדשים, מעסיקים, חשבות שכר ומקבלי קצבת פנסיה.',
  },
  {
    label: 'מתי מגישים',
    value: 'בתוך 7 ימים מתחילת העבודה, ושוב בתחילת כל שנת מס. על שינוי בפרטים מודיעים למעסיק בתוך שבוע.',
  },
  {
    label: 'מה מצרפים',
    value: 'צילום תעודת זהות עם ספח (שוב רק אם הפרטים השתנו), ואת האישור שכל סעיף שמסמנים בחלק ח׳ דורש.',
  },
  {
    label: 'נקודת זיכוי',
    value: 'נקודת זיכוי שווה 242 ₪ לחודש בשנת המס 2026, לפי חוברת הניכויים של רשות המסים.',
  },
]
const form101JumpLinks = [
  { label: 'הורדת PDF', href: '#form-101-pdf-download' },
  { label: 'מתי מגישים', href: '#form-101-overview' },
  { label: 'שנת מס ומהדורה', href: '#form-101-tax-year-2026' },
  { label: 'הכנה לשנה חדשה', href: '#form-101-whats-new-2026' },
  { label: 'איך למלא', href: '#form-101-how-to-fill' },
  { label: 'מסמכים לצירוף', href: '#form-101-attachments' },
  { label: 'נקודות זיכוי', href: '#form-101-credit-points' },
  { label: 'עבודה נוספת ותיאום מס', href: '#form-101-tax-coordination' },
  { label: 'אם לא מגישים', href: '#form-101-not-submitted' },
  { label: 'שינויים במהלך השנה', href: '#form-101-update-details' },
  { label: 'גמלאים ופנסיה', href: '#form-101-pension-recipients' },
  { label: 'עובדי מדינה ושב"ס', href: '#form-101-state-employees' },
  { label: 'הפניקס וחילן', href: '#form-101-digital-systems' },
  { label: 'דיגיטלי או הדפסה', href: '#form-101-digital-vs-pdf' },
  { label: 'כרטיס עובד 101', href: '#form-101-employee-card-bundle' },
  { label: 'מקור רשמי', href: '#form-101-official-source' },
]
const form101PageSections = [
  {
    name: 'מהו טופס 101 ומתי מגישים אותו',
    id: '#form-101-overview',
    description: 'השם הרשמי, מה המעסיק עושה בטופס והמועדים לפי תקנה 2: בתוך שבוע מתחילת העבודה, בכל שנת מס ובכל שינוי.',
  },
  {
    name: 'שנת המס אינה מהדורת הקובץ',
    id: '#form-101-tax-year-2026',
    description: 'שדה שנת המס ריק; חותמת 11.2025 והמספר בשם הקובץ אינם שנת ההצהרה.',
  },
  {
    name: 'מה בודקים לפני שנת מס חדשה?',
    id: '#form-101-whats-new-2026',
    description: 'המהדורה שבתוקף, שווי נקודת זיכוי והכללים לטופס אלקטרוני, כפי שנבדקו ב-6 בנובמבר 2026.',
  },
  {
    name: 'הורדת טופס 101 PDF להדפסה',
    id: '#form-101-pdf-download',
    description: 'ה-PDF הרשמי והגרסה הנגישה, חינם וללא הרשמה, ואיך מדפיסים.',
  },
  {
    name: 'איך למלא טופס 101',
    id: '#form-101-how-to-fill',
    description: 'מה ממלאים בכל חלק של הטופס, מא׳ ועד י׳, ושתי טעויות שעולות ביוקר.',
  },
  {
    name: 'אילו מסמכים לצרף לטופס 101',
    id: '#form-101-attachments',
    description: 'צילום זהות וספח, והאישור שכל סעיף בחלק ח׳ דורש.',
  },
  {
    name: 'נקודות זיכוי בטופס 101',
    id: '#form-101-credit-points',
    description: 'שווי נקודת זיכוי בשנת המס 2026, הנקודות של כל תושב ותושבת, ומחשבון לספירת הנקודות.',
  },
  {
    name: 'עבודה נוספת או קצבה: איפה מקבלים את נקודות הזיכוי',
    id: '#form-101-tax-coordination',
    description: 'הצהרה על הכנסה נוספת, הקלות אצל המעסיק העיקרי בלבד ותיאום מס, עם דוגמה.',
  },
  {
    name: 'מה קורה אם לא מגישים טופס 101',
    id: '#form-101-not-submitted',
    description: 'ניכוי מס בשיעור המרבי לפי תקנה 5, ובקשת החזר בטופס 135.',
  },
  {
    name: 'עדכון טופס 101 באמצע השנה',
    id: '#form-101-update-details',
    description: 'הודעה על שינוי בתוך שבוע, ואילו שינויים מצריכים עדכון.',
  },
  {
    name: 'טופס 101 לגמלאים ולמקבלי פנסיה',
    id: '#form-101-pension-recipients',
    description: 'ההקלות של רשות המסים בהגשת הטופס למקבלי קצבה, בתוקף עד 31 בדצמבר 2030.',
  },
  {
    name: 'טופס 101 לעובדי מדינה, שב"ס ומשרד החינוך',
    id: '#form-101-state-employees',
    description: 'ממלאים ומוסרים למעסיק כמו כל עובד: בטופס המודפס או במערכת שרשות המסים אישרה.',
  },
  {
    name: 'טופס 101 דיגיטלי: הפניקס, חילן ומערכות שכר',
    id: '#form-101-digital-systems',
    description: 'מילוי במערכת שאליה הפנה המעסיק או הגוף המשלם, ולא ב-Formy.',
  },
  {
    name: 'PDF להדפסה או מסלול אלקטרוני של המעסיק',
    id: '#form-101-digital-vs-pdf',
    description: 'מה הכללים של רשות המסים דורשים ממערכת לטופס 101 אלקטרוני.',
  },
  {
    name: 'כרטיס עובד 101 וקליטת עובד הם תהליכים נפרדים',
    id: '#form-101-employee-card-bundle',
    description: 'כרטיס המס, קליטה רגילה ללא חתימה והסכם עבודה הם תהליכים נפרדים, לא חבילת מסמכים אוטומטית.',
  },
  {
    name: 'טופס 101 רשמי ורשות המסים',
    id: '#form-101-official-source',
    description: 'המקורות שעליהם נשען העמוד ומתי קראנו אותם.',
  },
]

// The same facts and sections as the form-116 page override
// (data/templates/pages/form-116.json), which replaces these at runtime
// (applyEnhancedConfigOverride); keep the two in step.
const form116QuickFacts = [
  {
    label: 'איפה עורכים',
    value: 'בשירות התיאום המקוון של רשות המסים, ללא תשלום. טופס 116 בנייר מגישים לפקיד השומה, בעיקר מי שהשירות המקוון לא פתוח בפניו.',
  },
  {
    label: 'למי זה רלוונטי',
    value: 'מי שיש לו הכנסות מכמה משלמים באותה שנה, כמו שני מעסיקים או משכורת וקצבה, ומי שזכאי להקלות במס.',
  },
  {
    label: 'מה מכינים',
    value: 'מספרי תיקי הניכויים של כל המשלמים, רצוי תלוש מכל משלם, ומסמכים לכל הקלה שמבקשים.',
  },
  {
    label: 'בלי תיאום',
    value: 'המעסיק או המשלם שאינו העיקרי מנכה מס מרבי של 47%. מס שנוכה ביתר בשנה שהסתיימה מבקשים בחזרה בבקשה להחזר מס.',
  },
]
const form116JumpLinks = [
  { label: 'תיאום מקוון או טופס 116', href: '#form-116-online-vs-paper' },
  { label: 'טופס 116 להורדה (PDF)', href: '#form-116-pdf-download' },
  { label: 'מה מכינים', href: '#form-116-attachments' },
  { label: 'פנסיונרים, עסק זעיר, דמי לידה', href: '#form-116-situations' },
  { label: 'אחרי ההגשה', href: '#form-116-tax-approval' },
  { label: 'שינוי, ביטול וחידוש', href: '#form-116-validity-renewal' },
  { label: 'חישוב לדוגמה', href: '#form-116-tax-savings' },
  { label: 'טופס 116א', href: '#form-116a' },
  { label: 'התבנית ב-Formy', href: '#form-116-digital-vs-pdf' },
]
const form116PageSections = [
  {
    name: 'תיאום מקוון או טופס 116',
    id: '#form-116-online-vs-paper',
    description: 'מי עורך תיאום באתר רשות המסים, ומי שהשירות המקוון לא פתוח בפניו ופונה לפקיד השומה.',
  },
  {
    name: 'טופס 116 להורדה (PDF)',
    id: '#form-116-pdf-download',
    description: 'ה-PDF של רשות המסים, מהדורה 12.2024, ומה כתוב בהנחיות שבטופס.',
  },
  {
    name: 'מה מכינים',
    id: '#form-116-attachments',
    description: 'תיקי ניכויים, תלושים ומסמכים לכל הקלה, לפי עמוד השירות והמדריך של רשות המסים.',
  },
  {
    name: 'פנסיונרים, עסק זעיר, דמי לידה',
    id: '#form-116-situations',
    description: 'מה מיוחד בתיאום לפנסיונרים, לבעלי עסק זעיר ולמי שקיבל דמי לידה או דמי אבטלה.',
  },
  {
    name: 'אחרי ההגשה',
    id: '#form-116-tax-approval',
    description: 'מתי מגיעים האישורים, ואיך מוסרים אותם לכל מעסיק או משלם.',
  },
  {
    name: 'שינוי, ביטול וחידוש',
    id: '#form-116-validity-renewal',
    description: 'מה עושים כשעבודה מתחילה או נגמרת, מכתב הארכת התוקף, והחזר על מס שנוכה ביתר.',
  },
  {
    name: 'חישוב לדוגמה',
    id: '#form-116-tax-savings',
    description: 'כמה מנוכה מהכנסה נוספת עם תיאום ובלעדיו, לפי מדרגות המס החודשיות לשנת 2026.',
  },
  {
    name: 'טופס 116א',
    id: '#form-116a',
    description: 'זיכוי בגין קרוב עם מוגבלות: נקודות זיכוי לפי סעיף 45, או זיכוי על החזקה במוסד לפי סעיף 44.',
  },
  {
    name: 'התבנית ב-Formy',
    id: '#form-116-digital-vs-pdf',
    description: 'איך התבנית אוספת את הנתונים והמסמכים לפני התיאום, ומה היא לא עושה.',
  },
]

// The same facts and sections as the form-119 page override
// (data/templates/pages/form-119.json), which replaces these at runtime
// (applyEnhancedConfigOverride); keep the two in step.
const form119QuickFacts = [
  {
    label: 'מה זה',
    value: 'בקשה לנקודות זיכוי במס על תואר אקדמי או על תעודת מקצוע, לפי סעיפים 40ג עד 40ה לפקודת מס הכנסה.',
  },
  {
    label: 'איפה מגישים',
    value: 'מצרפים לטופס 101 אצל המעסיק, או מבקשים את ההטבה בתיאום מס מקוון באתר רשות המסים. אין טופס 119 מקוון.',
  },
  {
    label: 'כמה נקודות',
    value: 'למי שסיים מ-2023: על תואר ראשון נקודה אחת עד 3 שנים, על תואר שני חצי נקודה עד שנתיים, לפי מספר שנות הלימוד.',
  },
  {
    label: 'שווי ב-2026',
    value: '242 ש"ח לחודש לכל נקודת זיכוי, 2,904 ש"ח לשנה, לפי לוח הניכויים של רשות המסים.',
  },
]
const form119JumpLinks = [
  { label: 'טופס 119 להורדה (PDF)', href: '#form-119-pdf-download' },
  { label: 'מה יש בטופס', href: '#form-119-includes' },
  { label: 'כמה נקודות ולכמה שנים', href: '#form-119-tax-credit-points' },
  { label: 'אחרי התמחות', href: '#form-119-interns-residents' },
  { label: 'סיימתם בין 2014 ל-2022', href: '#form-119-year-by-year' },
  { label: 'שווי נקודת זיכוי ב-2026', href: '#form-119-credit-value-2026' },
  { label: 'איך מקבלים את ההטבה', href: '#form-119-employer-submission' },
  { label: 'מה מצרפים', href: '#form-119-attachments' },
  { label: 'שנים שעברו', href: '#form-119-refund-6-years' },
  { label: 'התבנית ב-Formy', href: '#form-119-digital-vs-pdf' },
]
const form119PageSections = [
  {
    name: 'טופס 119 להורדה (PDF)',
    id: '#form-119-pdf-download',
    description: 'ה-PDF של רשות המסים, מהדורת 11.2024, והגרסאות המונגשות.',
  },
  {
    name: 'מה יש בטופס',
    id: '#form-119-includes',
    description: 'פרטי המעביד והעובד, שנת המס, ששת המסלולים, ההצהרה, והקודים לשדה 181/182 בדוח השנתי.',
  },
  {
    name: 'כמה נקודות ולכמה שנים',
    id: '#form-119-tax-credit-points',
    description: 'הנקודות לכל מסלול למי שסיים מ-2023, לפי עמוד השירות, דברי ההסבר והפקודה.',
  },
  {
    name: 'אחרי התמחות',
    id: '#form-119-interns-residents',
    description: 'הבחירה אם להתחיל בשנה שאחרי התואר או בשנה שאחרי ההתמחות.',
  },
  {
    name: 'סיימתם בין 2014 ל-2022',
    id: '#form-119-year-by-year',
    description: 'שנת מס אחת לבחירה, השנה שאחרי הסיום או זו שאחריה.',
  },
  {
    name: 'שווי נקודת זיכוי ב-2026',
    id: '#form-119-credit-value-2026',
    description: '242 ש"ח לחודש לפי לוח הניכויים של רשות המסים, ולמה החיסכון תלוי במס שמשלמים.',
  },
  {
    name: 'איך מקבלים את ההטבה',
    id: '#form-119-employer-submission',
    description: 'דרך המעסיק עם טופס 101, בתיאום מס מקוון, אצל פקיד השומה או בדוח השנתי.',
  },
  {
    name: 'מה מצרפים',
    id: '#form-119-attachments',
    description: 'תלוש אחרון מכל משלם, אישור זכאות לתואר או לתעודת מקצוע, ואישורים על הטבות נוספות.',
  },
  {
    name: 'שנים שעברו',
    id: '#form-119-refund-6-years',
    description: 'בקשה להחזר מס עד 6 שנים אחורה, או תיקון דוח למי שחייב בהגשה.',
  },
  {
    name: 'התבנית ב-Formy',
    id: '#form-119-digital-vs-pdf',
    description: 'מה התבנית אוספת מהעובד מול הסעיפים של טופס 119, ומה היא לא עושה.',
  },
]

// The same facts and sections as the form-1345 page override
// (data/templates/pages/form-1345.json), which replaces these at runtime
// (applyEnhancedConfigOverride); keep the two in step.
const form1345QuickFacts = [
  {
    label: 'תנאי ההכנסה במס הכנסה',
    value: 'הכנסה בשנת המס, בלי רווח הון, של יותר מ-3 מיליון ש"ח, או רווח הון של יותר מ-1.5 מיליון ש"ח כשחוות הדעת ניתנה בקשר אליו (סעיף 131ד(ז) לפקודה, כפי שההערות לטופס מסבירות אותו). בעמוד השירות כתוב "תמורה" במקום רווח הון.',
  },
  {
    label: 'מועד במס הכנסה',
    value: 'בדוח השנתי לשנת המס שבה יתרון המס מובא בחשבון. חוות דעת שהתקבלה אחרי שהדוח הוגש: בתוך 60 ימים מיום קבלתה (סעיף 131ד(ב) ו-(ה)).',
  },
  {
    label: 'מועד במע"מ, במכס ובמס קנייה',
    value: 'בתוך 60 ימים מתום שנת המס שבה התקבל יתרון המס (סעיף 67ג(ב) לחוק מע"מ, וכך גם בטופסי המכס ומס הקנייה). במע"מ, חוות דעת שהתקבלה אחרי תום השנה: בתוך 60 ימים מיום קבלתה.',
  },
  {
    label: 'מה לא מוסרים',
    value: 'את חוות הדעת עצמה. בדיווח מפרטים רק את קבלתה, את הפעולה או הנכס שבה ואת סוג סוגיית המיסוי (סעיף 131ד(ב)).',
  },
]
const form1345JumpLinks = [
  { label: 'מה זה טופס 1345', href: '#form-1345-what-is' },
  { label: 'על מי חלה החובה', href: '#form-1345-who-must-file' },
  { label: 'מה ממלאים בטופס הרשמי', href: '#form-1345-how-to-fill' },
  { label: 'איך מגישים', href: '#form-1345-submission' },
  { label: 'שאלון ללקוח לפני המילוי', href: '#form-1345-client-questionnaire' },
  { label: 'טופס 1345 וטופס 1346', href: '#form-1345-vs-1346' },
  { label: 'מה קורה אם לא מדווחים', href: '#form-1345-penalty' },
  { label: 'מה העמוד הזה לא עושה', href: '#form-1345-limits' },
]
const form1345PageSections = [
  {
    name: 'מה זה טופס 1345',
    id: '#form-1345-what-is',
    description: 'מתי חוות דעת חייבת בדיווח: שכר טרחה שתלוי ביתרון המס, או תכנון מדף.',
  },
  {
    name: 'על מי חלה החובה',
    id: '#form-1345-who-must-file',
    description: 'מי פטור במס הכנסה, ומי פטור במע"מ, במכס ובמס קנייה.',
  },
  {
    name: 'מה ממלאים בטופס הרשמי',
    id: '#form-1345-how-to-fill',
    description: 'הטופס של מס הכנסה, מהדורת 10.2021, חלק אחר חלק.',
  },
  {
    name: 'איך מגישים',
    id: '#form-1345-submission',
    description: 'במס הכנסה עם הדוח השנתי, ובמע"מ, במכס ובמס קנייה בטופס נפרד לכל אחד.',
  },
  {
    name: 'שאלון ללקוח לפני המילוי',
    id: '#form-1345-client-questionnaire',
    description: 'מה השאלון אוסף מול חלקי הטופס, מה חסר בו, ואיך שומרים על חוות הדעת.',
  },
  {
    name: 'טופס 1345 וטופס 1346',
    id: '#form-1345-vs-1346',
    description: 'דיווח על חוות דעת מול דיווח על עמדה, ולמה אלה שתי חובות נפרדות.',
  },
  {
    name: 'מה קורה אם לא מדווחים',
    id: '#form-1345-penalty',
    description: 'דוח שנחשב כאילו לא הוגש, וקנס גירעון של 30% שפקיד השומה רשאי להטיל.',
  },
  {
    name: 'מה העמוד הזה לא עושה',
    id: '#form-1345-limits',
    description: 'העמוד אינו ייעוץ מס, איפה הוא שונה מעמוד השירות, ומתי קראנו את המקורות.',
  },
]

// The same facts and sections as the form-1346 page override
// (data/templates/pages/form-1346.json), which replaces these at runtime
// (applyEnhancedConfigOverride); keep the two in step.
const form1346QuickFacts = [
  {
    label: 'ספים במס הכנסה',
    value: 'יתרון מס של יותר מ-5 מיליון ש"ח בשנת המס, או של יותר מ-10 מיליון ש"ח במהלך ארבע שנות מס לכל היותר (סעיף 131ה לפקודה).',
  },
  {
    label: 'ספים במע"מ, במכס ובבלו',
    value: 'יתרון מס של יותר מ-2 מיליון ש"ח בשנה, או של יותר מ-5 מיליון ש"ח במהלך ארבע שנים לכל היותר (סעיף 67ד לחוק מע"מ, וכך גם בטופסי המכס והבלו).',
  },
  {
    label: 'מועד במס הכנסה',
    value: 'עם הדוח השנתי, או בתוך 60 ימים מיום שהוגש (סעיף 131ה(ג) ו-(ד)).',
  },
  {
    label: 'מועד במע"מ, במכס ובבלו',
    value: 'בתוך 60 ימים מתום שנת המס שבה ננקטה העמדה (סעיף 67ד(ג) לחוק מע"מ, וכך גם בטופסי המכס והבלו).',
  },
]
const form1346JumpLinks = [
  { label: 'מה זה טופס 1346', href: '#form-1346-what-is' },
  { label: 'דוגמה: יתרון על פני כמה שנים', href: '#form-1346-example' },
  { label: 'על מי חלה החובה', href: '#form-1346-who-must-file' },
  { label: 'איפה רשימת העמדות', href: '#form-1346-positions-list' },
  { label: 'הטופס הרשמי לכל תחום', href: '#form-1346-pdf-download' },
  { label: 'שאלון ללקוח לפני המילוי', href: '#form-1346-client-questionnaire' },
  { label: 'טופס 1346 וטופס 1345', href: '#form-1346-vs-1345' },
  { label: 'מה קורה אם לא מדווחים', href: '#form-1346-penalty' },
  { label: 'מה העמוד הזה לא עושה', href: '#form-1346-limits' },
]
const form1346PageSections = [
  {
    name: 'מה זה טופס 1346',
    id: '#form-1346-what-is',
    description: 'מתי עמדה חייבת בדיווח, מה זה יתרון מס, ומה מסמנים בטופס.',
  },
  {
    name: 'דוגמה: יתרון על פני כמה שנים',
    id: '#form-1346-example',
    description: 'עמדה שלא עוברת את הסף השנתי, אבל עוברת את הסף לארבע שנים.',
  },
  {
    name: 'על מי חלה החובה',
    id: '#form-1346-who-must-file',
    description: 'תנאי ההכנסה במס הכנסה, ומי פטור במע"מ, במכס ובבלו.',
  },
  {
    name: 'איפה רשימת העמדות',
    id: '#form-1346-positions-list',
    description: 'העמוד של רשות המסים, הרשימות של 2025, ואיך נראה מספר של עמדה.',
  },
  {
    name: 'הטופס הרשמי לכל תחום',
    id: '#form-1346-pdf-download',
    description: 'הטפסים של מס הכנסה ומע"מ לשנת 2025, של המכס ושל הבלו, ולאן שולחים כל אחד.',
  },
  {
    name: 'שאלון ללקוח לפני המילוי',
    id: '#form-1346-client-questionnaire',
    description: 'מה השאלון אוסף מול הסעיפים של הטופס, ומה הוא לא עושה.',
  },
  {
    name: 'טופס 1346 וטופס 1345',
    id: '#form-1346-vs-1345',
    description: 'דיווח על עמדה מול דיווח על חוות דעת, ולמה אלה שתי חובות נפרדות.',
  },
  {
    name: 'מה קורה אם לא מדווחים',
    id: '#form-1346-penalty',
    description: 'דוח שנחשב כאילו לא הוגש, וקנס גירעון של 30% שפקיד השומה רשאי להטיל.',
  },
  {
    name: 'מה העמוד הזה לא עושה',
    id: '#form-1346-limits',
    description: 'העמוד אינו ייעוץ מס, ומתי קראנו את המקורות.',
  },
]

const form250QuickFacts = [
  {
    label: 'מה זה',
    value: 'הפניה של הביטוח הלאומי שהמעסיק ממלא, חותם ומוסר לעובד שכיר שנפגע בתאונת עבודה, לטיפול רפואי בקופת החולים. הטופס אינו תביעה לדמי פגיעה.',
  },
  {
    label: 'מהדורה',
    value: 'בל/250 (07.2026), בשני עמודים: הטופס ודברי ההסבר למעסיק. מורידים אותו מדף הטופס באתר הביטוח הלאומי.',
  },
  {
    label: 'מי ממלא',
    value: 'המעסיק או מי שהוא מינה ממלא, והמעסיק או בא כוחו המוסמך חותם. העובד מאשר בחתימתו את פרטי התאונה.',
  },
  {
    label: 'איפה מציגים',
    value: 'בקופת החולים שבה העובד חבר. עזרה ראשונה ניתנת גם במד"א, בבית חולים או במרפאה לרפואה דחופה קרובים, והמשך הטיפול בקופה.',
  },
  {
    label: 'מה הוא לא',
    value: 'לא לעובד עצמאי (בל/283) ולא למחלה רגילה. התביעה לדמי פגיעה היא טופס בל/211, בתוך 12 חודשים מיום הפגיעה.',
  },
  {
    label: 'הודעה על התאונה',
    value: 'מוות, או יותר משלושה ימים בלי יכולת להשתכר שכר מלא: המעסיק שולח מיד הודעה בכתב למפקח העבודה האזורי (סעיף 3 לפקודת התאונות ומחלות משלח-היד).',
  },
]
const form250JumpLinks = [
  { label: 'מה זה', href: '#form-250-overview' },
  { label: 'הורדת הטופס', href: '#form-250-pdf-download' },
  { label: 'מי ממלא וחותם', href: '#form-250-who-fills' },
  { label: 'ארבעת החלקים', href: '#form-250-how-to-fill' },
  { label: 'איפה מציגים', href: '#form-250-where-to-bring' },
  { label: 'חובות המעסיק', href: '#form-250-employer-responsibility' },
  { label: 'העלות למעסיק', href: '#form-250-employer-cost' },
  { label: 'דמי פגיעה ומקרים אחרים', href: '#form-250-related-benefits' },
  { label: 'התבנית ב-Formy', href: '#form-250-formy-template' },
  { label: 'מקורות', href: '#form-250-official-source' },
]
const form250PageSections = [
  {
    name: 'מה זה טופס 250',
    id: '#form-250-overview',
    description: 'ההפניה שהמעסיק מוסר לעובד שכיר שנפגע בתאונת עבודה, לטיפול בקופת החולים, ומה הטופס אינו.',
  },
  {
    name: 'איפה מורידים את הטופס הרשמי',
    id: '#form-250-pdf-download',
    description: 'טופס בל/250 במהדורת 07.2026, מדף הטופס באתר הביטוח הלאומי.',
  },
  {
    name: 'מי ממלא ומי חותם',
    id: '#form-250-who-fills',
    description: 'המעסיק או מי שהוא מינה ממלא, המעסיק או בא כוחו המוסמך חותם, והעובד מאשר את פרטי התאונה.',
  },
  {
    name: 'מה יש בארבעת חלקי הטופס',
    id: '#form-250-how-to-fill',
    description: 'פרטי המעסיק, פרטי התובע, פרטי התאונה והצהרת המעסיק.',
  },
  {
    name: 'איפה העובד מציג את הטופס',
    id: '#form-250-where-to-bring',
    description: 'טיפול בקופת החולים בלבד, עזרה ראשונה גם במקום קרוב, והחזר על פינוי באמבולנס.',
  },
  {
    name: 'מה עוד המעסיק חייב לעשות',
    id: '#form-250-employer-responsibility',
    description: 'הודעה בכתב למפקח העבודה האזורי לפי סעיף 3 לפקודה, והחלק של המעסיק בתביעה בטופס בל/211.',
  },
  {
    name: 'מה עולה למעסיק',
    id: '#form-250-employer-cost',
    description: 'השכר על יום הפגיעה, 12 הימים הראשונים, ומעסיק עם הרשאה לפי תקנה 22.',
  },
  {
    name: 'דמי פגיעה, נכות ומקרים אחרים בקצרה',
    id: '#form-250-related-benefits',
    description: 'דמי פגיעה, נכות מעבודה, תאונת דרכים, מחלת מקצוע ועובד עצמאי, כל אחד עם הקישור למקור.',
  },
  {
    name: 'מה התבנית ב-Formy עושה, ומה לא',
    id: '#form-250-formy-template',
    description: 'דוח אירוע פנימי של המעסיק, ואיזה שדה בתבנית מתאים לאיזה חלק בטופס.',
  },
  {
    name: 'מקורות, ומה העמוד הזה לא עושה',
    id: '#form-250-official-source',
    description: 'המקורות שקראנו ומתי, ומה העמוד והתבנית אינם.',
  },
]

const employmentAgreementQuickFacts = [
  {
    label: 'מה זה',
    value: 'תבנית להסכם עבודה אישי בין מעסיק לעובד או לעובדת, בחמישה עמודים, עם שדות לכל עניין שסעיף 2(א)(1) עד (8) לחוק הודעה לעובד ולמועמד לעבודה מונה.',
  },
  {
    label: 'מי ממלא',
    value: 'המעסיק שולח לעובד קישור לטופס, אפשר עם פרטי המעסיק והתנאים ממולאים מראש. העובד ממלא את פרטיו וחותם בעמוד האחרון.',
  },
  {
    label: 'חתימת המעסיק',
    value: 'בתבנית יש שדה חתימה אחד, לעובד. המעסיק חותם בסבב חתימות שמוסיפים בעותק, ומקבל מייל עם קישור אישי אחרי שהעובד שלח.',
  },
  {
    label: 'מסלול',
    value: 'סבב חתימות זמין גם במסלול החינמי: עד 3 שלבים בסבב ועד 5 מסמכים חתומים בחודש קלנדרי.',
  },
  {
    label: 'בסיס חוקי',
    value: 'חוק הודעה לעובד ולמועמד לעבודה, התשס"ב-2002: הודעה בכתב על תנאי העבודה עד 30 ימים מתחילת העבודה, ולנער עד 7 ימים (סעיף 1).',
  },
  {
    label: 'קובץ',
    value: 'ההסכם החתום יורד כקובץ PDF. אין לתבנית קובץ Word להורדה.',
  },
]
const employmentAgreementJumpLinks = [
  { label: 'מתי ההסכם ממלא את החובה', href: '#employment-agreement-when-to-use' },
  { label: 'מה החוק דורש לפרט', href: '#employment-agreement-mandatory-clauses' },
  { label: 'שכר, שעות נוספות ופנסיה', href: '#employment-agreement-salary' },
  { label: 'חתימת העובד והמעסיק', href: '#employment-agreement-signing' },
  { label: 'ניסיון, חופשה והודעה מוקדמת', href: '#employment-agreement-optional-fields' },
  { label: 'אישי, קיבוצי וצו הרחבה', href: '#employment-agreement-personal-vs-collective' },
  { label: 'שכיר או עצמאי', href: '#employment-agreement-vs-service' },
  { label: 'חשוב לדעת', href: '#employment-agreement-disclaimer' },
]
const employmentAgreementPageSections = [
  {
    name: 'מתי הסכם בכתב ממלא את חובת ההודעה לעובד',
    id: '#employment-agreement-when-to-use',
    description: 'המועדים בחוק הודעה לעובד (30 ימים, ולנער 7), הודעה על שינוי בתנאים ומתי אין בה צורך, נטל ההוכחה ופיצויים לדוגמה, עם קישור לנוסח בנבו.',
  },
  {
    name: 'מה החוק דורש לפרט, ואיפה זה בטופס',
    id: '#employment-agreement-mandatory-clauses',
    description: 'טבלה שמצמידה כל עניין בסעיף 2(א)(1) עד (8) לשדות בתבנית, ומה מוסיפים כשחל הסכם קיבוצי או כשמעסיקים דרך קבלן.',
  },
  {
    name: 'שכר, שעות נוספות ופנסיה',
    id: '#employment-agreement-salary',
    description: 'מועד תשלום השכר ושכר מולן לפי חוק הגנת השכר, גמול שעות נוספות לפי חוק שעות עבודה ומנוחה, ושיעורי ההפרשות לפנסיה לפי צווי ההרחבה, עם קישור לכל מקור.',
  },
  {
    name: 'חתימת העובד, חתימת המעסיק וה-PDF',
    id: '#employment-agreement-signing',
    description: 'איך העובד חותם ומוריד PDF, איך מוסיפים סבב חתימות כדי שהמעסיק יחתום, המייל שמקבל מי שחותם בשם המעסיק, ומה המסלול החינמי כולל.',
  },
  {
    name: 'תקופת ניסיון, חופשה והודעה מוקדמת',
    id: '#employment-agreement-optional-fields',
    description: 'שדות הרשות בתבנית, שסעיף 2 לחוק לא מונה, וסעיפים שכדאי לנסח עם עורך דין.',
  },
  {
    name: 'הסכם אישי, הסכם קיבוצי וצו הרחבה',
    id: '#employment-agreement-personal-vs-collective',
    description: 'מה מוסיפים להודעה לעובד כשחל עליו הסכם קיבוצי, ואיך צו הרחבה חל גם בלי הסכם במקום העבודה.',
  },
  {
    name: 'עובד שכיר או נותן שירות עצמאי',
    id: '#employment-agreement-vs-service',
    description: 'מתי מתאים הסכם התקשרות למתן שירותים במקום הסכם עבודה, ואיפה נמצאים שאר מסמכי הקליטה.',
  },
  {
    name: 'חשוב לדעת',
    id: '#employment-agreement-disclaimer',
    description: 'מה הדף לא מכסה, ושהתבנית אינה ייעוץ משפטי.',
  },
]

// Each signed letter is one signed document. The quotas read the plan matrix,
// as freeSubmissionLimit under the CTA does, so no number is typed here. The
// employment confirmation letter's quick facts use the same Lite tier.
const { lite: letterLitePlan } = usePlanMatrix()
const terminationLetterQuickFacts = computed(() => [
  {
    label: 'מה זה',
    value: 'הודעה בכתב מהמעסיק על סיום יחסי העבודה: פיטורים, סיום בהסכמה או אי-חידוש חוזה. בהודעת פיטורים מציינים את היום שבו היא ניתנת ואת היום שבו הפיטורים נכנסים לתוקף (סעיף 2(ג) לחוק הודעה מוקדמת לפיטורים ולהתפטרות).',
  },
  {
    label: 'הודעה מוקדמת',
    value: 'מיום אחד לכל חודש עבודה בתחילת ההעסקה ועד חודש: אחרי שנת העבודה הראשונה לעובד במשכורת, ואחרי שנת העבודה השלישית לעובד בשכר (סעיפים 3 ו-4 לחוק הודעה מוקדמת).',
  },
  {
    label: 'תקופות מוגנות',
    value: 'בהריון, בתקופת לידה והורות ואחריה, בטיפולי פוריות ובשירות מילואים אסור לפטר, או שמותר לפטר רק בהיתר ובתנאים שהחוק קובע. אסור גם לפטר בשל שירות המילואים של בן או בת הזוג, ובהוראת שעה חלה הגנה גם בתקופת השירות הזה, בתנאים שהיא קובעת.',
  },
  {
    label: 'בסיום העבודה',
    value: 'המעסיק חייב לתת אישור בכתב על תחילת יחסי העבודה ועל סיומם. מעסיק שלא נתן אותו עד תום 14 ימים מיום העבודה האחרון, או עד תום 7 ימים מדרישה בכתב, לפי המוקדם, צפוי לקנס (סעיף 8 לחוק הודעה מוקדמת).',
  },
  {
    label: 'מסלול',
    value: `כל מכתב חתום נספר כמסמך חתום אחד: במסלול החינמי ${freePlan.value.signedLimit} בכל חודש קלנדרי, ובמסלול לייט ${letterLitePlan.value.signedLimit} בחודש${letterLitePlan.value.signedWindow === 'period' ? ` (במנוי שנתי, ${signedAllowance(letterLitePlan.value, 'yearly')} בשנה)` : ''}. חותמת חברה בשדה החתימה זמינה ממסלול לייט.`,
  },
])
const terminationLetterJumpLinks = [
  { label: 'מתי שולחים', href: '#termination-letter-when-to-use' },
  { label: 'מה כותבים', href: '#termination-letter-what-to-include' },
  { label: 'נוסח לדוגמה', href: '#termination-letter-sample' },
  { label: 'שימוע', href: '#termination-letter-hearing' },
  { label: 'הודעה מוקדמת', href: '#termination-letter-prior-notice' },
  { label: 'מתי אסור לפטר', href: '#termination-letter-protected-periods' },
  { label: 'פיצויים וטופס 161', href: '#termination-letter-severance' },
  { label: 'גמר חשבון', href: '#termination-letter-final-settlement' },
  { label: 'אישור עזיבת עבודה', href: '#termination-letter-leaving-confirmation' },
  { label: 'למה Formy', href: '#termination-letter-why-formy' },
]
const terminationLetterPageSections = [
  {
    name: 'מתי שולחים מכתב סיום העסקה',
    id: '#termination-letter-when-to-use',
    description: 'פיטורים, סיום בהסכמה או אי-חידוש חוזה, ומה קורה כשעובד מתפטר.',
  },
  {
    name: 'מה כותבים במכתב סיום העסקה',
    id: '#termination-letter-what-to-include',
    description: 'שני התאריכים שסעיף 2(ג) לחוק הודעה מוקדמת דורש, ושאר פרטי המכתב.',
  },
  {
    name: 'נוסח מכתב סיום העסקה לדוגמה',
    id: '#termination-letter-sample',
    description: 'נוסח לדוגמה להעתקה ולהתאמה, לפיטורים או לסיום בהסכמה.',
  },
  {
    name: 'שימוע לפני פיטורים: מה המכתב מתעד',
    id: '#termination-letter-hearing',
    description: 'איך המכתב מתעד אם התקיים שימוע לפני ההחלטה.',
  },
  {
    name: 'הודעה מוקדמת לפיטורים לפי החוק',
    id: '#termination-letter-prior-notice',
    description: 'ימי ההודעה לפי ותק וסוג שכר (סעיפים 3 ו-4), ויתור על העבודה בתקופת ההודעה ופיטורים בלי הודעה.',
  },
  {
    name: 'מתי אסור לפטר: תקופות מוגנות',
    id: '#termination-letter-protected-periods',
    description: 'הריון, תקופת לידה והורות, טיפולי פוריות, שירות מילואים ושירות המילואים של בן או בת הזוג.',
  },
  {
    name: 'פיצויי פיטורים וטופס 161',
    id: '#termination-letter-severance',
    description: 'מי זכאי לפיצויים, כמה ומתי משלמים, ותקרת הפטור ממס בשנים 2024 עד 2027.',
  },
  {
    name: 'גמר חשבון: מה משלמים ומתי',
    id: '#termination-letter-final-settlement',
    description: 'הרכיבים שכדאי לבדוק בגמר החשבון, ומתי משלמים את השכר האחרון.',
  },
  {
    name: 'אישור עזיבת עבודה: האישור על תקופת העבודה',
    id: '#termination-letter-leaving-confirmation',
    description: 'האישור בכתב על תחילת יחסי העבודה ועל סיומם, שהמעסיק חייב לתת בסיום העבודה (סעיף 8).',
  },
  {
    name: 'מכתב סיום העסקה לביטוח הלאומי',
    id: '#termination-letter-national-insurance',
    description: 'מה הביטוח הלאומי מבקש מהמעסיק בתביעת דמי אבטלה.',
  },
  {
    name: 'טעויות נפוצות במכתב פיטורים',
    id: '#termination-letter-common-mistakes',
    description: 'תאריכים חסרים, ימי הודעה שגויים ותקופה מוגנת שלא נבדקה.',
  },
  {
    name: 'למה להפיק מכתב סיום העסקה ב-Formy',
    id: '#termination-letter-why-formy',
    description: 'חתימה על המסך, PDF לתיק העובד ומכסת המסמכים החתומים.',
  },
]

const employeeOnboardingQuickFacts = [
  {
    label: 'מה זה',
    value: 'תבנית בעברית לאיסוף פרטי קשר ותפקיד מעובדים חדשים, ללא דרישת חתימה. כל עובד ממלא הגשה חדשה ונפרדת.',
  },
  {
    label: 'מי משתמש',
    value: 'מעסיקים, צוותי משאבי אנוש ואדמיניסטרציה שאוספים פרטים מעובדים באופן חוזר. עובד שמחפש 101 או אישור העסקה פונה למסלול של המעסיק.',
  },
  {
    label: 'מתי משתמשים',
    value: 'מיד לאחר קבלת עובד/ת חדש/ה, לפני יום העבודה הראשון, או כחלק מצ׳קליסט קליטה דיגיטלי מובנה במחלקת משאבי אנוש.',
  },
  {
    label: 'מה לאסוף',
    value: 'רק פרטים עם מטרה מוגדרת. הסירו שדות שאינם נחוצים, והגדירו גישה, נמעני התראות ומדיניות שמירה לפני איסוף מידע אמיתי.',
  },
  {
    label: 'גבולות התהליך',
    value: 'Free מתאים לאיסוף פרטים ללא חתימה. מסמכי העסקה ו-101 מטופלים בנפרד; Formy אינה מערכת 101 מאושרת ואינה מנהלת תיק עובד מאוחד.',
  },
]
const employeeOnboardingJumpLinks = [
  { label: 'מבט-על', href: '#onboarding-overview' },
  { label: 'מתי להשתמש', href: '#onboarding-when' },
  { label: 'למי מתאים', href: '#onboarding-who' },
  { label: 'אילו פרטים לאסוף', href: '#onboarding-fields' },
  { label: 'צ׳קליסט קליטה', href: '#onboarding-checklist' },
  { label: 'טופס עובד חדש מול כרטיס עובד', href: '#onboarding-new-employee-form' },
  { label: 'כרטיס עובד ותיק עובד', href: '#onboarding-employee-card' },
  { label: 'חבילת קליטה', href: '#onboarding-bundle' },
  { label: 'למה Formy', href: '#onboarding-why-formy' },
]
const employeeOnboardingPageSections = [
  {
    name: 'טופס קליטת עובד חדש מקוון',
    id: '#onboarding-overview',
    description: 'איסוף חוזר של פרטי קשר ותפקיד ללא חתימה, עם הגשה נפרדת לכל עובד.',
  },
  {
    name: 'מתי ולמה להשתמש בתבנית',
    id: '#onboarding-when',
    description: 'באילו מצבים כדאי לשלוח טופס קליטה - מיד עם קבלת העובד, לפני יום העבודה הראשון או כחלק מצ׳קליסט קליטה.',
  },
  {
    name: 'למי התבנית מתאימה',
    id: '#onboarding-who',
    description: 'מעסיקים וצוותי HR שמגדירים מטרת איסוף, גישה למידע ונמעני התראות לפני שימוש אמיתי.',
  },
  {
    name: 'אילו פרטים חשוב לאסוף בטופס קליטה',
    id: '#onboarding-fields',
    description: 'בחירת שדות נחוצים בלבד והסרת פרטים רגישים שאינם נדרשים למטרה שהוגדרה.',
  },
  {
    name: 'צ׳קליסט קליטת עובד חדש',
    id: '#onboarding-checklist',
    description: 'התאמת שדות, קביעת גישה ושמירה, הפרדת מסמכים ובדיקה עם שני עובדים פיקטיביים.',
  },
  {
    name: 'טופס עובד חדש מול כרטיס עובד: מה ההבדל',
    id: '#onboarding-new-employee-form',
    description: 'הפרדה בין פרטים ארגוניים לבין טופס 101, עם מסלול להורדת ה-PDF הרשמי בחינם.',
  },
  {
    name: 'גבולות התהליך: טופס 101 ותיק עובד',
    id: '#onboarding-employee-card',
    description: 'Formy אינה מערכת 101 מאושרת, מערכת שכר או מערכת מלאה לניהול תיק עובד; יש לבדוק גישה ושמירה בנפרד.',
  },
  {
    name: 'מסמכי קליטה נפרדים לפי הצורך',
    id: '#onboarding-bundle',
    description: 'אישור מדיניות, הסכם, אישור העסקה ויומן עבודה הם משימות נפרדות, ללא הבטחת קישור מאוחד או ערבוב רשומות.',
  },
  {
    name: 'מתי Formy מתאימה לתהליך',
    id: '#onboarding-why-formy',
    description: 'איסוף ללא חתימה ב-Free, קבצים מ-Lite וצוות ב-Basic או Pro לפי הצורך, לצד גבולות תיעוד ו-PDF.',
  },
]

const rentalAgreementQuickFacts = [
  {
    label: 'מה זה',
    value: 'תבנית חוזה שכירות דיגיטלי בעברית בין משכיר לשוכר, עם השדות המרכזיים: פרטי הצדדים והנכס, התקופה, דמי השכירות ומועד התשלום, פיקדון וערובות, תשלומים נלווים, מצב הנכס במסירה ותנאים מיוחדים.',
  },
  {
    label: 'מי משתמש',
    value: 'בעלי דירות פרטיים, משקיעי נדל״ן, מתווכים ומנהלי נכסים, בעלי עסקים שמשכירים או שוכרים שטח מסחרי, ושוכרים שרוצים לתעד את ההסכמות בכתב.',
  },
  {
    label: 'מתי משתמשים',
    value: 'בהשכרת דירה לשוכר חדש, בחוזה חדש בתום תקופת שכירות, בהשכרת חנות, משרד או מחסן, או בהשכרה לטווח קצר. כדאי לחתום לפני מסירת המפתח. להארכת חוזה קיים יש תבנית נפרדת של נספח הארכה.',
  },
  {
    label: 'מה חשוב לכלול',
    value: 'בדירה למגורים, לפי התוספת השנייה לחוק השכירות והשאילה: פרטי הצדדים, תיאור הדירה והריהוט, התקופה, אופציית הארכה וזכות ביטול ותנאיהן, דמי השכירות ומועד ואופן התשלום, התשלומים הנלווים, וליקויים ומפגעים ידועים. כדאי להוסיף גם ערובות ומצב הנכס במסירה.',
  },
  {
    label: 'טוב לדעת',
    value: 'רוב חוזי השכירות למגורים הם שכירות בלתי מוגנת, וחלים עליהם סעיפים 25א עד 25טו לחוק השכירות והשאילה, למשל תקרת הערובות וחובת התיקונים של המשכיר. שכירות מסחרית גמישה יותר. התבנית היא דוגמה כללית ואינה תחליף לייעוץ משפטי.',
  },
]
const rentalAgreementJumpLinks = [
  { label: 'מהו הסכם שכירות', href: '#rental-agreement-what-is' },
  { label: 'מתי משתמשים', href: '#rental-agreement-when' },
  { label: 'מה חייב לכלול', href: '#rental-agreement-checklist' },
  { label: 'שכירות בלתי מוגנת', href: '#rental-agreement-unprotected' },
  { label: 'שכירות לעסק', href: '#rental-agreement-commercial' },
  { label: 'פיקדון ובטוחות', href: '#rental-agreement-deposit' },
  { label: 'נספח הארכה', href: '#rental-agreement-extension' },
  { label: 'להדפסה והורדה', href: '#rental-agreement-print' },
  { label: 'טעויות נפוצות', href: '#rental-agreement-mistakes' },
  { label: 'מה לדרוש ומה לסרב', href: '#rental-agreement-redflags' },
  { label: 'חתימה דיגיטלית', href: '#rental-agreement-signature' },
]
const rentalAgreementPageSections = [
  {
    name: 'מהו הסכם שכירות ולמה הוא חשוב',
    id: '#rental-agreement-what-is',
    description: 'הגדרת הסכם השכירות, מה הוא מסדיר בין המשכיר לשוכר ולמה כדאי לערוך אותו בכתב.',
  },
  {
    name: 'מתי משתמשים בהסכם שכירות',
    id: '#rental-agreement-when',
    description: 'מתי נדרש חוזה שכירות בכתב, ועל אילו שכירויות לא חלים סעיפי השכירות למגורים בחוק (סעיף 25טו).',
  },
  {
    name: 'צ׳ק-ליסט: הסעיפים שחייבים להופיע בחוזה שכירות',
    id: '#rental-agreement-checklist',
    description: 'הפרטים שחוזה שכירות למגורים חייב לכלול לפי התוספת השנייה לחוק, ואיפה ממלאים אותם בתבנית.',
  },
  {
    name: 'חוזה שכירות בלתי מוגנת - הסטנדרט בישראל',
    id: '#rental-agreement-unprotected',
    description: 'מה זה חוזה שכירות בלתי מוגנת, אי-תחולת חוק הגנת הדייר ומדוע זו ברירת המחדל בישראל.',
  },
  {
    name: 'חוזה שכירות לעסק - שכירות מסחרית',
    id: '#rental-agreement-commercial',
    description: 'מה מייחד חוזה שכירות מסחרי להשכרת חנות, משרד או מחסן וכיצד מתאימים את התנאים.',
  },
  {
    name: 'ביטחונות, פיקדון וערבויות',
    id: '#rental-agreement-deposit',
    description: 'תקרת הערובות בשכירות למגורים לפי סעיף 25י, באילו מקרים מותר לממש ערובה ותוך כמה זמן מחזירים אותה.',
  },
  {
    name: 'נספח הארכת חוזה שכירות',
    id: '#rental-agreement-extension',
    description: 'מתי מספיק נספח הארכה במקום חוזה חדש, וכמה זמן מראש צריך להודיע על מימוש אופציה (סעיף 25יב).',
  },
  {
    name: 'חוזה שכירות להדפסה, להורדה ובמילוי דיגיטלי',
    id: '#rental-agreement-print',
    description: 'מילוי דיגיטלי מול נוסח Word סטטי - איך מפיקים חוזה להדפסה או משלימים הכול אונליין.',
  },
  {
    name: 'טעויות נפוצות בחוזי שכירות',
    id: '#rental-agreement-mistakes',
    description: 'השגיאות השכיחות בעריכת חוזה שכירות וכיצד נמנעים מהן.',
  },
  {
    name: 'סעיפים שכדאי לשים לב אליהם: מה לדרוש ומה לסרב',
    id: '#rental-agreement-redflags',
    description: 'סעיפים שהחוק מבטל או מגביל בשכירות למגורים, כמו זכות ביטול למשכיר בלבד או חיוב השוכר ברכישת מערכות קבועות, ומה כדאי לדרוש.',
  },
  {
    name: 'חתימה דיגיטלית ותיעוד',
    id: '#rental-agreement-signature',
    description: 'האם חתימה אלקטרונית על חוזה שכירות תקפה בישראל, ואיך המשכיר והשוכר חותמים בטופס, באותו טלפון או מרחוק.',
  },
]

const form5329QuickFacts = [
  {
    label: 'מה זה',
    value: 'דו"ח פרטים אישיים והצהרה על מקורות הכנסה של רשות המסים: שני עמודים, תשעה סעיפים, במהדורה "מעודכן ל-8.2017".',
  },
  {
    label: 'מי מגיש',
    value: 'מי שפקיד השומה דרש ממנו את הדו"ח, ומי שפותח תיק במס הכנסה כעצמאי, כמעסיק עובדים או כמשכיר נכס.',
  },
  {
    label: 'תוך כמה זמן',
    value: 'בטופס שפקיד השומה שולח: 120 יום. המועד הקובע הוא זה שבהודעה שקיבלתם (סעיף 135 לפקודה).',
  },
  {
    label: 'מסמכים לצירוף',
    value: 'לפי העניין: 4435 לבחירת בן זוג רשום, 4440 לפרודים, צילום דרכון לתושבי חוץ, ו-106 ו-857 לשתי שנות המס האחרונות לשכירים.',
  },
  {
    label: 'דרכי הגשה',
    value: 'מערכת פניות הציבור, מייצג המקושר לשע"מ, או הסניף בתור מראש. ללא עלות.',
  },
  {
    label: 'השאלון ב-Formy',
    value: 'אוסף מהלקוח את הפרטים והמסמכים לפי סעיפי הטופס. לא חותם ולא מגיש: על אימות חשבון הבנק ועל ההצהרה חותמים בטופס הרשמי.',
  },
]
const form5329JumpLinks = [
  { label: 'מה זה', href: '#form-5329-overview' },
  { label: 'הטופס הרשמי', href: '#form-5329-pdf-download' },
  { label: 'מי מגיש', href: '#form-5329-who-needs' },
  { label: 'הסעיפים', href: '#form-5329-what-is' },
  { label: 'מועד ועונש', href: '#form-5329-deadline' },
  { label: 'מה מצרפים', href: '#form-5329-attachments' },
  { label: 'איך ממלאים', href: '#form-5329-how-to-fill' },
  { label: 'איך מגישים', href: '#form-5329-tax-rep' },
  { label: '5329 או 5329ב', href: '#form-5329-vs-5329b' },
  { label: 'שאלון ההכנה', href: '#form-5329-digital' },
  { label: 'מקורות', href: '#form-5329-official-source' },
]
const form5329PageSections = [
  {
    name: 'מה זה טופס 5329',
    id: '#form-5329-overview',
    description: 'דו"ח הפרטים האישיים ומקורות ההכנסה של רשות המסים, ומה יש בעמוד.',
  },
  {
    name: 'איפה מורידים את הטופס הרשמי',
    id: '#form-5329-pdf-download',
    description: 'הקובץ בעמוד השירות של רשות המסים, שני עמודים, ואיך משתמשים בו.',
  },
  {
    name: 'מי צריך להגיש',
    id: '#form-5329-who-needs',
    description: 'מי שנדרשו לכך, מי שפותחים תיק, ובחירת בן-הזוג הרשום.',
  },
  {
    name: 'מה יש בטופס, סעיף אחרי סעיף',
    id: '#form-5329-what-is',
    description: 'תשעת הסעיפים, מהפרטים המזהים ועד ההצהרה.',
  },
  {
    name: 'תוך כמה זמן מחזירים, ומה קורה אם לא',
    id: '#form-5329-deadline',
    description: '120 יום בטופס, המועד שבהודעה לפי סעיף 135, והעונש בסעיף 216(1).',
  },
  {
    name: 'מה מצרפים',
    id: '#form-5329-attachments',
    description: 'חמשת המסמכים של עמוד השירות, ומתי מצרפים כל אחד.',
  },
  {
    name: 'איך ממלאים, ומה עוזר להכין מראש',
    id: '#form-5329-how-to-fill',
    description: 'אילו סעיפים ממלאים, ואילו מסמכים עוזרים למלא אותם.',
  },
  {
    name: 'איך מגישים',
    id: '#form-5329-tax-rep',
    description: 'מערכת פניות הציבור, מייצג המקושר לשע"מ, או הסניף בתור מראש.',
  },
  {
    name: 'טופס 5329 או טופס 5329ב',
    id: '#form-5329-vs-5329b',
    description: 'הטופס לדיווח מקוצר על הכנסות ונכסים מחו"ל, ובמה הוא שונה.',
  },
  {
    name: 'שאלון ההכנה ב-Formy',
    id: '#form-5329-digital',
    description: 'מה השאלון אוסף מהלקוח, ומה נשאר לטופס הרשמי.',
  },
  {
    name: 'מקורות',
    id: '#form-5329-official-source',
    description: 'עמודי השירות, שני הטפסים וסעיפי הפקודה, ומתי קראנו אותם.',
  },
]

const workLogQuickFacts = [
  {
    label: 'מה מקבלים',
    value: 'דף יומן יומי ריק להדפסה ללא הרשמה, דוגמה של יום ממולא, ובנפרד תבנית לדיווח דיגיטלי חוזר עם חשבון.',
  },
  {
    label: 'הדפסה וייצוא PDF',
    value: 'הורידו PDF ריק למילוי ידני. ייצוא דיווח שכבר מולא נעשה בנפרד מתוך הרשומה השמורה.',
  },
  {
    label: 'מתי ממלאים',
    value: 'בסוף כל יום עבודה, מהנייד או על הדף המודפס. רישום באותו יום אמין יותר מרישום מהזיכרון בסוף השבוע.',
  },
  {
    label: 'מה מתעדים',
    value: 'עובד או צוות, תאריך, אתר או לקוח, שעות, העבודה שבוצעה, חומרים וציוד, תקלות ומה נותר להמשך.',
  },
  {
    label: 'למי זה מתאים',
    value: 'קבלנים ושיפוצניקים, טכנאים ומתקינים, צוותי אחזקה, ניקיון וגינון, ועצמאים שעובדים מול כמה לקוחות.',
  },
  {
    label: 'קבלן ואתר בנייה',
    value: 'בחוזה קבלנות היומן יכול להיות מסמך חוזי שהמפקח חותם עליו. קראו את סעיף היומן בחוזה שלכם.',
  },
  {
    label: 'התאמה אישית',
    value: 'הסירו תמונות לשימוש ב-Free; העלאות דורשות Lite ומעלה. חתימה היא רשות, עם מכסה נפרדת למסמכים חתומים.',
  },
]
const workLogJumpLinks = [
  { label: 'דף ריק ודוגמה ממולאת', href: '#work-log-print-export' },
  { label: 'מה כולל הטופס', href: '#work-log-fields' },
  { label: 'איך ממלאים מהשטח', href: '#work-log-when' },
  { label: 'מה מדגישים בכל מקצוע', href: '#work-log-who' },
  { label: 'יומן עבודה לקבלן ולאתר בנייה', href: '#work-log-construction' },
  { label: 'פנקס שעות עבודה', href: '#work-log-hours-record' },
  { label: 'דף נייר או יומן דיגיטלי', href: '#work-log-paper-vs-digital' },
  { label: 'מה היומן לא עושה', href: '#work-log-limits' },
  { label: 'למה לבנות ב-Formy', href: '#work-log-formy' },
]
const residentsMeetingQuickFacts = [
  {
    label: 'למי זה מתאים',
    value: 'בעלי דירות, נציגויות (ועדי בתים), יושבי ראש ומזכירי אסיפות, מנהלי בניינים וחברות ניהול.',
  },
  {
    label: 'מתי ממלאים',
    value: 'בכל אסיפה כללית של בעלי הדירות: באסיפה השנתית ובאסיפה שלא מן המניין, למשל על תקציב, תיקונים או החלפת הוועד.',
  },
  {
    label: 'מה מתעדים',
    value: 'מסירת ההודעה, מניין חוקי או שעה חלופית, נוכחים ובאי-כוח, סדר היום, ההחלטות, תוצאות ההצבעה, הכספים והמשימות.',
  },
  {
    label: 'לפי אילו כללים',
    value: 'התקנון המצוי שבתוספת לחוק המקרקעין, אם לבניין אין תקנון רשום שקובע אחרת.',
  },
]
const residentsMeetingJumpLinks = [
  { label: 'מה זה פרוטוקול אסיפת דיירים', href: '#residents-meeting-overview' },
  { label: 'אילו כללים חלים', href: '#residents-meeting-legal' },
  { label: 'ההודעה וסדר היום', href: '#residents-meeting-agenda' },
  { label: 'מניין חוקי ושעה חלופית', href: '#residents-meeting-quorum' },
  { label: 'הצבעה ובאי-כוח', href: '#residents-meeting-voting' },
  { label: 'מה רושמים', href: '#residents-meeting-includes' },
  { label: 'דוח הגזבר', href: '#residents-meeting-treasurer' },
  { label: 'דוגמה לפרוטוקול', href: '#residents-meeting-example' },
  { label: 'חתימות', href: '#residents-meeting-signatures' },
  { label: 'החלפת ועד בית', href: '#residents-meeting-committee-change' },
  { label: 'מחלוקות בין שכנים', href: '#residents-meeting-disputes' },
  { label: 'מילוי, PDF וארכיון', href: '#residents-meeting-digital' },
  { label: 'טפסים נלווים', href: '#residents-meeting-related-forms' },
]
const residentsMeetingPageSections = [
  {
    name: 'מה זה פרוטוקול אסיפת דיירים',
    id: '#residents-meeting-overview',
    description: 'הרישום של אסיפה כללית של בעלי הדירות: ההודעה, הנוכחות, ההחלטות וההצבעה. החלטה שנרשמה בספר ההחלטות מחייבת כל בעל דירה.',
  },
  {
    name: 'אילו כללים חלים על האסיפה',
    id: '#residents-meeting-legal',
    description: 'בלי תקנון רשום חל התקנון המצוי שבתוספת לחוק המקרקעין: אסיפה רגילה אחת לשנה, ואסיפה שלא מן המניין לפי צורך או לפי דרישה של בעלי שליש מהדירות.',
  },
  {
    name: 'ההודעה על האסיפה וסדר יום מוכן',
    id: '#residents-meeting-agenda',
    description: 'הודעה ארבעה ימים לפחות לפני האסיפה, עם סדר היום. בעל דירה מוסיף נושא בהודעה של יומיים, ובאסיפה לא דנים בנושא שלא הופיע בסדר היום.',
  },
  {
    name: 'מניין חוקי ושעה חלופית',
    id: '#residents-meeting-quorum',
    description: 'בעלי מחצית הדירות לפחות, בעצמם או על ידי באי-כוח. בלי מניין, האסיפה חוקית רק בשעה חלופית שנקבעה בהודעה, ואז בכל מספר משתתפים.',
  },
  {
    name: 'הצבעה, רוב ובאי-כוח',
    id: '#residents-meeting-voting',
    description: 'החלטות ברוב, קול אחד לכל דירה, הרמת ידיים או קלפי אם דרשו זאת רבע מהנוכחים, ובא-כוח עם כתב מינוי חתום. שוכר מצביע רק כבא-כוח.',
  },
  {
    name: 'מה רושמים בפרוטוקול, ולמה',
    id: '#residents-meeting-includes',
    description: 'כל שדה בטופס והסעיף שהוא מתעד: ההודעה, יושב הראש והמזכיר/ה, הנוכחות והמניין, סדר היום, ההחלטות, ההצבעה, הכספים והמשימות.',
  },
  {
    name: 'דוח הגזבר ואישור החשבונות',
    id: '#residents-meeting-treasurer',
    description: 'הגזבר מביא לאסיפה השנתית את פנקס ההכנסות וההוצאות לאישור, עורך דוח כספי אחת לשישה חודשים ומפקיד את הכסף בחשבון על שם הבית.',
  },
  {
    name: 'דוגמה לפרוטוקול אסיפת דיירים - נוסח מלא',
    id: '#residents-meeting-example',
    description: 'אסיפה שנתית בבניין של 12 דירות: 9 דירות מיוצגות, אישור החשבונות, תקציב של 28,800 ש״ח לשנה, הצעות מחיר לדלת ובחירת נציגות.',
  },
  {
    name: 'חתימה על הפרוטוקול והחתמת בעלי דירות',
    id: '#residents-meeting-signatures',
    description: 'תוקף ההחלטות נובע מהודעה, מניין ורוב. יושב הראש והמזכיר/ה חותמים כל אחד בשדה שלו, וחתימות של בעלי דירות אוספים בטופס נפרד.',
  },
  {
    name: 'פרוטוקול החלפת ועד בית ובחירת נציגות',
    id: '#residents-meeting-committee-change',
    description: 'הנציגות מכהנת עד האסיפה הרגילה הבאה. החלפה באמצע הכהונה נעשית באסיפה שלא מן המניין, וההחלפה צריכה להופיע בסדר היום.',
  },
  {
    name: 'מחלוקות בין שכנים: מה הפרוטוקול עושה ולאן פונים',
    id: '#residents-meeting-disputes',
    description: 'פרוטוקול מדויק מחזיר את הוויכוח לעובדות. סכסוך לפי התקנון או על ההשתתפות בהוצאות מכריע המפקח על רישום המקרקעין.',
  },
  {
    name: 'מילוי בנייד, PDF להורדה והדפסה, וארכיון',
    id: '#residents-meeting-digital',
    description: 'ממלאים בנייד בזמן האסיפה, מורידים PDF מעמוד התודה, וכל אסיפה נשמרת כתגובה נפרדת בתגובות של הטופס.',
  },
  {
    name: 'טפסים נלווים לניהול ועד הבית',
    id: '#residents-meeting-related-forms',
    description: 'קבלות ועד בית ופנקס הקבלות, פרוטוקול בחירת ועד בית, ותבניות נוספות של טופסי הרשמה ושל נדל"ן.',
  },
]
const priceQuoteSeoKeywords = [
  'הצעת מחיר',
  'תבנית הצעת מחיר',
  'הצעת מחיר לדוגמה',
  'הצעת מחיר לדוגמא',
  'דוגמא להצעת מחיר',
  'דוגמאות להצעת מחיר',
  'דף הצעת מחיר',
  'טופס הצעת מחיר',
  'הצעת מחיר אונליין',
  'הצעת מחיר דיגיטלית',
  'הצעת מחיר למילוי',
  'הצעת מחיר להורדה',
  'הצעת מחיר עם מע״מ',
  'מחולל הצעות מחיר',
  'הצעת מחיר מקצועית',
  'נוסח הצעת מחיר',
  'הצעת מחיר ללקוח',
  'הצעת מחיר לשיפוץ',
  'הצעת מחיר עצמאי',
  'פורמט הצעת מחיר',
  'טמפלט הצעת מחיר',
  'הצעת מחיר וורד',
  'הצעת מחיר אקסל',
  'בניית הצעת מחיר',
]
const priceQuoteQuickFacts = [
  {
    label: 'למי זה מתאים',
    value: 'עצמאים, פרילנסרים, נותני שירות, קבלנים, מעצבים ובעלי עסקים ששולחים הצעות מחיר ללקוחות.',
  },
  {
    label: 'מה ממלאים',
    value: 'פרטי העסק והלקוח, פירוט מוצרים ושירותים, כמות ומחיר ליחידה, סכום ביניים, מע״מ וסך הכול לתשלום.',
  },
  {
    label: 'מע״מ ותוקף',
    value: 'עוסק מורשה מציג מע״מ בנפרד (18% נכון ל-2026), ומומלץ לציין תוקף מפורש - לרוב 14 עד 30 יום.',
  },
  {
    label: 'למה זה חשוב',
    value: 'הצעה ברורה ומקצועית מציבה ציפיות, מצמצמת אי הבנות ומשמשת בסיס מוסכם להזמנה ולחשבונית.',
  },
]
const priceQuoteJumpLinks = [
  { label: 'מה זו הצעת מחיר', href: '#price-quote-what-is' },
  { label: 'מה חייבת לכלול', href: '#price-quote-includes' },
  { label: 'דוגמה להצעת מחיר', href: '#price-quote-example' },
  { label: 'דוגמאות לפי תחום', href: '#price-quote-samples' },
  { label: 'הצעת מחיר עם מע״מ', href: '#price-quote-vat' },
  { label: 'תוקף ההצעה', href: '#price-quote-validity' },
  { label: 'הצעה מול חשבונית', href: '#price-quote-vs-invoice' },
  { label: 'בקשה מול שליחה', href: '#price-quote-request' },
  { label: 'למי זה מתאים', href: '#price-quote-who-for' },
  { label: 'באיזה פורמט', href: '#price-quote-format' },
  { label: 'איך שולחים אונליין', href: '#price-quote-how-it-works' },
  { label: 'למה ב-Formy', href: '#price-quote-why-formy' },
]
const priceQuotePageSections = [
  {
    name: 'מה זו הצעת מחיר ומתי שולחים אותה',
    id: '#price-quote-what-is',
    description: 'מסמך מסחרי ראשוני שמפרט מה מציעים ובאיזה מחיר, עוד לפני ביצוע העסקה, ומציב ציפיות ברורות מול הלקוח.',
  },
  {
    name: 'מה חייבת לכלול הצעת מחיר מקצועית',
    id: '#price-quote-includes',
    description: 'פרטי עסק ולקוח, מספר הצעה, תאריך ותוקף, פריטים, סכומים שנבדקו ותנאים. החתימה הקיימת היא של הספק ואינה אישור הלקוח.',
  },
  {
    name: 'דוגמה להצעת מחיר - כך נראית הצעה מלאה',
    id: '#price-quote-example',
    description: 'דוגמה לעסק שירותים המציגה את מבנה הצעת המחיר והפרטים שממלאים ובודקים: פריטים, סכום ביניים, מע״מ וסך הכול. הנתונים להמחשה ואינם מתמלאים אוטומטית.',
  },
  {
    name: 'דוגמאות להצעת מחיר לפי תחום - עיצוב, שיפוץ, שירות ומכירה',
    id: '#price-quote-samples',
    description: 'ארבע דוגמאות להמחשה לפי סוג עסק, עם פריטים וסכומים. בעותק שלכם מזינים ובודקים את הנתונים והתנאים המתאימים לכל הצעה.',
  },
  {
    name: 'הצעת מחיר עם מע״מ - איך מחשבים סכום כולל',
    id: '#price-quote-vat',
    description: 'דוגמאות חישוב לפי מע״מ 18% להמחשה בלבד. בדקו את המס המתאים לעסקה ואת הסכומים לפני הזנתם; בתבנית אין נוסחאות מוכנות.',
  },
  {
    name: 'תוקף הצעת מחיר - כמה זמן ההצעה בתוקף',
    id: '#price-quote-validity',
    description: 'קובעים תאריך תוקף ותנאים המתאימים להצעה. תאריך כתוב אינו מגדיר אוטומטית פקיעה של קישור החתימה; את משך חיי ההזמנה מגדירים בנפרד.',
  },
  {
    name: 'הצעת מחיר מול חשבונית והזמנת רכש',
    id: '#price-quote-vs-invoice',
    description: 'הצעת מחיר אינה חשבונית, קבלה או הוכחת תשלום. הזמנות רכש, תשלומים ומסמכי הנהלת חשבונות מטופלים בנפרד, ללא העברה אוטומטית בתהליך המתואר.',
  },
  {
    name: 'בקשת הצעת מחיר מול שליחת הצעת מחיר',
    id: '#price-quote-request',
    description: 'לאיסוף פניות מלקוחות מתאים טופס בקשת הצעת מחיר; התבנית הזו מיועדת לצד ששולח את ההצעה ללקוח.',
  },
  {
    name: 'למי התבנית מתאימה',
    id: '#price-quote-who-for',
    description: 'עצמאים, פרילנסרים, נותני שירות, בעלי מקצוע, קבלנים ובעלי עסקים ששולחים הצעות מחיר לפני סגירת עסקה.',
  },
  {
    name: 'באיזה פורמט כדאי להכין הצעת מחיר - Word, Excel, PDF או אונליין',
    id: '#price-quote-format',
    description: 'בתבנית מזינים ובודקים את הסכומים ידנית; המחולל החינמי מחשב ומפיק מסמך נפרד להורדה. אין העברת נתונים או PDF אוטומטית.',
  },
  {
    name: 'איך שולחים הצעת מחיר אונליין - שלב אחר שלב',
    id: '#price-quote-how-it-works',
    description: 'העסק מזין ובודק הגשה חדשה; שלב לקוח שהוגדר בנפרד שולח הזמנה אישית לצפייה ולפעולה. ה-PDF מופק מנתוני הטופס, ולא מקובץ המחולל.',
  },
  {
    name: 'למה לבנות הצעת מחיר ב-Formy',
    id: '#price-quote-why-formy',
    description: 'התאמת שדות ומיתוג ועבודה עם הגשות נפרדות; חתימת לקוח מחייבת שלב מוגדר. תשלומים וחשבוניות מטופלים בנפרד ואינם מופעלים באישור.',
  },
]
const residentsMeetingSeoKeywords = [
  'פרוטוקול אסיפת דיירים',
  'טופס פרוטוקול אסיפת דיירים',
  'פרוטוקול ועד בית',
  'פרוטוקול אסיפת ועד בית',
  'תבנית פרוטוקול אסיפת דיירים',
  'דוגמה לפרוטוקול אסיפת דיירים',
  'אסיפת דיירים פרוטוקול',
  'טופס אסיפת דיירים',
  'אסיפת ועד בית',
  'אסיפה כללית ועד בית',
  'פרוטוקול אסיפת בעלי דירות',
  'תיעוד החלטות ועד בית',
  'החלטות אסיפת דיירים',
  'הצבעה באסיפת דיירים',
  'ניהול ועד בית',
  'טופס ועד בית',
  'סדר יום אסיפת דיירים',
  'פרוטוקול אסיפת דיירים למילוי',
  'פרוטוקול אסיפת דיירים דיגיטלי',
  'פרוטוקול אסיפת דיירים חינם',
]
const buildingCommitteeReceiptQuickFacts = [
  {
    label: 'למי זה מתאים',
    value: 'גזבר או נציג ועד שמתעד תשלום שהתקבל ומוסר לדייר עותק אישי.',
  },
  {
    label: 'מתי ממלאים',
    value: 'לאחר בדיקה עצמאית שהכסף התקבל, בהגשה חדשה בטופס שפורסם בחשבון. ההדגמה אינה נשמרת.',
  },
  {
    label: 'מה מתעדים',
    value: 'מספר קבלה ידני, דייר ודירה, סכום, תקופה, אמצעי תשלום ונציג הוועד. חתימת הנציג אפשרית, לא חובה.',
  },
  {
    label: 'מה לא כלול',
    value: 'לא מערכת הנהלת חשבונות, גבייה, כרטסת דיירים או תזכורות מחזוריות. שימוש חוזר ללא חתימה אפשרי ב-Free.',
  },
]
const buildingCommitteeReceiptJumpLinks = [
  { label: 'מה זו קבלת ועד בית', href: '#building-committee-receipt-overview' },
  { label: 'למה להוציא קבלות', href: '#building-committee-receipt-why' },
  { label: 'מה כדאי לכלול', href: '#building-committee-receipt-includes' },
  { label: 'סוגי תשלומים', href: '#building-committee-receipt-types' },
  { label: 'קבלה מול חשבונית', href: '#building-committee-receipt-legal' },
  { label: 'מספור ורצף', href: '#building-committee-receipt-numbering' },
  { label: 'איך מפיקים', href: '#building-committee-receipt-how-it-works' },
  { label: 'להדפסה מול דיגיטלי', href: '#building-committee-receipt-print-vs-digital' },
  { label: 'פנקס קבלות - נייר מול דיגיטלי', href: '#building-committee-receipt-booklet' },
  { label: 'קבלות דיגיטליות וספר קופה', href: '#building-committee-receipt-digital' },
  { label: 'טפסים נלווים', href: '#building-committee-receipt-related-forms' },
  { label: 'למה ב-Formy', href: '#building-committee-receipt-why-formy' },
]
const buildingCommitteeReceiptPageSections = [
  {
    name: 'מה זו קבלה לתשלום ועד בית',
    id: '#building-committee-receipt-overview',
    description: 'תיעוד פרטי תשלום שנציג הוועד בדק בנפרד; הדייר הוא המשלם ומקבל העותק. ההדגמה אינה שומרת הגשה או מפיקה PDF.',
  },
  {
    name: 'למה לתעד תשלום שהתקבל',
    id: '#building-committee-receipt-why',
    description: 'רישום פרטי התשלום לצד האסמכתאות, בנפרד מספר הכנסות והוצאות, מעקב חייבים והתאמה לבנק.',
  },
  {
    name: 'מה כדאי לכלול בקבלת ועד בית',
    id: '#building-committee-receipt-includes',
    description: 'בניין, מספר קבלה ידני, תאריך, דייר ודירה, סכום, תקופה, אמצעי תשלום ונותן האישור. חתימת הנציג היא אפשרות.',
  },
  {
    name: 'סוגי תשלומים - שוטף מול גבייה מיוחדת',
    id: '#building-committee-receipt-types',
    description: 'דמי ועד חודשיים להוצאות שוטפות מול גבייה מיוחדת או קרן שיפוצים לפרויקטים גדולים - עם הפרדה ברורה.',
  },
  {
    name: 'קבלה מול חשבונית מס - גבולות התבנית',
    id: '#building-committee-receipt-legal',
    description: 'התבנית אינה חשבונית מס ואינה מבטיחה תקינות חשבונאית; את סוג המסמך והמערכת המתאימים בודקים עם בעל מקצוע.',
  },
  {
    name: 'מספור קבלות ובדיקת הרצף',
    id: '#building-committee-receipt-numbering',
    description: 'מספר הקבלה הוא שדה טקסט במילוי ידני. נציג הוועד בודק את המספר מול הרישום הקיים; אין הקצאה או מניעת כפילויות אוטומטית.',
  },
  {
    name: 'איך מתעדים תשלום - שלב אחר שלב',
    id: '#building-committee-receipt-how-it-works',
    description: 'יוצרים עותק בחשבון ומפרסמים, מאשרים בנפרד שהכסף התקבל, ממלאים הגשה ומייצאים עותק אישי לשליחה ידנית. חתימה אינה חובה.',
  },
  {
    name: 'קבלות להדפסה מול תיעוד דיגיטלי',
    id: '#building-committee-receipt-print-vs-digital',
    description: 'מייצאים או מדפיסים הגשה שנשמרה בטופס שפורסם. אין בעמוד קובץ פנקס להורדה, וההדגמה אינה מפיקה PDF.',
  },
  {
    name: 'פנקס קבלות ועד בית - מה משתנה בטופס דיגיטלי',
    id: '#building-committee-receipt-booklet',
    description: 'המספור והמסירה ידניים, המעקב החשבונאי נפרד, והטפסים וההגשות ללא חתימה אינם מוגבלים בכמות במסלול Free.',
  },
  {
    name: 'תיעוד דיגיטלי וספר הכנסות והוצאות',
    id: '#building-committee-receipt-digital',
    description: 'PDF אינו מאמת תשלום או קובע תוקף משפטי. בירור נוהלי התיעוד נעשה מול המקורות הרלוונטיים ובעל מקצוע מתאים.',
  },
  {
    name: 'טפסים נלווים לניהול ועד הבית',
    id: '#building-committee-receipt-related-forms',
    description: 'קבלות, פרוטוקול אסיפת דיירים וטפסי הרשמה מאותה מערכת בעברית - תיק בניין מסודר ושקוף במקום אחד.',
  },
  {
    name: 'מתי התבנית יכולה לעזור',
    id: '#building-committee-receipt-why-formy',
    description: 'שדות אחידים בעברית לרישום ידני חוזר, ללא צורך בשדרוג עבור הגשות ללא חתימה; לא פתרון גבייה או כרטסת דיירים.',
  },
]
const buildingCommitteeReceiptSeoKeywords = [
  'קבלות ועד בית',
  'קבלה לתשלום ועד בית',
  'קבלות ועד בית להדפסה',
  'קבלה ועד בית',
  'פנקס קבלות ועד בית',
  'פנקס קבלות ועד בית להדפסה',
  'קבלות ועד בית להורדה',
  'קבלה דיגיטלית ועד בית',
  'אישור תשלום ועד בית',
  'גביית ועד בית',
  'טופס קבלה ועד בית',
  'קבלה על דמי ועד',
  'תבנית קבלה ועד בית',
  'דמי ועד בית',
  'ניהול גבייה ועד בית',
  'קבלות לדיירים',
  'קבלות דיגיטליות ועד בית',
  'ספר קופה ועד בית',
  'פנקס קבלות דיגיטלי',
]
const committeeElectionQuickFacts = [
  {
    label: 'למי זה מתאים',
    value: 'בעלי דירות, נציגויות יוצאות, יושבי ראש ומזכירי אסיפות, מנהלי בניינים וחברות ניהול.',
  },
  {
    label: 'מתי ממלאים',
    value: 'באסיפה כללית שבה בוחרים נציגות, מחליפים אותה או משלימים את הרכבה. הבחירה צריכה להופיע בסדר היום שבהודעה.',
  },
  {
    label: 'מה מתעדים',
    value: 'מסירת ההודעה, מניין חוקי או שעה חלופית, שיטת ההצבעה, הקולות לכל מועמד, הנבחרים והגזבר.',
  },
  {
    label: 'לפי אילו כללים',
    value: 'התקנון המצוי שבתוספת לחוק המקרקעין, אם לבניין אין תקנון רשום שקובע אחרת.',
  },
]
const committeeElectionJumpLinks = [
  { label: 'מה זה פרוטוקול בחירת ועד', href: '#committee-election-overview' },
  { label: 'הבסיס החוקי', href: '#committee-election-legal' },
  { label: 'ההודעה על האסיפה', href: '#committee-election-notice' },
  { label: 'מניין חוקי ושעה חלופית', href: '#committee-election-quorum' },
  { label: 'הרמת ידיים או קלפי', href: '#committee-election-voting' },
  { label: 'מי מצביע ומי נבחר', href: '#committee-election-who' },
  { label: 'מה רושמים', href: '#committee-election-includes' },
  { label: 'דוגמה לפרוטוקול', href: '#committee-election-example' },
  { label: 'אחרי הבחירה', href: '#committee-election-bank' },
  { label: 'טעויות שכדאי להימנע מהן', href: '#committee-election-mistakes' },
  { label: 'איך ממלאים', href: '#committee-election-how-it-works' },
  { label: 'טפסים נלווים', href: '#committee-election-related-forms' },
]
const committeeElectionPageSections = [
  {
    name: 'מה זה פרוטוקול בחירת ועד בית',
    id: '#committee-election-overview',
    description: 'הרישום של האסיפה שבה בעלי הדירות בחרו את נציגות הבית: ההודעה, המניין, ההצבעה והנבחרים. החלטה שנרשמה בספר ההחלטות מחייבת כל בעל דירה.',
  },
  {
    name: 'הבסיס החוקי: חוק המקרקעין והתקנון המצוי',
    id: '#committee-election-legal',
    description: 'לכל בית משותף יש נציגות, ובלי תקנון רשום חל התקנון המצוי: נציגות של חבר אחד עד חמישה, וגזבר כשיש בה יותר מחבר אחד.',
  },
  {
    name: 'מי מכנס את האסיפה ומה נמסר בהודעה',
    id: '#committee-election-notice',
    description: 'הודעה לבעלי כל הדירות ארבעה ימים לפחות לפני האסיפה, עם סדר יום שכולל את בחירת הנציגות, ואם רוצים גם שעה חלופית.',
  },
  {
    name: 'מניין חוקי ושעה חלופית',
    id: '#committee-election-quorum',
    description: 'מניין חוקי הוא בעלי מחצית הדירות לפחות. בלי מניין, האסיפה חוקית רק בשעה החלופית שנקבעה בהודעה, ובה בכל מספר משתתפים.',
  },
  {
    name: 'הצבעה בהרמת ידיים או בקלפי',
    id: '#committee-election-voting',
    description: 'ההצבעה בהרמת ידיים, ובקלפי אם דרשו זאת לפחות רבע מבעלי הדירות הנוכחים. לכל דירה קול אחד.',
  },
  {
    name: 'מי מצביע ומי יכול להיבחר',
    id: '#committee-election-who',
    description: 'בעל דירה מצביע בעצמו או באמצעות בא-כוח עם כתב מינוי חתום. התקנון המצוי לא קובע תנאים למי שנבחר.',
  },
  {
    name: 'מה רושמים בפרוטוקול, ולמה',
    id: '#committee-election-includes',
    description: 'כל שדה בטופס והסעיף שהוא מתעד: ההודעה, סדר היום, המניין, ההצבעה, הקולות לכל מועמד, הנבחרים, הגזבר והכהונה.',
  },
  {
    name: 'דוגמה לפרוטוקול בחירת ועד בית',
    id: '#committee-election-example',
    description: 'בניין של 12 דירות שבו לא היה מניין בשעת הפתיחה, והאסיפה נפתחה בשעה החלופית שנקבעה בהודעה.',
  },
  {
    name: 'אחרי הבחירה: ספר ההחלטות, הבנק והחפיפה',
    id: '#committee-election-bank',
    description: 'רושמים את ההחלטה בספר ההחלטות, מבררים בסניף אילו מסמכים הבנק מבקש, ומעבירים לנציגות החדשה את מסמכי הבית.',
  },
  {
    name: 'טעויות שכדאי להימנע מהן',
    id: '#committee-election-mistakes',
    description: 'הודעה מאוחרת, בחירה שלא הייתה בסדר היום, פתיחה בלי מניין, הרמת ידיים אחרי דרישה לקלפי ובא-כוח בלי כתב מינוי.',
  },
  {
    name: 'איך ממלאים את הפרוטוקול ב-Formy',
    id: '#committee-election-how-it-works',
    description: 'ממלאים בנייד בזמן האסיפה, יושב הראש והמזכיר/ה חותמים כל אחד בשדה שלו, ומורידים PDF מעמוד התודה.',
  },
  {
    name: 'טפסים נלווים לניהול ועד הבית',
    id: '#committee-election-related-forms',
    description: 'פרוטוקול אסיפת דיירים לאסיפות של תקציב ותחזוקה, ותבניות נוספות של טופסי הצבעה ושל נדל"ן.',
  },
]
const committeeElectionSeoKeywords = [
  'פרוטוקול בחירת ועד בית',
  'בחירת ועד בית',
  'טופס בחירת ועד בית',
  'פרוטוקול בחירת ועד בית להורדה',
  'פרוטוקול בחירת ועד בית למילוי',
  'מינוי ועד בית',
  'פרוטוקול מינוי ועד בית',
  'פרוטוקול אסיפת בחירות',
  'אסיפת בחירות ועד בית',
  'איך בוחרים ועד בית',
  'בחירת נציגות הבית המשותף',
  'טופס פרוטוקול לבחירת ועד',
  'דוגמה לפרוטוקול בחירת ועד בית',
  'נציגות הבית המשותף',
  'פרוטוקול בחירת נציגות',
  'תבנית פרוטוקול בחירת ועד בית',
]
const carSaleAgreementQuickFacts = [
  {
    label: 'למי זה מתאים',
    value: 'מוכרים וקונים פרטיים של רכב יד שנייה. סוחר רכב חייב גם בטופס גילוי נאות נפרד לפי חוק מכירת רכב משומש.',
  },
  {
    label: 'מתי ממלאים',
    value: 'כשהקונה והמוכר סגרו על מחיר ורוצים לעגן את העסקה לפני התשלום והעברת הבעלות.',
  },
  {
    label: 'מה מתעדים',
    value: 'פרטי הצדדים, פרטי הרכב המלאים, המחיר ואופן התשלום, מועדי המסירה והעברת הבעלות וחתימת שני הצדדים.',
  },
  {
    label: 'למה זה חשוב',
    value: 'הוא מתעד מה סוכם ומונע אי-הבנות. משטרת ישראל מבקשת עותק שלו כדי להסב לקונה דוח מהתקופה שבין המכירה לרישום העברת הבעלות.',
  },
]
const carSaleAgreementJumpLinks = [
  { label: 'מה זה זיכרון דברים לרכב', href: '#carsale-what' },
  { label: 'מה חשוב לכלול', href: '#carsale-fields' },
  { label: 'למי התבנית מתאימה', href: '#carsale-who' },
  { label: 'העברת בעלות אחרי החתימה', href: '#carsale-transfer' },
  { label: 'למה דיגיטלי ב-Formy', href: '#carsale-formy' },
  { label: 'חשוב לדעת', href: '#carsale-legal' },
  { label: 'טפסי רכב נוספים', href: '#carsale-related' },
]
const carSaleAgreementPageSections = [
  {
    name: 'מה זה זיכרון דברים למכירת רכב',
    id: '#carsale-what',
    description: 'הסכם קצר שהקונה והמוכר חותמים עליו אחרי שסגרו על מחיר, ומתעד את עיקרי עסקת מכירת הרכב לפני התשלום ורישום העברת הבעלות.',
  },
  {
    name: 'מה חשוב לכלול בזיכרון דברים לרכב',
    id: '#carsale-fields',
    description: 'פרטי המוכר והקונה עם מספרי תעודת זהות, פרטי הרכב (יצרן ודגם, מספר רישוי, שנת ייצור, קילומטראז׳ ומספר שלדה), המחיר ואופן התשלום, ומועדי המסירה והעברת הבעלות.',
  },
  {
    name: 'למי התבנית מתאימה',
    id: '#carsale-who',
    description: 'למוכרים ולקונים פרטיים של רכב יד שנייה שרוצים לתעד את העסקה בצורה מסודרת וברורה. סוחר רכב חייב בטופס גילוי נאות נפרד.',
  },
  {
    name: 'העברת בעלות אחרי החתימה',
    id: '#carsale-transfer',
    description: 'איך רושמים את העברת הבעלות בסניף דואר ישראל או באזור האישי ב-gov.il, שבו הקונה מאשר את הבקשה בתוך 60 דקות, כמה עולה האגרה ומה קורה עם דוחות עד הרישום.',
  },
  {
    name: 'למה לחתום על זיכרון דברים דיגיטלי ב-Formy',
    id: '#carsale-formy',
    description: 'שני הצדדים חותמים מאותו טלפון, וזיכרון הדברים נשמר עם כל הפרטים ושתי החתימות. אפשר להוריד אותו כקובץ PDF.',
  },
  {
    name: 'חשוב לדעת לפני החתימה',
    id: '#carsale-legal',
    description: 'מה לבדוק לפני שחותמים, מתי זיכרון דברים עשוי לחייב כמו חוזה, ולמה סעיף AS-IS לא חל על ליקוי שהמוכר ידע עליו ולא גילה לקונה.',
  },
  {
    name: 'טפסי רכב נוספים לעסקת המכירה',
    id: '#carsale-related',
    description: 'צ׳ק ליסט לבדיקת רכב לפני קנייה, טופס מסירת רכב, דיווח נזק ובקשת הערכת שווי לטרייד-אין, בעברית.',
  },
]
const carSaleAgreementSeoKeywords = [
  'זיכרון דברים למכירת רכב',
  'זיכרון דברים רכב',
  'חוזה מכירת רכב',
  'הסכם מכירת רכב',
  'טופס מכירת רכב יד שנייה',
  'זיכרון דברים לקניית רכב',
  'נוסח זיכרון דברים רכב',
  'זיכרון דברים רכב להורדה',
  'זיכרון דברים מכירת רכב word',
  'טופס זיכרון דברים רכב',
  'חוזה מכירת רכב יד שנייה',
  'זיכרון דברים רכב דוגמה',
  'מסמך מכירת רכב',
  'זיכרון דברים לרכב משומש',
  'העברת בעלות רכב טופס',
  'זכרון דברים מכירת רכב',
]
const workLogPageSections = [
  {
    name: 'יומן עבודה ריק להורדה ולהדפסה, ודוגמה ממולאת',
    id: '#work-log-print-export',
    description: 'דף A4 ריק בעברית להורדה חינמית ללא הרשמה ולמילוי בכתב יד, תצוגה של הדף ודוגמה בדויה של יום עבודה ממולא.',
  },
  {
    name: 'מה כולל טופס יומן העבודה',
    id: '#work-log-fields',
    description: 'מה זה יומן עבודה, והשדות שהטופס מגיע איתם: תאריך, עובד או צוות, אתר או לקוח, שעות התחלה וסיום, העבודה שבוצעה, חומרים, תקלות, תמונות וחתימה.',
  },
  {
    name: 'איך ממלאים את היומן מהשטח',
    id: '#work-log-when',
    description: 'מפרסמים קישור, פותחים מילוי חדש לכל יום, שולחים ובודקים שנשמרה רשומה.',
  },
  {
    name: 'למי היומן מתאים ומה מדגישים בכל מקצוע',
    id: '#work-log-who',
    description: 'קבלנים ושיפוצניקים, טכנאים ומתקינים, חברות אחזקה וניקיון, חשמלאים ואינסטלטורים, צוותי גינון ועצמאים, וכך מרכזים פרויקט שלם מדיווחים יומיים.',
  },
  {
    name: 'התאמה לסוג העבודה ולמסלול',
    id: '#work-log-sectors',
    description: 'שדות שאפשר להוסיף, ומה אפשר לעשות במסלול Free ומה דורש Lite.',
  },
  {
    name: 'יומן עבודה לקבלן ולאתר בנייה',
    id: '#work-log-construction',
    description: 'מה קובע חוזה המדף הממשלתי 3210 על יומן העבודה באתר: מה הקבלן רושם בכל יום, מי חותם ותוך כמה ימים מסתייגים, ומה להוסיף לעותק של התבנית.',
  },
  {
    name: 'פנקס שעות עבודה: מה החוק דורש מהמעסיק',
    id: '#work-log-hours-record',
    description: 'חובת הפנקס לפי חוק שעות עבודה ומנוחה, סעיף 25, ונטל ההוכחה לפי חוק הגנת השכר, סעיף 26ב, עם קישור לנוסח בנבו ולדף משרד העבודה.',
  },
  {
    name: 'דף נייר או יומן דיגיטלי',
    id: '#work-log-paper-vs-digital',
    description: 'מתי מתאים דף מודפס, ומה מקבלים בטופס המקוון: רשומה לכל דיווח, ייצוא לגיליון וייצוא PDF.',
  },
  {
    name: 'מה היומן לא עושה',
    id: '#work-log-limits',
    description: 'כל המגבלות במקום אחד: אין חישוב שעות, אין מצב אופליין, חתימת עובד אינה אישור לקוח, ותמונות לא תמיד מוטמעות ב-PDF.',
  },
  {
    name: 'מחשבון וטפסים קשורים',
    id: '#work-log-related',
    description: 'הפניה למחשבון שעות העבודה ולעמוד הטפסים לאנשי שטח.',
  },
  {
    name: 'למה כדאי לבנות את היומן ב-Formy',
    id: '#work-log-formy',
    description: 'יוצרים עותק בחשבון, מתאימים שדות, מפרסמים ובודקים שני דיווחים עצמאיים לפני הפצת הקישור.',
  },
]
const workLogSeoKeywords = [
  'יומן עבודה להדפסה',
  'טופס יומן עבודה',
  'טופס יומן עבודה יומי',
  'יומן עבודה יומי להורדה',
  'יומן עבודה להדפסה PDF',
  'יומן עבודה דיגיטלי',
  'יומן עבודה למילוי מהנייד',
  'יומן עבודה אונליין',
  'תבנית יומן עבודה',
  'דוח עבודה דיגיטלי',
  'דוח עבודה יומי',
  'דוח שטח דיגיטלי',
  'יומן עבודה לאנשי שטח',
  'יומן עבודה לטכנאים',
  'יומן עבודה לקבלנים',
  'יומן עבודה לאנשי אחזקה',
  'יומן עבודה לחברות שירות',
  'טופס דיווח שעות עבודה',
  'דוח תקלות דיגיטלי',
  'דוח בקרה דיגיטלי',
  'קריאת שירות דיגיטלית',
  'דוח עבודה לחתימת לקוח',
  'יומן עבודה בלי אפליקציה',
  'דיגיטציה של פנקס עבודה',
  'יומן עבודה',
  'מה זה יומן עבודה',
  'יומן לקבלן',
  'יומן עבודה לקבלן',
  'ניהול יומן עבודה לקבלן',
  'יומן עבודה באתר בנייה',
  'דוח שעות עבודה',
  'יומן שעות עבודה',
  'פנקס שעות עבודה',
]

const workCompletionSeoKeywords = [
  'אישור על ביצוע עבודה',
  'טופס אישור על ביצוע עבודה',
  'טופס אישור ביצוע עבודה',
  'אישור ביצוע עבודה',
  'אישור השלמת עבודה',
  'אישור סיום עבודה',
  'תעודת גמר',
  'תעודת גמר עבודה',
  'טופס מסירת עבודה',
  'אישור מסירה וקבלה',
  'פרוטוקול מסירה',
  'תבנית אישור ביצוע עבודה',
  'דוגמה לאישור ביצוע עבודה',
  'אישור ביצוע עבודה למילוי',
  'אישור ביצוע עבודה דיגיטלי',
  'אישור ביצוע עבודה PDF',
  'אישור ביצוע עבודה לקבלן',
  'אישור ביצוע עבודה לחשמלאי',
  'אישור ביצוע עבודה לאינסטלטור',
  'אישור ביצוע עבודה לפרילנסר',
  'הוכחת ביצוע עבודה',
  'אישור גמר עבודות',
]
const workCompletionQuickFacts = [
  {
    label: 'למי זה מתאים',
    value: 'חשמלאים, אינסטלטורים, שיפוצניקים, הנדימנים, טכנאים, מנקים, גננים, קבלני משנה ופרילנסרים שמסיימים עבודות מול לקוחות.',
  },
  {
    label: 'מתי ממלאים',
    value: 'בסיום כל עבודה - שיפוץ, תיקון, התקנה, אחזקה או פרויקט - לפני הוצאת חשבונית או דרישת תשלום.',
  },
  {
    label: 'מה מתעדים',
    value: 'תיאור העבודה, תאריך, מיקום, פרטי נותן השירות והמזמין ואישור שביעות רצון של הלקוח בחתימה דיגיטלית.',
  },
  {
    label: 'למה זה חשוב',
    value: 'אישור חתום משמש הוכחת ביצוע, מזרז תשלום, מצמצם מחלוקות על היקף העבודה ומתעד את מועד המסירה לאחריות.',
  },
]
const workCompletionJumpLinks = [
  { label: 'מה יש בתבנית, ולמי היא מתאימה', href: '#work-completion-what-is' },
  { label: 'דוגמה: אישור על החלפת דוד שמש', href: '#work-completion-example' },
  { label: 'מה כדאי להוסיף לתבנית', href: '#work-completion-what-to-include' },
  { label: 'איך מחתימים את הלקוח בסיום העבודה', href: '#work-completion-how-to-create' },
  { label: 'מה החתימה מוכיחה לפי חוק חתימה אלקטרונית', href: '#work-completion-legal-validity' },
  { label: 'מה האישור לא עושה', href: '#work-completion-limits' },
  { label: 'טעויות נפוצות', href: '#work-completion-common-mistakes' },
]
const workCompletionPageSections = [
  {
    name: 'מה זה טופס אישור על ביצוע עבודה',
    id: '#work-completion-what-is',
    description: 'הסבר על המסמך שמאשר בכתב שעבודה בוצעה ונמסרה ללקוח, ועל שמותיו הנוספים - תעודת גמר, אישור מסירה וקבלה ופרוטוקול מסירה.',
  },
  {
    name: 'מתי ולמה משתמשים באישור ביצוע עבודה',
    id: '#work-completion-when-to-use',
    description: 'מתי כדאי להפיק אישור ביצוע - לפני חשבונית, לתיעוד מועד מסירה ולצמצום מחלוקות מול הלקוח וגורמים נוספים.',
  },
  {
    name: 'מה חשוב לכלול בטופס אישור על ביצוע עבודה',
    id: '#work-completion-what-to-include',
    description: 'רשימת השדות המומלצים: תאריך, תיאור עבודה, מיקום, פרטי נותן השירות והמזמין, שביעות רצון, הערות וחתימה דיגיטלית.',
  },
  {
    name: 'איך יוצרים אישור ביצוע עבודה דיגיטלי',
    id: '#work-completion-how-to-create',
    description: 'מדריך שלב אחר שלב להתאמת התבנית, שליחת קישור ללקוח, מילוי מהשטח, חתימה דיגיטלית וייצוא PDF.',
  },
  {
    name: 'אישור ביצוע עבודה לפי תחום ומקצוע',
    id: '#work-completion-by-profession',
    description: 'התאמת האישור לחשמלאים, אינסטלטורים, שיפוצניקים, צבעים, הנדימנים, מתקינים, מנקים, גננים, קבלני משנה ופרילנסרים.',
  },
  {
    name: 'אישור ביצוע עבודה מול חשבונית, תעודת משלוח וקבלה',
    id: '#work-completion-vs-documents',
    description: 'ההבדל בין אישור ביצוע (הוכחת מסירת עבודה) לבין חשבונית (דרישת תשלום), קבלה (אישור תשלום) ותעודת משלוח (מסירת מוצרים).',
  },
  {
    name: 'אישור ביצוע עבודה דיגיטלי לעומת נייר',
    id: '#work-completion-digital-vs-paper',
    description: 'יתרונות אישור דיגיטלי שנחתם מהנייד ונשמר אוטומטית מול טופס נייר שצריך להדפיס, לחתום ולסרוק.',
  },
  {
    name: 'תוקף משפטי וחתימה על אישור ביצוע',
    id: '#work-completion-legal-validity',
    description: 'איך אישור חתום ומפורט משמש ראיה למסירת העבודה ולשביעות רצון הלקוח, ומתי כדאי להיוועץ באיש מקצוע.',
  },
  {
    name: 'טעויות נפוצות באישור ביצוע עבודה',
    id: '#work-completion-common-mistakes',
    description: 'מה להימנע ממנו - תיאור כללי מדי, היעדר תאריך מסירה, החתמה בלי פירוט שביעות רצון והסתמכות על אישור בעל פה.',
  },
  {
    name: 'למה לבנות את טופס אישור הביצוע ב-Formy',
    id: '#work-completion-why-formy',
    description: 'שכפול התבנית בעברית, התאמת שדות ומיתוג, חתימה דיגיטלית מהשטח, ייצוא PDF וחיבור לאוטומציות - בלי לבנות מאפס.',
  },
]
const productFeedbackSeoKeywords = [
  'סקר משוב מוצר',
  'סקר משוב על מוצר',
  'סקר משוב מוצר בעברית',
  'הערכת פיצ\'רים',
  'סקר הערכת פיצ\'רים',
  'משוב מוצר',
  'משוב משתמשים',
  'קול המשתמש',
  'שאלון משוב מוצר',
  'תבנית סקר משוב מוצר',
  'סקר שביעות רצון מוצר',
  'NPS מוצר',
  'מדד NPS',
  'התאמה למוצר-שוק',
  'product market fit בעברית',
  'מודל Kano',
  'תעדוף פיצ\'רים',
  'מפת דרכים למוצר',
  'אימוץ פיצ\'רים',
  'סקר מוצר ל-SaaS',
  'שאלות לסקר משוב מוצר',
  'איסוף משוב על מוצר דיגיטלי',
]
const productFeedbackQuickFacts = [
  {
    label: 'למי זה מתאים',
    value: 'מנהלי מוצר, צוותי UX, הצלחת לקוח, שיווק, תמיכה ומייסדים בחברות SaaS, סטארטאפים וארגונים דיגיטליים.',
  },
  {
    label: 'מתי שולחים',
    value: 'אחרי השקת פיצ\'ר, לפני תעדוף ספרינט, בנקודות מחזור חיים (אונבורדינג, חידוש מנוי), ובאופן רבעוני.',
  },
  {
    label: 'מה מודדים',
    value: 'שביעות רצון (CSAT), נכונות להמליץ (NPS), אימוץ פיצ\'רים, התאמה למוצר-שוק (PMF) ושאלות פתוחות לשיפור.',
  },
  {
    label: 'למה זה חשוב',
    value: 'הופך דעות מפוזרות לתמונה ברורה, מתעדף שיפורים לפי מודל Kano וניתוח פערים ומקדם החלטות מוצר מבוססות נתונים.',
  },
]
const productFeedbackJumpLinks = [
  { label: 'מה זה סקר משוב מוצר', href: '#pf-what-is' },
  { label: 'מתי לשלוח', href: '#pf-when-to-use' },
  { label: 'מדדי מוצר: NPS, PMF', href: '#pf-metrics' },
  { label: 'מודל Kano', href: '#pf-kano' },
  { label: 'אילו שאלות לכלול', href: '#pf-questions' },
  { label: 'איך בונים ב-4 שלבים', href: '#pf-how-to-create' },
  { label: 'מהמשוב לתעדוף', href: '#pf-prioritize' },
  { label: 'השוואת כלים', href: '#pf-vs-tools' },
  { label: 'טעויות נפוצות', href: '#pf-mistakes' },
  { label: 'תבניות ומדריכים קשורים', href: '#pf-why-formy' },
]
const productFeedbackPageSections = [
  {
    name: 'מה זה סקר משוב מוצר והערכת פיצ\'רים',
    id: '#pf-what-is',
    description: 'הסבר על טופס מובנה שאוסף באופן עקבי את חוויית המשתמשים, ומשלב שאלות דירוג כמותיות עם שאלות פתוחות שמסבירות את הציון.',
  },
  {
    name: 'מתי ולמה כדאי לשלוח את הסקר',
    id: '#pf-when-to-use',
    description: 'נקודות העיתוי המומלצות - אחרי השקת פיצ\'ר, לפני תעדוף ספרינט, בנקודות מחזור חיים ובאופן רבעוני.',
  },
  {
    name: 'מדדי מוצר: NPS, שביעות רצון והתאמה למוצר-שוק',
    id: '#pf-metrics',
    description: 'הסבר על NPS, CSAT, אימוץ פיצ\'רים ומבחן ההתאמה למוצר-שוק של שון אליס (סף 40%).',
  },
  {
    name: 'מודל Kano: תעדוף פיצ\'רים לפי השפעה',
    id: '#pf-kano',
    description: 'סיווג פיצ\'רים לחמש קטגוריות - בסיסי, ביצועי, מלהיב, אדיש והפוך - כדי לדעת במה להשקיע.',
  },
  {
    name: 'אילו שאלות כדאי לכלול בסקר',
    id: '#pf-questions',
    description: 'מבנה שאלות מומלץ שמשלב דירוג, NPS, שימוש בפיצ\'רים, שאלת PMF ושאלה פתוחה לשיפור.',
  },
  {
    name: 'איך בונים את הסקר ב-4 שלבים',
    id: '#pf-how-to-create',
    description: 'מדריך מהיר - העתקת התבנית, התאמת שאלות ומדדים, פרסום ושיתוף, ואיסוף וניתוח התובנות.',
  },
  {
    name: 'מהמשוב לתעדוף: ניתוח פערים ו-RICE',
    id: '#pf-prioritize',
    description: 'איך הופכים תשובות לסדר עדיפויות בעזרת ניתוח פערים (חשיבות מול שביעות רצון) ושיטת RICE.',
  },
  {
    name: 'Formy מול Google Forms ו-SurveyMonkey',
    id: '#pf-vs-tools',
    description: 'טבלת השוואה של עברית, NPS, לוגיקה מותנית, צירוף קבצים, ניתוח, מיתוג ועלות.',
  },
  {
    name: 'טעויות נפוצות שכדאי להימנע מהן',
    id: '#pf-mistakes',
    description: 'סקר ארוך מדי, מדידה בלי הקשר, אי-סגירת מעגל ושליחה אחידה במקום פילוח לפי שימוש.',
  },
  {
    name: 'תבניות ומדריכים קשורים',
    id: '#pf-why-formy',
    description: 'קישורים לבונה הסקרים, למדריך לבניית סקר, לסקר אנונימי ולתבניות משוב נוספות.',
  },
]
const customerFeedbackSeoKeywords = [
  'טופס משוב לקוחות',
  'טופס משוב לקוחות בעברית',
  'סקר שביעות רצון',
  'סקר שביעות רצון לקוחות',
  'טופס משוב',
  'טופס משוב לדוגמה',
  'שאלון שביעות רצון',
  'שאלון משוב לקוחות',
  'סקר משוב לקוחות',
  'טופס סקר שביעות רצון',
  'תבנית סקר שביעות רצון',
  'NPS בעברית',
  'מדד NPS',
  'סקר NPS',
  'CSAT שביעות רצון',
  'מדד שביעות רצון לקוחות',
  'משוב לקוחות אונליין',
  'סקר משוב דיגיטלי',
  'שאלות לסקר שביעות רצון',
  'טופס משוב על שירות',
  'סקר חוויית לקוח',
  'דוגמה לסקר שביעות רצון',
]
const customerFeedbackQuickFacts = [
  {
    label: 'למי זה מתאים',
    value: 'עסקים קטנים, חנויות אונליין, חברות שירות ותמיכה, חברות SaaS, מסעדות, סוכנויות וצוותי מוצר וחוויית לקוח.',
  },
  {
    label: 'מתי שולחים',
    value: 'אחרי רכישה, שיחת שירות, סיום הטמעה או פרויקט, ובאופן תקופתי (רבעוני) למדידת נאמנות לאורך זמן.',
  },
  {
    label: 'מה מודדים',
    value: 'נכונות להמליץ (NPS), שביעות רצון (CSAT), מאמץ הלקוח (CES) ושאלות פתוחות לסיבת הציון ולשיפור.',
  },
  {
    label: 'למה זה חשוב',
    value: 'משוב מובנה הופך תחושות כלליות לתובנות שאפשר לפעול עליהן, מזהה חיכוכים מוקדם ומחזק נאמנות לקוחות.',
  },
]
const customerFeedbackJumpLinks = [
  { label: 'מה זה סקר משוב', href: '#cf-what-is' },
  { label: 'מתי לשלוח', href: '#cf-when-to-use' },
  { label: 'NPS, CSAT ו-CES', href: '#cf-metrics' },
  { label: 'אילו שאלות לכלול', href: '#cf-questions' },
  { label: 'איך בונים ב-4 שלבים', href: '#cf-how-to-create' },
  { label: 'תרחישים לפי ענף', href: '#cf-by-use-case' },
  { label: 'השוואת כלים', href: '#cf-vs-tools' },
  { label: 'טעויות נפוצות', href: '#cf-common-mistakes' },
]
const customerFeedbackPageSections = [
  {
    name: 'מה זה סקר משוב ושביעות רצון לקוחות',
    id: '#cf-what-is',
    description: 'הסבר על טופס מובנה שאוסף באופן עקבי חוות דעת של לקוחות, ומשלב שאלות דירוג כמותיות עם שאלות פתוחות שמסבירות את הציון.',
  },
  {
    name: 'מתי ולמה כדאי לשלוח סקר משוב',
    id: '#cf-when-to-use',
    description: 'נקודות העיתוי המומלצות לשליחת סקר - אחרי רכישה, פניית שירות, סיום הטמעה או פרויקט, ובאופן תקופתי למדידת נאמנות.',
  },
  {
    name: 'NPS, CSAT ו-CES: שלושת מדדי שביעות הרצון',
    id: '#cf-metrics',
    description: 'הסבר על שלושת המדדים המשלימים, אופן חישוב ה-NPS וסולם הפרשנות שלו, ואיך לבחור את המדד המתאים לכל תרחיש.',
  },
  {
    name: 'אילו שאלות כדאי לכלול בסקר',
    id: '#cf-questions',
    description: 'מבנה שאלות מומלץ שמשלב דירוג, שאלת NPS, שאלה פתוחה לסיבת הציון, נקודות לשימור ולשיפור ואפשרות לצרף קובץ.',
  },
  {
    name: 'איך בונים סקר משוב ב-4 שלבים',
    id: '#cf-how-to-create',
    description: 'מדריך מהיר - העתקת התבנית, התאמת שאלות ומיתוג, פרסום ושיתוף, ואיסוף וניתוח התובנות.',
  },
  {
    name: 'תרחישים נפוצים לפי סוג עסק',
    id: '#cf-by-use-case',
    description: 'דוגמאות שימוש לחנויות אונליין, חברות שירות, SaaS, מסעדות, סוכנויות ואירועים והדרכות.',
  },
  {
    name: 'Formy מול Google Forms ו-SurveyMonkey',
    id: '#cf-vs-tools',
    description: 'השוואת יכולות חשובות לסקר משוב בעברית - תמיכת RTL, מיתוג, לוגיקה מותנית, צירוף קבצים וחיבור לכלים.',
  },
  {
    name: 'טעויות נפוצות שכדאי להימנע מהן',
    id: '#cf-common-mistakes',
    description: 'מה לא לעשות - סקר ארוך מדי, שאלות מנחות, היעדר שאלה פתוחה, עיתוי מאוחר ואיסוף משוב בלי לפעול עליו.',
  },
]
const prescriptionRefillSeoKeywords = [
  'טופס בקשת חידוש מרשם',
  'בקשת חידוש מרשם',
  'טופס חידוש מרשם',
  'חידוש מרשם אונליין',
  'חידוש מרשם דיגיטלי',
  'מרשם חוזר',
  'בקשת מרשם חוזר',
  'טופס בקשת חידוש מרשם בעברית',
  'חידוש תרופות מרשם',
  'טופס חידוש מרשם לבית מרקחת',
  'טופס חידוש מרשם למרפאה',
  'בקשת חידוש תרופה',
  'חידוש מרשם לתרופות כרוניות',
  'טופס מרשם דיגיטלי',
  'תבנית טופס בקשת חידוש מרשם',
  'טופס בקשת מרשם',
  'חידוש מרשם לרופא המשפחה',
  'טופס בקשת חידוש מרשם אונליין',
]
const prescriptionRefillQuickFacts = [
  {
    label: 'למי זה מתאים',
    value: 'מרפאות קהילה וקליניקות פרטיות, רופאי משפחה, בתי מרקחת, מוקדי שירות רפואי וצוותי אדמיניסטרציה שמטפלים בבקשות חידוש חוזרות.',
  },
  {
    label: 'מה ממלאים',
    value: 'פרטי מטופל וזיהוי, תאריך לידה, שם התרופה והמינון, כמות נדרשת, קופת חולים והערות לצוות.',
  },
  {
    label: 'מתי משתמשים',
    value: 'כשמטופל קבוע צריך מרשם חוזר לתרופה כרונית, לפני שהמלאי נגמר ובכל פנייה חוזרת שאפשר לטפל בה בלי ביקור פיזי.',
  },
  {
    label: 'למה זה חשוב',
    value: 'בקשה מסודרת בכתב מקצרת את זמן המענה, מצמצמת טעויות בשם התרופה ובמינון ומפחיתה עומס מהמוקד הטלפוני.',
  },
]
const prescriptionRefillJumpLinks = [
  { label: 'מה זה טופס בקשת חידוש מרשם', href: '#prescription-refill-what-is' },
  { label: 'מתי להשתמש', href: '#prescription-refill-when-to-use' },
  { label: 'אילו שדות לכלול', href: '#prescription-refill-fields' },
  { label: 'איך בונים ב-4 שלבים', href: '#prescription-refill-how-to' },
  { label: 'מי מאשר חידוש', href: '#prescription-refill-who' },
  { label: 'דיגיטלי מול טלפון', href: '#prescription-refill-digital-vs-phone' },
  { label: 'פרטיות וסודיות', href: '#prescription-refill-privacy' },
  { label: 'טעויות נפוצות', href: '#prescription-refill-mistakes' },
  { label: 'למה לבנות ב-Formy', href: '#prescription-refill-why-formy' },
]
const prescriptionRefillPageSections = [
  {
    name: 'מה זה טופס בקשת חידוש מרשם',
    id: '#prescription-refill-what-is',
    description: 'הסבר על טופס דיגיטלי שמרכז את פרטי המטופל, התרופה והמינון כדי לבקש מרשם חוזר במקום שיחת טלפון או פתק בדלפק.',
  },
  {
    name: 'מתי ולמה כדאי להשתמש בטופס',
    id: '#prescription-refill-when-to-use',
    description: 'נקודות העיתוי המומלצות - מטופלים קבועים עם תרופה כרונית, חידוש לפני סיום המלאי וכל פנייה חוזרת שאפשר לטפל בה בלי ביקור.',
  },
  {
    name: 'אילו שדות כדאי לכלול בטופס',
    id: '#prescription-refill-fields',
    description: 'רשימת השדות המומלצים - פרטי מטופל וזיהוי, שם התרופה והמינון, כמות נדרשת, קופת חולים, הערות וצירוף מרשם קודם.',
  },
  {
    name: 'איך בונים טופס בקשת חידוש מרשם ב-4 שלבים',
    id: '#prescription-refill-how-to',
    description: 'מדריך מהיר - העתקת התבנית, התאמת שדות ומיתוג, פרסום ושיתוף קישור, ואיסוף הבקשות עם התראות לצוות.',
  },
  {
    name: 'מי מאשר חידוש מרשם - רופא, מרפאה ובית מרקחת',
    id: '#prescription-refill-who',
    description: 'הבהרה שחידוש מרשם מחייב אישור רופא מורשה ושהטופס מרכז את הבקשה לבדיקה, בלי להחליף שיקול דעת רפואי.',
  },
  {
    name: 'בקשת חידוש דיגיטלית מול טלפון ונייר',
    id: '#prescription-refill-digital-vs-phone',
    description: 'טבלת השוואה בין בקשות בטלפון ובדלפק לבין בקשה דיגיטלית - זמינות, דיוק, עומס על הצוות, תיעוד ומענה למטופל.',
  },
  {
    name: 'פרטיות, סודיות רפואית והסכמה',
    id: '#prescription-refill-privacy',
    description: 'איך לשמור על מידע רפואי רגיש לפי חוק זכויות החולה וחוק הגנת הפרטיות, עם הרשאות וחתימה דיגיטלית על הסכמה.',
  },
  {
    name: 'טעויות נפוצות בטופס בקשת חידוש מרשם',
    id: '#prescription-refill-mistakes',
    description: 'מה לא לעשות - שדה מינון חסר, זיהוי חלקי, היעדר הסבר על זמן המענה, טופס לא מותאם למובייל וחוסר חיבור להמשך טיפול.',
  },
  {
    name: 'למה לבנות את הטופס ב-Formy',
    id: '#prescription-refill-why-formy',
    description: 'שכפול התבנית בעברית, התאמת שדות ומיתוג, חיבור למערך הטפסים לקליניקות ולשאר טופסי המרפאה ובית המרקחת.',
  },
]
const patientRegistrationSeoKeywords = [
  'טופס רישום מטופל',
  'טופס רישום מטופל בעברית',
  'טופס קליטת מטופל',
  'טופס רישום מטופל חדש',
  'טופס אינטייק רפואי',
  'טופס פתיחת תיק רפואי',
  'טופס פרטי מטופל',
  'טופס קבלת מטופל למרפאה',
  'טופס ויתור סודיות רפואית',
  'טופס הסכמה לטיפול',
  'טופס הצהרת בריאות',
  'טופס רישום מטופל למרפאת שיניים',
  'טופס רישום מטופל לפיזיותרפיה',
  'טופס רישום מטופל לבריאות הנפש',
  'טופס רישום מטופל לרפואה משלימה',
  'טופס אנמנזה רפואית',
  'שאלון רפואי למטופל',
  'טופס רישום מטופל אונליין',
  'תבנית טופס רישום מטופל',
  'טופס רישום מטופל דיגיטלי',
  'טופס הרשמה למרפאה',
  'דוגמה לטופס רישום מטופל',
]
const patientRegistrationQuickFacts = [
  {
    label: 'למי זה מתאים',
    value: 'מרפאות פרטיות, רופאי שיניים, פיזיותרפיסטים, פסיכולוגים ומטפלי נפש, דיאטניות, מטפלים ברפואה משלימה, קליניקות אסתטיקה וקופות חולים.',
  },
  {
    label: 'מה ממלאים',
    value: 'פרטים אישיים ויצירת קשר, פרטי קופת חולים וביטוח, רקע רפואי ותרופות, אלרגיות, איש קשר לחירום והסכמות וחתימות נדרשות.',
  },
  {
    label: 'מתי משתמשים',
    value: 'לפני הביקור הראשון ובפתיחת תיק חדש, וגם לעדכון תקופתי של פרטים רפואיים וביטוחיים של מטופלים קיימים.',
  },
  {
    label: 'למה זה חשוב',
    value: 'איסוף מסודר מקצר את זמן הקבלה, מצמצם טעויות העתקה, מבטיח קבלת הסכמות וחתימות מראש ומגן על פרטיות המטופל לפי הדין בישראל.',
  },
]
const patientRegistrationJumpLinks = [
  { label: 'מה זה טופס רישום מטופל', href: '#patient-reg-what-is' },
  { label: 'מתי להשתמש', href: '#patient-reg-when-to-use' },
  { label: 'אילו שדות לכלול', href: '#patient-reg-fields' },
  { label: 'איך בונים ב-4 שלבים', href: '#patient-reg-how-to-create' },
  { label: 'פרטיות וויתור סודיות', href: '#patient-reg-privacy' },
  { label: 'לפי תחום טיפול', href: '#patient-reg-by-sector' },
  { label: 'דיגיטלי מול נייר', href: '#patient-reg-digital-vs-paper' },
  { label: 'צמצום אי-הגעות', href: '#patient-reg-reduce-noshow' },
  { label: 'טעויות נפוצות', href: '#patient-reg-mistakes' },
  { label: 'למה לבנות ב-Formy', href: '#patient-reg-why-formy' },
]
const patientRegistrationPageSections = [
  {
    name: 'מה זה טופס רישום מטופל',
    id: '#patient-reg-what-is',
    description: 'הסבר על טופס מובנה שאוסף את הפרטים האישיים, הביטוחיים והרפואיים של מטופל חדש כדי לפתוח תיק ולהיערך לביקור הראשון.',
  },
  {
    name: 'מתי כדאי להשתמש בטופס רישום מטופל',
    id: '#patient-reg-when-to-use',
    description: 'נקודות העיתוי המומלצות - לפני הביקור הראשון, בפתיחת תיק חדש ובעדכון תקופתי של פרטים רפואיים וביטוחיים של מטופלים קיימים.',
  },
  {
    name: 'אילו שדות כדאי לכלול בטופס',
    id: '#patient-reg-fields',
    description: 'רשימת השדות המומלצים - פרטים אישיים, פרטי קופת חולים וביטוח, רקע רפואי, תרופות ואלרגיות, איש קשר לחירום והסכמות וחתימות.',
  },
  {
    name: 'איך בונים טופס רישום מטופל ב-4 שלבים',
    id: '#patient-reg-how-to-create',
    description: 'מדריך מהיר - העתקת התבנית, התאמת השדות והמיתוג, הוספת הסכמות וחתימה דיגיטלית, ופרסום ושיתוף קישור מאובטח.',
  },
  {
    name: 'פרטיות, ויתור סודיות והגנת מידע רפואי',
    id: '#patient-reg-privacy',
    description: 'מה חשוב להבטיח בישראל - הסכמה מדעת, ויתור סודיות רפואית, שמירה על חוק הגנת הפרטיות ואבטחת המידע הרפואי הרגיש.',
  },
  {
    name: 'טפסי רישום מטופל לפי תחום טיפול',
    id: '#patient-reg-by-sector',
    description: 'התאמות לפי תחום - רפואת שיניים, פיזיותרפיה, בריאות הנפש, רפואה משלימה, תזונה וקליניקות אסתטיקה.',
  },
  {
    name: 'טופס דיגיטלי מול טופס נייר',
    id: '#patient-reg-digital-vs-paper',
    description: 'השוואה בין מילוי דיגיטלי לנייר - חיסכון בזמן קבלה, מניעת טעויות העתקה, נגישות, שמירה מאובטחת וחתימה אלקטרונית.',
  },
  {
    name: 'איך לצמצם אי-הגעות עם הטופס',
    id: '#patient-reg-reduce-noshow',
    description: 'שימוש בטופס ובאוטומציות לתזכורות, אישורי הגעה ועדכון פרטים מראש כדי להקטין ביטולים ואי-הגעות לתורים.',
  },
  {
    name: 'טעויות נפוצות שכדאי להימנע מהן',
    id: '#patient-reg-mistakes',
    description: 'מה לא לעשות - טופס ארוך מדי, היעדר סעיף הסכמה וחתימה, שדות לא ברורים, אי-איסוף פרטי ביטוח וחוסר אבטחת מידע.',
  },
  {
    name: 'למה לבנות את טופס רישום המטופל ב-Formy',
    id: '#patient-reg-why-formy',
    description: 'שכפול התבנית בעברית, התאמת שדות ומיתוג, לוגיקה מותנית, חתימה דיגיטלית, צירוף קבצים וחיבור לגיליונות ולאוטומציות.',
  },
]
const alumniCareerSurveySeoKeywords = [
  'סקר פיתוח קריירה לבוגרים',
  'סקר בוגרים',
  'תבנית סקר בוגרים',
  'סקר תעסוקת בוגרים',
  'סקר קריירה לבוגרים',
  'שאלון בוגרים',
  'סקר יעד ראשוני',
  'סקר השמת בוגרים',
  'מעקב בוגרים',
  'קשרי בוגרים',
  'סקר בוגרים אוניברסיטה',
  'סקר בוגרים מכללה',
  'סקר בוגרים בעברית',
  'סקר בוגרים אונליין',
  'סקר בוגרים דיגיטלי',
  'דוגמה לסקר בוגרים',
  'שאלות לסקר בוגרים',
  'סקר שביעות רצון בוגרים',
  'סקר מצב תעסוקתי בוגרים',
  'טופס מעקב קריירה לבוגרים',
]
const alumniCareerSurveyQuickFacts = [
  {
    label: 'למי זה מתאים',
    value: 'אוניברסיטאות, מכללות, בתי ספר מקצועיים, מרכזי קריירה, יחידות קשרי בוגרים ועמותות שמלוות בוגרים.',
  },
  {
    label: 'מתי משתמשים',
    value: 'סמוך לסיום הלימודים ובסקרי מעקב תקופתיים כדי לעקוב אחרי התקדמות הקריירה לאורך זמן.',
  },
  {
    label: 'מה אוספים',
    value: 'תפקיד נוכחי, מקום עבודה, תחום עיסוק, סטטוס תעסוקה, שביעות רצון, קורות חיים (ממסלול לייט) והערות פתוחות.',
  },
  {
    label: 'למה זה חשוב',
    value: 'נתוני בוגרים מוכיחים את ערך התואר, מזינים דירוגים, ומכוונים שירותי קריירה, מנטורינג והשמה.',
  },
]
const alumniCareerSurveyJumpLinks = [
  { label: 'מה זה סקר קריירה לבוגרים', href: '#alumni-career-overview' },
  { label: 'למה לערוך סקר', href: '#alumni-career-why' },
  { label: 'מתודולוגיית יעד ראשוני', href: '#alumni-career-methodology' },
  { label: 'אילו שאלות לכלול', href: '#alumni-career-questions' },
  { label: 'נייר ואקסל מול דיגיטלי', href: '#alumni-career-paper-vs-digital' },
  { label: 'העלאת שיעור ההיענות', href: '#alumni-career-response-rate' },
  { label: 'ניתוח התוצאות', href: '#alumni-career-analyze' },
  { label: 'למי התבנית מתאימה', href: '#alumni-career-who' },
  { label: 'טפסים נלווים', href: '#alumni-career-related-forms' },
  { label: 'למה לבנות ב-Formy', href: '#alumni-career-why-formy' },
]
const alumniCareerSurveyPageSections = [
  {
    name: 'מה זה סקר פיתוח קריירה לבוגרים',
    id: '#alumni-career-overview',
    description: 'הסבר על השאלון שמרכז במקום אחד פרטי קשר, תפקיד, תחום, שביעות רצון וקורות חיים של בוגרים.',
  },
  {
    name: 'למה כדאי לערוך סקר קריירה לבוגרים',
    id: '#alumni-career-why',
    description: 'הערך של נתוני בוגרים: הוכחת תשואת התואר, הזנת דירוגים, זיהוי תורמים ומנטורים וכיוון שירותי הקריירה.',
  },
  {
    name: 'מתודולוגיית סקר יעד ראשוני',
    id: '#alumni-career-methodology',
    description: 'שיטת First-Destination של NACE, מיפוי יעד הבוגר עד כשישה חודשים, ומדד שיעור הידיעה (Knowledge Rate).',
  },
  {
    name: 'אילו שאלות לכלול בסקר בוגרים',
    id: '#alumni-career-questions',
    description: 'קטגוריות שאלות מומלצות - סטטוס תעסוקה, תפקיד וענף, התאמה ללימודים, שביעות רצון, מעורבות ומשוב פתוח.',
  },
  {
    name: 'סקר נייר ואקסל מול סקר דיגיטלי',
    id: '#alumni-career-paper-vs-digital',
    description: 'השוואה בין ניהול בטלפון ובאקסל לבין סקר דיגיטלי בעברית במדדי היענות, איכות נתונים, ניתוח וחוויית בוגר.',
  },
  {
    name: 'איך מעלים את שיעור ההיענות',
    id: '#alumni-career-response-rate',
    description: 'טיפים להגדלת ההיענות - סקר קצר ומותאם למובייל, ניסוח ברור, עיתוי טוב, תזכורות, תמריצים ולוגיקה מותנית.',
  },
  {
    name: 'איך מנתחים את התוצאות',
    id: '#alumni-career-analyze',
    description: 'פילוח לפי מחזור, תחום וענף, חישוב שיעור השמה ושיעור ידיעה, וזיהוי מנטורים ותורמים לפעולה.',
  },
  {
    name: 'למי התבנית מתאימה',
    id: '#alumni-career-who',
    description: 'מוסדות אקדמיים, בתי ספר מקצועיים, מרכזי קריירה, יחידות קשרי בוגרים ועמותות בוגרים.',
  },
  {
    name: 'טפסים נלווים לקשרי בוגרים',
    id: '#alumni-career-related-forms',
    description: 'קישורים לטפסי משוב, סקר טיולים ותרומות, ולמרכזי הסקרים וטפסי הבוגרים של Formy.',
  },
  {
    name: 'למה לבנות את הסקר ב-Formy',
    id: '#alumni-career-why-formy',
    description: 'איסוף קורות חיים בהעלאת קבצים (ממסלול לייט), חיבור התשובות להתראות ולגיליונות ומעקב ביצועים (ממסלול בייסיק).',
  },
]
const courseEvaluationQuickFacts = [
  {
    label: 'למי זה מתאים',
    value: 'מרצים, מנחים, מוסדות לימוד, מכללות, אוניברסיטאות, מרכזי הדרכה וצוותי הדרכה ארגוניים.',
  },
  {
    label: 'מתי ממלאים',
    value: 'בסיום הקורס כהערכה מסכמת, או באמצע המסלול כהערכה מעצבת, כשהחוויה עדיין טרייה.',
  },
  {
    label: 'מה מודדים',
    value: 'בהירות ההסבר, ידע המרצה, ארגון הקורס, רמת הקושי, חומרי הלימוד, שביעות רצון כללית והמלצה.',
  },
  {
    label: 'למה זה חשוב',
    value: 'משוב מסודר וניתן להשוואה הופך תחושות לנתונים, משפר מחזורים הבאים ומבסס החלטות פדגוגיות.',
  },
]
const courseEvaluationJumpLinks = [
  { label: 'מהו סקר הערכת קורס', href: '#course-eval-what-is' },
  { label: 'מתי לשלוח את הסקר', href: '#course-eval-when' },
  { label: 'למי התבנית מתאימה', href: '#course-eval-who' },
  { label: 'אילו שאלות לכלול', href: '#course-eval-questions' },
  { label: 'Formy מול גוגל פורמס ונייר', href: '#course-eval-vs' },
  { label: 'איך מעלים את שיעור המענה', href: '#course-eval-response' },
  { label: 'תבניות סקר נוספות', href: '#course-eval-related' },
]
const courseEvaluationPageSections = [
  {
    name: 'מהו סקר הערכת קורס ולמה הוא חשוב',
    id: '#course-eval-what-is',
    description: 'הגדרה של סקר הערכת קורס, המדדים הנפוצים בו ומיקומו ברמת התגובה במודל ההערכה של קירקפטריק.',
  },
  {
    name: 'מתי לשלוח את הסקר: הערכה מסכמת מול מעצבת',
    id: '#course-eval-when',
    description: 'ההבדל בין הערכה מסכמת בסוף הקורס להערכה מעצבת באמצע המסלול, ומתי כדאי לשלוח כל אחת.',
  },
  {
    name: 'למי התבנית מתאימה',
    id: '#course-eval-who',
    description: 'מרצים, מנחים, מחלקות אקדמיות, מכללות, אוניברסיטאות, מרכזי הדרכה וצוותי הדרכה ארגוניים.',
  },
  {
    name: 'אילו שאלות לכלול בסקר הערכת קורס',
    id: '#course-eval-questions',
    description: 'שילוב שאלות סגורות לכימות עם שאלות פתוחות בשיטת להמשיך, להפסיק ולהתחיל למשוב בונה.',
  },
  {
    name: 'סקר הערכת קורס ב-Formy מול גוגל פורמס ונייר',
    id: '#course-eval-vs',
    description: 'טבלת השוואה בין Formy, גוגל פורמס ונייר בעברית, אנונימיות, ניתוח תשובות, ייצוא ועלות.',
  },
  {
    name: 'איך מעלים את שיעור המענה לסקר',
    id: '#course-eval-response',
    description: 'טיפים להגדלת היענות - סקר קצר למובייל, עיתוי טוב, תזכורות, אנונימיות ושקיפות לגבי השימוש במשוב.',
  },
  {
    name: 'תבניות סקר ומשאבים נוספים',
    id: '#course-eval-related',
    description: 'קישורים לסקר משוב הדרכה, סקר שביעות רצון לקוחות, מרכז תבניות הסקרים, פתרון בניית הסקרים והמדריך לבניית סקר.',
  },
]

const courseEvaluationSeoKeywords = [
  'סקר הערכת קורס',
  'שאלון הערכת קורס',
  'טופס הערכת קורס',
  'תבנית סקר הערכת קורס',
  'סקר הערכת קורס בעברית',
  'סקר משוב על קורס',
  'שאלון משוב לקורס',
  'סקר הערכת מרצה',
  'שאלון הערכת מרצה',
  'סקר שביעות רצון מקורס',
  'סקר סוף קורס',
  'הערכת קורס מקוון',
  'משוב סטודנטים על קורס',
  'סקר הערכת הדרכה',
  'שאלון משוב להדרכה',
  'הערכה מסכמת לקורס',
  'הערכה מעצבת לקורס',
  'סקר הערכת סדנה',
  'טופס משוב למרצה',
  'סקר הערכת קורס אונליין',
]

const alumniFeedbackSeoKeywords = [
  'טופס משוב לבוגרים',
  'טופס משוב והצעות לבוגרים',
  'סקר בוגרים',
  'שאלון בוגרים',
  'סקר שביעות רצון בוגרים',
  'משוב בוגרים',
  'טופס משוב בוגרים בעברית',
  'תבנית סקר בוגרים',
  'שאלון משוב לבוגרים',
  'סקר בוגרים לאוניברסיטה',
  'סקר בוגרים למכללה',
  'סקר בוגרים לבית ספר',
  'טופס משוב לאגודת בוגרים',
  'סקר מעורבות בוגרים',
  'שאלות לסקר בוגרים',
  'דוגמה לסקר בוגרים',
  'סקר בוגרים למילוי',
  'סקר בוגרים אונליין',
  'מדידת שביעות רצון בוגרים',
  'NPS בוגרים',
  'טופס הצעות לשיפור לבוגרים',
  'הקשבה לקהילת בוגרים',
]
const alumniFeedbackQuickFacts = [
  {
    label: 'למי זה מתאים',
    value: 'אגודות בוגרים, אוניברסיטאות, מכללות, בתי ספר, עמותות וקהילות מקצועיות שמנהלות רשת בוגרים פעילה.',
  },
  {
    label: 'מתי ממלאים',
    value: 'אחרי אירועי בוגרים, מפגשי מחזור, תוכניות מנטורינג ודיוורים, או אחת לתקופה כחלק מתהליך הקשבה קבוע.',
  },
  {
    label: 'מה אוספים',
    value: 'שנת סיום, דירוג כללי של החוויה, שאלת המלצה (NPS) מ-0 עד 10, הצעות לשיפור ונכונות להתנדב: להרצות, לחנוך או לעזור באירועים.',
  },
  {
    label: 'למה זה חשוב',
    value: 'משוב מסודר חושף מה עובד, מתעדף יוזמות לפי צורך אמיתי, מודד מגמות מעורבות ומחזק נאמנות לקהילה לאורך זמן.',
  },
]
const alumniFeedbackJumpLinks = [
  { label: 'מה זה משוב בוגרים', href: '#alumni-feedback-what-is' },
  { label: 'למה לאסוף משוב', href: '#alumni-feedback-why' },
  { label: 'אילו שאלות לכלול', href: '#alumni-feedback-questions' },
  { label: 'איך יוצרים', href: '#alumni-feedback-how-to' },
  { label: 'לפי סוג מוסד', href: '#alumni-feedback-by-institution' },
  { label: 'שיפור שיעור מענה', href: '#alumni-feedback-response-rate' },
  { label: 'מול גוגל פורמס', href: '#alumni-feedback-vs-tools' },
  { label: 'טעויות נפוצות', href: '#alumni-feedback-mistakes' },
]
const alumniFeedbackPageSections = [
  {
    name: 'מה זה טופס משוב והצעות לבוגרים',
    id: '#alumni-feedback-what-is',
    description: 'הסבר על שאלון משוב הבוגרים שמשלב שאלות דירוג מדידות עם שאלות פתוחות, ומספק תמונה כמותית ואיכותית כאחד.',
  },
  {
    name: 'למה כדאי לאסוף משוב מבוגרים בצורה מסודרת',
    id: '#alumni-feedback-why',
    description: 'ערכה של קהילת בוגרים פעילה לתחומי מנטורינג, קריירה, נטוורקינג ותרומות, ולמה הקשבה שיטתית חיונית.',
  },
  {
    name: 'אילו שאלות כדאי לכלול בטופס משוב לבוגרים',
    id: '#alumni-feedback-questions',
    description: 'שאלות מומלצות: שאלת המלצה (NPS), שביעות רצון, פילוח לפי שנת סיום ותחום, מחסומי השתתפות ושאלות פתוחות.',
  },
  {
    name: 'איך יוצרים טופס משוב בוגרים דיגיטלי',
    id: '#alumni-feedback-how-to',
    description: 'מדריך שלב אחר שלב: העתקת התבנית, התאמת השאלות והמיתוג, שיתוף הקישור, ואיסוף וניתוח התשובות.',
  },
  {
    name: 'משוב בוגרים לפי סוג מוסד וארגון',
    id: '#alumni-feedback-by-institution',
    description: 'התאמת הסקר לאוניברסיטאות, מכללות, בתי ספר, אגודות ועמותות בוגרים וקהילות מקצועיות.',
  },
  {
    name: 'איך מעלים את שיעור המענה לסקר הבוגרים',
    id: '#alumni-feedback-response-rate',
    description: 'טיפים להעלאת היענות: טופס קצר, חוויית נייד, פנייה אישית, תזמון נכון, אנונימיות וסגירת מעגל.',
  },
  {
    name: 'משוב בוגרים ב-Formy מול גוגל פורמס וכלי סקר גנריים',
    id: '#alumni-feedback-vs-tools',
    description: 'ההבדלים שמשפיעים על קהל דובר עברית: RTL כברירת מחדל, מיתוג, חוויית נייד וחתימה, אינטגרציות ופרטיות.',
  },
  {
    name: 'טעויות נפוצות באיסוף משוב מבוגרים',
    id: '#alumni-feedback-mistakes',
    description: 'מה להימנע ממנו: טופס ארוך מדי, היעדר שאלות דירוג, חוסר פילוח, שאלות מוטות ואי-סגירת מעגל.',
  },
]

const patientSatisfactionSeoKeywords = [
  'סקר שביעות רצון מטופלים',
  'סקר שביעות רצון מטופלים בעברית',
  'תבנית סקר שביעות רצון מטופלים',
  'שאלון שביעות רצון מטופלים',
  'סקר חווית מטופל',
  'סקר שביעות רצון מרפאה',
  'סקר שביעות רצון בית חולים',
  'סקר שביעות רצון מרפאת שיניים',
  'מדידת חווית מטופל',
  'סקר HCAHPS בעברית',
  'סקר NPS למטופלים',
  'נכונות להמליץ על מרפאה',
  'סקר אחרי ביקור רופא',
  'סקר שביעות רצון אחרי אשפוז',
  'סקר שביעות רצון טל-רפואה',
  'משוב מטופלים אונליין',
  'סקר שביעות רצון מטופלים אנונימי',
  'שאלון משוב מטופל',
  'סקר איכות שירות רפואי',
  'סקר חווית מטופל למרפאה',
]
const patientSatisfactionQuickFacts = [
  {
    label: 'למי זה מתאים',
    value: 'מרפאות, קופות חולים, בתי חולים, מרפאות שיניים, מכונים רפואיים, שירותי טל-רפואה וצוותי בריאות הנפש שרוצים למדוד חווית מטופל בצורה עקבית.',
  },
  {
    label: 'מתי ממלאים',
    value: 'מיד אחרי ביקור, ייעוץ, טיפול או שחרור — רצוי תוך 48 שעות, כשהחוויה עדיין טרייה והמטופל זוכר את הפרטים.',
  },
  {
    label: 'מה מודדים',
    value: 'שמונה ממדי חוויה לפי מסגרת HCAHPS, שביעות רצון כללית, נכונות להמליץ (NPS) ושאלות פתוחות על מה שעבד ומה לשפר.',
  },
  {
    label: 'למה זה חשוב',
    value: 'מדידה עקבית מזהה נקודות חיכוך בשירות, משפרת את התקשורת מול המטופלים ומבססת החלטות איכות על נתונים אמיתיים.',
  },
]
const patientSatisfactionJumpLinks = [
  { label: 'מתי ולמה למדוד', href: '#patient-satisfaction-why' },
  { label: 'שמונה ממדי HCAHPS', href: '#patient-satisfaction-dimensions' },
  { label: 'אילו שאלות לכלול', href: '#patient-satisfaction-questions' },
  { label: 'מדד ההמלצה (NPS)', href: '#patient-satisfaction-nps' },
  { label: 'איך בונים ב-4 שלבים', href: '#patient-satisfaction-how-to' },
  { label: 'לפי סוג מסגרת', href: '#patient-satisfaction-by-setting' },
  { label: 'פרטיות וסודיות רפואית', href: '#patient-satisfaction-privacy' },
  { label: 'סקר מובנה מול מפוזר', href: '#patient-satisfaction-comparison' },
  { label: 'טעויות נפוצות', href: '#patient-satisfaction-mistakes' },
  { label: 'למה לבנות ב-Formy', href: '#patient-satisfaction-why-formy' },
]
const patientSatisfactionPageSections = [
  {
    name: 'מתי ולמה למדוד שביעות רצון מטופלים',
    id: '#patient-satisfaction-why',
    description: 'מתי כדאי להפעיל את הסקר ולמה מדידה עקבית של חווית מטופל מסייעת לזהות נקודות חיכוך ולשפר שירות.',
  },
  {
    name: 'שמונה ממדי החוויה — מסגרת HCAHPS',
    id: '#patient-satisfaction-dimensions',
    description: 'שמונה ממדי הליבה של סקר חווית המטופל HCAHPS, מתקשורת עם הצוות ועד מידע לקראת השחרור, עם דוגמאות שאלות.',
  },
  {
    name: 'אילו שאלות לכלול בסקר',
    id: '#patient-satisfaction-questions',
    description: 'שילוב מומלץ של שאלות דירוג קצרות ושאלות פתוחות שמספקות הקשר אנושי לציונים.',
  },
  {
    name: 'מדד ההמלצה — השאלה שמנבאת נאמנות',
    id: '#patient-satisfaction-nps',
    description: 'איך שאלת נכונות להמליץ בסולם 0 עד 10 הופכת תחושות למספר מדיד שאפשר לעקוב אחריו לאורך זמן.',
  },
  {
    name: 'איך בונים סקר שביעות רצון מטופלים ב-4 שלבים',
    id: '#patient-satisfaction-how-to',
    description: 'מדריך מעשי: התאמת התבנית, הפצה סמוך לביקור, איסוף וניתוח וסגירת לולאת השיפור.',
  },
  {
    name: 'סקר לפי סוג מסגרת רפואית',
    id: '#patient-satisfaction-by-setting',
    description: 'התאמת הסקר למרפאה, בית חולים, מרפאת שיניים, טל-רפואה, מכונים ובריאות הנפש לפי מאפייני כל מסגרת.',
  },
  {
    name: 'פרטיות, סודיות רפואית ואיסוף אנונימי',
    id: '#patient-satisfaction-privacy',
    description: 'איך לאסוף משוב תוך עמידה בחוק הגנת הפרטיות (תיקון 13) וחוק זכויות החולה, ומתי לבחור סקר אנונימי.',
  },
  {
    name: 'סקר מובנה מול משוב מפוזר',
    id: '#patient-satisfaction-comparison',
    description: 'השוואה בין איסוף משוב בפתקים, בוואטסאפ או בעל פה לבין סקר מובנה אחד עם נתונים מדידים וברי השוואה.',
  },
  {
    name: 'טעויות נפוצות שכדאי להימנע מהן',
    id: '#patient-satisfaction-mistakes',
    description: 'מה להימנע ממנו: שליחה מאוחרת, סקר ארוך מדי, שאלות מובילות, איסוף מידע רגיש מיותר ואי-סגירת מעגל.',
  },
  {
    name: 'למה כדאי לבנות את הסקר ב-Formy',
    id: '#patient-satisfaction-why-formy',
    description: 'יתרונות בניית סקר שביעות רצון מטופלים ב-Formy: עברית מלאה ו-RTL, התאמה מהירה, חוויית נייד והטמעה קלה.',
  },
]

const gamingTournamentSeoKeywords = [
  'טופס הרשמה לטורניר גיימינג',
  'טופס הרשמה לטורניר',
  'הרשמה לטורניר אי-ספורט',
  'טופס רישום לטורניר',
  'טופס הרשמה לטורניר משחקים',
  'רישום שחקנים לטורניר',
  'טופס הרשמה לקבוצת גיימינג',
  'טופס הרשמה לליגת גיימינג',
  'הרשמה לטורניר אונליין',
  'טופס הרשמה לטורניר LAN',
  'טופס הרשמה לטורניר וולורנט',
  'טופס הרשמה לטורניר פיפא',
  'טופס הרשמה לטורניר פורטנייט',
  'הרשמה לאירוע גיימינג',
  'ניהול הרשמות לטורניר',
  'תבנית טופס טורניר',
  'שאלון הרשמה לטורניר',
  'טופס הרשמה לטורניר בעברית',
  'אי-ספורט בישראל',
  'טופס הרשמה לאי-ספורט',
]
const gamingTournamentQuickFacts = [
  {
    label: 'למי זה מתאים',
    value: 'מארגני טורנירי גיימינג ואי-ספורט, קהילות דיסקורד, מועדוני אי-ספורט, בתי ספר ותנועות נוער, מתנ"סים ומותגים שמריצים תחרויות קהילתיות.',
  },
  {
    label: 'מתי ממלאים',
    value: 'בפתיחת הרשמה לטורניר, ליגה, מוקדמות או אירוע LAN — לשחקני סולו ולקבוצות כאחד.',
  },
  {
    label: 'מה אוספים',
    value: 'פרטי שחקן, שם במשחק, פלטפורמה, המשחק והדרגה, שם הקבוצה והרכבה, מזהה דיסקורד ואישור תקנון.',
  },
  {
    label: 'למה זה חשוב',
    value: 'הרשמה אחידה מצמצמת טעויות שיבוץ, מאיצה אישורי משתתפים ומשדרת מקצועיות כבר בשלב הראשון.',
  },
]
const gamingTournamentJumpLinks = [
  { label: 'מה זה טופס הרשמה לטורניר', href: '#gaming-tournament-what-is' },
  { label: 'מתי ולמה להשתמש', href: '#gaming-tournament-when' },
  { label: 'אילו פרטים לאסוף', href: '#gaming-tournament-fields' },
  { label: 'גדלי קבוצות לפי משחק', href: '#gaming-tournament-by-game' },
  { label: 'פורמטים של טורניר', href: '#gaming-tournament-formats' },
  { label: 'קטינים ואישור הורים', href: '#gaming-tournament-minors' },
  { label: 'Formy מול חלופות', href: '#gaming-tournament-compare' },
  { label: 'איך יוצרים ב-4 שלבים', href: '#gaming-tournament-steps' },
  { label: 'טעויות נפוצות', href: '#gaming-tournament-mistakes' },
  { label: 'טפסים נלווים', href: '#gaming-tournament-related' },
  { label: 'למה ב-Formy', href: '#gaming-tournament-formy' },
]
const gamingTournamentPageSections = [
  {
    name: 'מה זה טופס הרשמה לטורניר גיימינג ואי-ספורט',
    id: '#gaming-tournament-what-is',
    description: 'הסבר מה אוסף טופס הרשמה לטורניר גיימינג ואיך הוא מחליף איסוף ידני בהודעות ובדיסקורד ברשימת נרשמים מסודרת.',
  },
  {
    name: 'מתי ולמה כדאי להשתמש בטופס',
    id: '#gaming-tournament-when',
    description: 'מתי כדאי לפתוח הרשמה מסודרת לטורניר, ליגה, מוקדמות או אירוע LAN וכיצד הטופס מצמצם טעויות ומאיץ אישורים.',
  },
  {
    name: 'אילו פרטים כדאי לאסוף בטופס',
    id: '#gaming-tournament-fields',
    description: 'רשימת השדות המומלצים: פרטי שחקן, שם במשחק, פלטפורמה ודיסקורד, המשחק והדרגה, הרכב קבוצה והסכמות.',
  },
  {
    name: 'גדלי קבוצות ופורמטים לפי משחק',
    id: '#gaming-tournament-by-game',
    description: 'טבלת גדלי קבוצות ופורמטים נפוצים למשחקים תחרותיים כמו VALORANT, League of Legends, CS2, Rocket League ו-EA FC.',
  },
  {
    name: 'פורמטים נפוצים של טורניר',
    id: '#gaming-tournament-formats',
    description: 'הסבר על נוקאאוט יחיד וכפול, בתים (Round-Robin) ושיטה שוויצרית, וההבדל בין טורניר אונליין לאירוע LAN.',
  },
  {
    name: 'קטינים ואישור הורים',
    id: '#gaming-tournament-minors',
    description: 'איך לאסוף אישור הורה או אפוטרופוס לנרשמים מתחת לגיל 18 ולהציג את השדה אוטומטית בעזרת לוגיקה מותנית.',
  },
  {
    name: 'Formy מול וואטסאפ, דיסקורד וגיליון ידני',
    id: '#gaming-tournament-compare',
    description: 'טבלת השוואה בין ניהול הרשמות בהודעות ובגיליון ידני לבין טופס מובנה אחד עם איסוף אחיד והתראות.',
  },
  {
    name: 'איך יוצרים טופס הרשמה לטורניר ב-4 שלבים',
    id: '#gaming-tournament-steps',
    description: 'מדריך מהיר: העתקת התבנית, התאמת השדות, הגדרת לוגיקה והתראות, ופרסום ושיתוף הקישור בדיסקורד וברשתות.',
  },
  {
    name: 'טעויות נפוצות שכדאי להימנע מהן',
    id: '#gaming-tournament-mistakes',
    description: 'טעויות שכיחות בהרשמה לטורניר: שם משחק לא מדויק, ערבוב סולו וקבוצה, היעדר דיסקורד ותקנון, וקבצים חסרים.',
  },
  {
    name: 'טפסים ותבניות שמשתלבים עם הטורניר',
    id: '#gaming-tournament-related',
    description: 'תבניות נלוות להרחבת חוויית הקהילה: העדפות משחק, הרשמה לבודקי בטא ורכישת מרצ\'נדייז.',
  },
  {
    name: 'למה כדאי לבנות את הטופס ב-Formy',
    id: '#gaming-tournament-formy',
    description: 'בונה טפסים בעברית, עם תמיכה מלאה ב-RTL ומותאם לנייד.',
  },
]

const politicalPetitionSeoKeywords = [
  'טופס עצומה פוליטית',
  'טופס עצומה',
  'עצומה פוליטית',
  'איסוף חתימות אונליין',
  'עצומה דיגיטלית',
  'טופס עצומה בעברית',
  'פנייה לנבחרי ציבור',
  'עצומה קהילתית',
  'גיוס תמיכה ציבורית',
  'ניהול חתימות',
  'טופס איסוף חתימות',
  'עצומה אונליין',
  'יצירת עצומה',
  'עצומה למען שינוי',
  'טופס תמיכה ציבורית',
  'עצומה מקוונת',
  'איסוף חתימות לעצומה',
  'תבנית עצומה',
  'עצומה מול עתירה',
  'עצומה לנבחרי ציבור',
]
const politicalPetitionQuickFacts = [
  {
    label: 'למי זה מתאים',
    value: 'מטות קמפיין, פעילים חברתיים, ועדי תושבים, עמותות, ארגוני חברה אזרחית ויוזמות ציבוריות שרוצים לרכז תמיכה.',
  },
  {
    label: 'מתי ממלאים',
    value: 'בפתיחת עצומה, מהלך ציבורי, פנייה לנבחרי ציבור או יוזמה קהילתית לאיסוף חתימות ותמיכה.',
  },
  {
    label: 'מה אוספים',
    value: 'שם מלא, אימייל, טלפון, יישוב, הנושא המרכזי, מסר אישי לנבחר הציבור והסכמה לקבלת עדכונים.',
  },
  {
    label: 'למה זה חשוב',
    value: 'רשימת תומכים מסודרת ובבעלותכם מגבירה לחץ ציבורי, מאפשרת פילוח גאוגרפי והמשך קמפיין יעיל.',
  },
]
const politicalPetitionJumpLinks = [
  { label: 'מה זה טופס עצומה פוליטית', href: '#petition-what-is' },
  { label: 'עצומה מול עתירה לבג״ץ', href: '#petition-vs-legal' },
  { label: 'מתי ולמה להשתמש', href: '#petition-when' },
  { label: 'אילו פרטים לאסוף', href: '#petition-fields' },
  { label: 'עצומות לפי תחום', href: '#petition-by-cause' },
  { label: 'Formy מול פלטפורמות', href: '#petition-vs-platforms' },
  { label: 'איך מגדילים חתימות', href: '#petition-conversion' },
  { label: 'פרטיות וניהול חתימות', href: '#petition-privacy' },
  { label: 'איך יוצרים ב-4 שלבים', href: '#petition-steps' },
  { label: 'טעויות נפוצות', href: '#petition-mistakes' },
  { label: 'למה ב-Formy', href: '#petition-why-formy' },
]
const politicalPetitionPageSections = [
  {
    name: 'מה זה טופס עצומה פוליטית',
    id: '#petition-what-is',
    description: 'הסבר מה אוסף טופס עצומה פוליטית, מהי הזכות לפנות לרשויות וכיצד עצומה מסודרת הופכת קולות בודדים לקול קולקטיבי.',
  },
  {
    name: 'עצומה, עתירה לבג״ץ והצעת חוק — מה ההבדל',
    id: '#petition-vs-legal',
    description: 'ההבדל בין עצומה ככלי לחץ ציבורי לבין עתירה משפטית לבג״ץ והצעת חוק בכנסת, ולמה עצומה אינה מחייבת משפטית.',
  },
  {
    name: 'מתי ולמה כדאי להשתמש בטופס עצומה',
    id: '#petition-when',
    description: 'מתי כדאי לפתוח עצומה למאבק ארצי או מקומי, וכיצד טופס דיגיטלי מאחד איסוף חתימות ופרטי קשר בזרימה אחת.',
  },
  {
    name: 'אילו פרטים כדאי לאסוף בעצומה דיגיטלית',
    id: '#petition-fields',
    description: 'רשימת השדות המומלצים: שם מלא, אימייל וטלפון, יישוב, הנושא המרכזי, מסר אישי והסכמה לעדכונים.',
  },
  {
    name: 'עצומות לפי תחום: למי פונים',
    id: '#petition-by-cause',
    description: 'טבלת עצומות לפי תחום — פוליטיקה, בריאות, חינוך, סביבה, זכויות, תחבורה וקהילה — ואל מי פונים בכל אחד.',
  },
  {
    name: 'עצומה עצמאית ב-Formy מול פלטפורמות עצומות',
    id: '#petition-vs-platforms',
    description: 'טבלת השוואה בין פלטפורמות עצומות ציבוריות לבין טופס עצמאי ב-Formy: בעלות על הנתונים, מיתוג, RTL ואוטומציה.',
  },
  {
    name: 'איך מגדילים את מספר החתימות',
    id: '#petition-conversion',
    description: 'עקרונות להגדלת אחוז ההשלמה ושיעור השיתוף: כותרת חדה, טופס קצר, חוויית מובייל, סיפור אישי ומדידה.',
  },
  {
    name: 'פרטיות, הסכמה וניהול חתימות',
    id: '#petition-privacy',
    description: 'מה צריך לדעת על ניהול מאגר מידע אישי, חוק הגנת הפרטיות ותיקון 13, הסכמה מדעת והסרת חתימה לפי בקשה.',
  },
  {
    name: 'איך יוצרים טופס עצומה ב-4 שלבים',
    id: '#petition-steps',
    description: 'מדריך מהיר: העתקת התבנית, ניסוח הדרישה והכותרת, הפעלת לוגיקה והתראות, ופרסום ושיתוף הקישור.',
  },
  {
    name: 'טעויות נפוצות שכדאי להימנע מהן',
    id: '#petition-mistakes',
    description: 'טעויות שכיחות בעצומות: יותר מדי שדות, כותרת מעורפלת, היעדר הסכמה, שיתוף חד-פעמי ואיסוף פרטים מיותרים.',
  },
  {
    name: 'למה לבנות את טופס העצומה ב-Formy',
    id: '#petition-why-formy',
    description: 'יתרונות בניית עצומה עצמאית ב-Formy: עברית ו-RTL, מיתוג עצמי, בעלות מלאה על רשימת התומכים וחיבור לאוטומציה.',
  },
]

const gamingPreferencesSeoKeywords = [
  'טופס העדפות משחק',
  'סקר העדפות שחקנים',
  'טופס משוב גיימרים',
  'סקר משוב למשחק',
  'שאלון העדפות גיימינג',
  'טופס פידבק לשחקנים',
  'סקר שחקנים בעברית',
  'טופס הצעות לשיפור משחק',
  'סקר העדפות גיימינג',
  'שאלון משוב על משחק',
  'טופס משוב קהילת גיימרים',
  'סקר בטא טסטרים',
  'סקר העדפות פלטפורמה',
  'שאלון סוגות מועדפות',
  'טופס משוב אחרי עדכון גרסה',
  'סקר שביעות רצון שחקנים',
  'מודל מניעי גיימרים',
  'סקר NPS למשחק',
  'טופס משוב לסטודיו משחקים',
  'סקר מעורבות קהילת גיימרים',
]
const gamingPreferencesQuickFacts = [
  {
    label: 'למי זה מתאים',
    value: 'סטודיו פיתוח משחקים, מנהלי מוצר ו-UX, מנהלי קהילה ואי-ספורט, צוותי שיווק במשחקים, סטרימרים ומפתחים עצמאיים.',
  },
  {
    label: 'מתי ממלאים',
    value: 'לפני השקה, אחרי עדכון גרסה, במהלך בטא או אחרי אירוע קהילתי — בכל פעם שצריך להבין מה השחקנים רוצים.',
  },
  {
    label: 'מה אוספים',
    value: 'פרטי השחקן (שם, אימייל, גיל ומגדר), פלטפורמה מועדפת, סוגי משחקים, המשחק האהוב ורעיונות לשיפור.',
  },
  {
    label: 'למה זה חשוב',
    value: 'איסוף מסודר הופך פידבק מפוזר לנתונים שאפשר לפלח ולנתח, ומאפשר לתעדף תוכן ופיצרים לפי מה שהקהילה באמת רוצה.',
  },
]
const gamingPreferencesJumpLinks = [
  { label: 'מה זה טופס העדפות משחק', href: '#gaming-prefs-what-is' },
  { label: 'למה לאסוף העדפות', href: '#gaming-prefs-why' },
  { label: 'מודל מניעי הגיימרים', href: '#gaming-prefs-motivations' },
  { label: 'אילו שאלות לכלול', href: '#gaming-prefs-questions' },
  { label: 'פילוח לפי פלטפורמה', href: '#gaming-prefs-platforms' },
  { label: 'Formy מול חלופות', href: '#gaming-prefs-vs' },
  { label: 'איך מעלים שיעור מענה', href: '#gaming-prefs-response-rate' },
  { label: 'למי זה מתאים', href: '#gaming-prefs-who' },
  { label: 'תבניות נלוות', href: '#gaming-prefs-related' },
]
const gamingPreferencesPageSections = [
  {
    name: 'מהו טופס העדפות משחק והצעות שיפור',
    id: '#gaming-prefs-what-is',
    description: 'הסבר מה אוסף טופס העדפות משחק ואיך הוא מחליף פידבק מפוזר בדיסקורד וברשתות בשאלון אחיד שקל למיין ולנתח.',
  },
  {
    name: 'למה כדאי לאסוף העדפות שחקנים בצורה מסודרת',
    id: '#gaming-prefs-why',
    description: 'איך איסוף מובנה הופך תחושות בודדות לנתונים אמינים, עוזר לתעדף תוכן ופיצרים ומחזק מעורבות ונאמנות בקהילה.',
  },
  {
    name: 'מה באמת מניע שחקנים: מודל מניעי הגיימרים',
    id: '#gaming-prefs-motivations',
    description: 'סקירת מודל מניעי הגיימרים של Quantic Foundry, 12 מניעים בשישה אשכולות, ומה כדאי לשאול בטופס עבור כל אחד.',
  },
  {
    name: 'אילו שאלות כדאי לכלול בטופס',
    id: '#gaming-prefs-questions',
    description: 'שילוב שאלות סגורות ופתוחות: פלטפורמה, סוגות, משחק אהוב, תדירות, שביעות רצון, NPS ושדה רעיונות חופשי.',
  },
  {
    name: 'פילוח לפי פלטפורמה וסוג משחק',
    id: '#gaming-prefs-platforms',
    description: 'למה כדאי לאסוף פלטפורמה וסוגה בכל תשובה, ואיך לפלח בין שחקני מובייל, PC וקונסולה כדי לזהות צרכים שונים.',
  },
  {
    name: 'Formy מול דיסקורד ורשתות חברתיות',
    id: '#gaming-prefs-vs',
    description: 'טבלת השוואה בין איסוף משוב בדיסקורד וברשתות לבין טופס מובנה אחד עם עברית מלאה, לוגיקה וניתוח.',
  },
  {
    name: 'איך מעלים את שיעור המענה לסקר',
    id: '#gaming-prefs-response-rate',
    description: 'טיפים מעשיים: סקר קצר, פרסום בערוצים שהקהילה כבר נמצאת בהם, תמריץ קליל וסגירת מעגל.',
  },
  {
    name: 'למי התבנית מתאימה',
    id: '#gaming-prefs-who',
    description: 'הקהלים שמרוויחים מהתבנית: סטודיו פיתוח, צוותי UX וקהילה, מנהלי מוצר, אי-ספורט, סטרימרים ומפתחים עצמאיים.',
  },
  {
    name: 'תבניות ומשאבים נוספים',
    id: '#gaming-prefs-related',
    description: 'תבניות נלוות להרחבת הקשר עם קהילת הגיימרים: בודקי בטא, הרשמה לטורניר, סקר משוב לקוחות ומדריך בניית סקר.',
  },
]

const gameBetaTesterSeoKeywords = [
  'טופס הרשמה לבודקי בטא',
  'גיוס בודקי בטא',
  'טופס בודקי בטא למשחק',
  'הרשמה לבטא של משחק',
  'הרשמה לבטא סגורה',
  'הרשמה לבטא פתוחה',
  'טופס פלייטסט',
  'גיוס פלייטסטרים',
  'בודק בטא למשחק',
  'תוכנית בטא למשחק',
  'טופס מועמדות לבטא',
  'הרשמה ל-Early Access',
  'בדיקות משחק לפני השקה',
  'טופס QA למשחק',
  'בטא טסטר',
  'גיוס שחקנים לבדיקה',
  'טופס הרשמה לבטא בעברית',
  'תבנית טופס בטא',
  'איך נרשמים לבטא של משחק',
  'closed beta הרשמה',
]
const gameBetaTesterQuickFacts = [
  {
    label: 'למי זה מתאים',
    value: 'אולפני משחקים, מפתחי אינדי, צוותי מוצר, QA, מפיצים ומנהלי קהילה.',
  },
  {
    label: 'מתי משתמשים',
    value: 'לפני בטא סגורה, פלייטסט, בדיקות טרום-השקה או פתיחת Early Access.',
  },
  {
    label: 'מה אוספים',
    value: 'פרטי קשר, פלטפורמה ומכשיר, ניסיון, זמינות, מוטיבציה ואישור NDA.',
  },
  {
    label: 'למה זה חשוב',
    value: 'בודקים מתאימים מספקים משוב איכותי, מאתרים באגים ומשפרים את המשחק לפני ההשקה.',
  },
]
const gameBetaTesterJumpLinks = [
  { label: 'מה זה טופס בודקי בטא', href: '#beta-tester-what-is' },
  { label: 'מתי ולמה להשתמש', href: '#beta-tester-when-to-use' },
  { label: 'שלבי בדיקה והשוואה', href: '#beta-tester-types' },
  { label: 'אילו שדות לכלול', href: '#beta-tester-fields' },
  { label: 'איך יוצרים את הטופס', href: '#beta-tester-how-to-create' },
  { label: 'סינון בודקים איכותיים', href: '#beta-tester-screening' },
  { label: 'NDA ופרטיות', href: '#beta-tester-nda' },
  { label: 'גיוס לפי פלטפורמה', href: '#beta-tester-by-platform' },
  { label: 'טעויות נפוצות', href: '#beta-tester-mistakes' },
  { label: 'התראות ותבניות קשורות', href: '#beta-tester-why-formy' },
]
const gameBetaTesterPageSections = [
  {
    name: 'מה זה טופס הרשמה לבודקי בטא למשחק',
    id: '#beta-tester-what-is',
    description: 'הסבר על השאלון שבו שחקנים מגישים מועמדות להצטרף לתוכנית בדיקות של משחק לפני השקתו הרשמית.',
  },
  {
    name: 'מתי ולמה כדאי להשתמש בטופס',
    id: '#beta-tester-when-to-use',
    description: 'מתי לפתוח הרשמה לבטא סגורה, פלייטסט, בדיקות טרום-השקה או Early Access, וכיצד הטופס מסנן מועמדים.',
  },
  {
    name: 'שלבי בדיקה: אלפא, בטא, Early Access ופלייטסט',
    id: '#beta-tester-types',
    description: 'טבלת השוואה בין שלבי הבדיקה, מטרתם, קהל הבודקים והצורך בהסכם סודיות (NDA) בכל שלב.',
  },
  {
    name: 'אילו שדות חשוב לכלול בטופס',
    id: '#beta-tester-fields',
    description: 'רשימת השדות המומלצים: פרטי קשר, פלטפורמה ומכשיר, ניסיון, זמינות, מוטיבציה, הסכמות וקבצים תומכים (ממסלול לייט).',
  },
  {
    name: 'איך יוצרים טופס הרשמה לבודקי בטא דיגיטלי',
    id: '#beta-tester-how-to-create',
    description: 'מדריך מהיר: העתקת התבנית, התאמת שדות הפלטפורמה וה-NDA, הטמעה באתר ובדיסקורד, והפעלת התראות.',
  },
  {
    name: 'איך מסננים ובוחרים בודקים איכותיים',
    id: '#beta-tester-screening',
    description: 'קריטריונים לבחירת בודקים: התאמה לפלטפורמה, ניסיון, איכות הניסוח בשדה המוטיבציה וזמינות אמיתית.',
  },
  {
    name: 'NDA, פרטיות והרשמת קטינים',
    id: '#beta-tester-nda',
    description: 'מתי נדרש הסכם סודיות, איך לאסוף הסכמות ומדיניות פרטיות, ואיך לטפל בהרשמת קטינים ואישור גיל.',
  },
  {
    name: 'גיוס בודקים לפי פלטפורמה',
    id: '#beta-tester-by-platform',
    description: 'התאמת שדות הבדיקה ל-PC, קונסולה, מובייל ו-VR, כולל מפרט חומרה, דגם מכשיר וסוג משקפת.',
  },
  {
    name: 'טעויות נפוצות בגיוס בודקי בטא',
    id: '#beta-tester-mistakes',
    description: 'מה להימנע ממנו: טופס ארוך מדי, איסוף נתונים בלי מטרה, היעדר שדה פלטפורמה ושכחת NDA בבטא סגורה.',
  },
  {
    name: 'התראות ותבניות קשורות',
    id: '#beta-tester-why-formy',
    description: 'התראות, לוגיקה מותנית ואינטגרציות, כולל התראות לערוץ Discord שדורשות מסלול בייסיק, וקישור לטופס רכישת מרצ׳נדייז למשחק.',
  },
]

const gameMerchSeoKeywords = [
  "טופס הזמנת מרצ' גיימינג",
  "טופס הזמנת מרצ' גיימינג בעברית",
  "טופס מכירת מרצ'",
  "טופס הזמנת מרצ'",
  'טופס הזמנת מוצרים ממותגים',
  'טופס מכירת חולצות גיימינג',
  'מכירת מרצ׳ לגיימרים',
  'טופס הזמנה לחנות מרצ׳',
  'טופס מכירה לקהילת גיימינג',
  'esports merch בעברית',
  'מרצ׳ לאיספורט',
  'טופס מכירת חולצות וקפוצ׳ונים',
  'טופס הזמנת מוצרי גיימינג',
  'טופס מכירה לסטרימרים',
  'טופס הזמנת מרצ׳ לטורניר',
  'טופס pre-order למשחק',
  'טופס איסוף הזמנות',
  'תבנית טופס הזמנה',
  'טופס הזמנה בעברית',
  'איך מוכרים מרצ׳ גיימינג',
  'טופס מכירת מרצ׳ אונליין',
  'מכירת מרצ׳ לקהילה',
]
const gameMerchQuickFacts = [
  {
    label: 'למי זה מתאים',
    value: 'מפתחי משחקים, סטודיואים, חנויות מרצ׳, סטרימרים, יוצרי תוכן, קבוצות אי-ספורט ומארגני טורנירים.',
  },
  {
    label: 'מתי משתמשים',
    value: 'בהשקת קולקציה, מכירה סביב טורניר או אירוע, קמפיין הזמנה מוקדמת (pre-order) או בדיקת ביקוש לפני ייצור.',
  },
  {
    label: 'מה אוספים',
    value: 'בחירת פריט, כמות ומידה, פרטי משלוח מלאים, אימייל לאישור וקוד הנחה במידת הצורך.',
  },
  {
    label: 'למה זה חשוב',
    value: 'טופס מסודר מצמצם נטישה, מונע טעויות במידות ובכתובות, ומשדר חוויית קנייה מקצועית גם במובייל.',
  },
]
const gameMerchJumpLinks = [
  { label: "מה זה טופס מרצ' גיימינג", href: '#game-merch-what-is' },
  { label: 'מתי ולמה להשתמש', href: '#game-merch-when-to-use' },
  { label: 'אילו שדות לכלול', href: '#game-merch-fields' },
  { label: 'אילו מוצרים למכור', href: '#game-merch-products' },
  { label: 'טופס מול הודעות וגיליון', href: '#game-merch-vs-channels' },
  { label: 'טופס שקל להשלים', href: '#game-merch-conversion' },
  { label: 'לפי סוג קהל', href: '#game-merch-by-audience' },
  { label: 'טעויות נפוצות', href: '#game-merch-mistakes' },
  { label: 'התאמות ותבניות קשורות', href: '#game-merch-why-formy' },
]
const gameMerchPageSections = [
  {
    name: "מה זה טופס הזמנת מרצ' גיימינג",
    id: '#game-merch-what-is',
    description: 'הסבר על טופס מכירה דיגיטלי שבו מעריצים בוחרים פריט, כמות ומידה וממלאים פרטי משלוח כדי להשלים הזמנה של מרצ׳ ממותג.',
  },
  {
    name: 'מתי ולמה כדאי להשתמש בטופס',
    id: '#game-merch-when-to-use',
    description: 'מתי כדאי לפתוח הזמנות - השקת קולקציה, מכירה סביב טורניר או אירוע קהילה, קמפיין הזמנה מוקדמת או בדיקת ביקוש לפני ייצור.',
  },
  {
    name: 'אילו שדות חשוב לכלול בטופס',
    id: '#game-merch-fields',
    description: 'רשימת השדות המומלצים: שם, אימייל, כתובת משלוח מלאה, בחירת פריט, כמות, מידה, צבע וקוד הנחה במידת הצורך.',
  },
  {
    name: 'אילו מוצרי מרצ׳ אפשר למכור',
    id: '#game-merch-products',
    description: 'מגוון המוצרים המתאימים לטופס: חולצות, קפוצ׳ונים, כובעים, ספלים, מאוס-פדים, מדבקות, פין-בקלים ומהדורות אספנים.',
  },
  {
    name: 'טופס הזמנה מול הודעות, תגובות וגיליון',
    id: '#game-merch-vs-channels',
    description: 'טבלת השוואה בין איסוף הזמנות בהודעות פרטיות, בתגובות או בגיליון ידני לבין טופס Formy מסודר ומתועד.',
  },
  {
    name: 'איך בונים טופס הזמנה שקל להשלים',
    id: '#game-merch-conversion',
    description: 'כללי checkout שחלים גם על טופס הזמנה: טופס קצר, הצגת עלויות מראש והימנעות מחיוב לפתוח חשבון.',
  },
  {
    name: 'טופס מרצ׳ לפי סוג הקהל',
    id: '#game-merch-by-audience',
    description: 'התאמת הטופס למפתחי משחקים, סטרימרים, קבוצות אי-ספורט, קהילות ומארגני טורנירים שמוכרים מרצ׳ ממותג.',
  },
  {
    name: 'טעויות נפוצות בטופס הזמנת מרצ׳',
    id: '#game-merch-mistakes',
    description: 'מה להימנע ממנו: היעדר שדה מידה, טופס ארוך מדי, חוסר אישור אוטומטי, היעדר תמיכה במובייל וכתובת משלוח חלקית.',
  },
  {
    name: 'התאמות ותבניות קשורות',
    id: '#game-merch-why-formy',
    description: 'לוגיקה מותנית לבחירת מידה וצבע, הטמעה באתר ומעבר לעמוד התשלום אחרי ההזמנה, עם קישורים לבונה הטפסים ולתבניות הזמנה נוספות.',
  },
]

const productReviewSeoKeywords = [
  'טופס חוות דעת על מוצר',
  'טופס חוות דעת על מוצר בעברית',
  'טופס ביקורת מוצר',
  'טופס דירוג מוצר',
  'שאלון שביעות רצון ממוצר',
  'טופס איסוף ביקורות',
  'טופס חוות דעת לקוחות',
  'איסוף ביקורות מוצר',
  'דירוג מוצרים אונליין',
  'טופס משוב על מוצר',
  'ביקורות מוצר לחנות אונליין',
  'טופס חוות דעת אחרי רכישה',
  'הוכחה חברתית למוצר',
  'דירוג כוכבים למוצר',
  'טופס ביקורות בעברית',
  'איך אוספים ביקורות מוצר',
  'טופס דירוג מוצר חינם',
  'תבנית טופס חוות דעת',
  'טופס ביקורות לאיקומרס',
  'איסוף חוות דעת לקוחות',
  'טופס חוות דעת עם תמונה',
  'ניהול ביקורות מוצר',
]
const productReviewQuickFacts = [
  {
    label: 'למי זה מתאים',
    value: 'חנויות אונליין, מותגי מכירה ישירה לצרכן (D2C), מנהלי מוצר, מנהלי קטלוג וצוותי שיווק וחוויית לקוח.',
  },
  {
    label: 'מתי משתמשים',
    value: 'מיד אחרי רכישה או קבלת משלוח, בהשקת מוצר חדש, בבדיקת גרסה משופרת או באיסוף שוטף של ביקורות לאורך זמן.',
  },
  {
    label: 'מה אוספים',
    value: 'שם מוצר, דירוג כוכבים, חוות דעת כתובה, תמונה אופציונלית (ממסלול לייט) ושאלת המלצה במידת הצורך.',
  },
  {
    label: 'למה זה חשוב',
    value: '93% מהקונים אומרים שביקורות משפיעות על הרכישה - יותר מהמחיר. ביקורות בונות אמון ומגדילות המרות.',
  },
]
const productReviewJumpLinks = [
  { label: 'מה זה טופס חוות דעת', href: '#product-review-what-is' },
  { label: 'מתי ולמה להשתמש', href: '#product-review-when' },
  { label: 'כוח הביקורות במספרים', href: '#product-review-stats' },
  { label: 'דירוג, טקסט ותמונות', href: '#product-review-metrics' },
  { label: 'אילו שדות לכלול', href: '#product-review-fields' },
  { label: 'איך יוצרים את הטופס', href: '#product-review-how-to' },
  { label: 'טופס מול ערוצים אחרים', href: '#product-review-vs-channels' },
  { label: 'הפיכת ביקורות להמרות', href: '#product-review-conversion' },
  { label: 'לפי סוג עסק', href: '#product-review-by-sector' },
  { label: 'טעויות נפוצות', href: '#product-review-mistakes' },
  { label: 'למה לבנות ב-Formy', href: '#product-review-why-formy' },
]
const productReviewPageSections = [
  {
    name: 'מה זה טופס חוות דעת על מוצר',
    id: '#product-review-what-is',
    description: 'הסבר על שאלון קצר שבו לקוח מדרג מוצר, כותב מה אהב ומה פחות ולעיתים מצרף תמונה (ממסלול לייט), והפיכת חוויה לנתון מסודר וניתן להשוואה.',
  },
  {
    name: 'מתי ולמה כדאי להשתמש בטופס',
    id: '#product-review-when',
    description: 'מתי לשלוח את הטופס - מיד אחרי רכישה או קבלת משלוח, בהשקת מוצר חדש או באיסוף שוטף, כי ביקורות הן שיקול הקנייה המוביל.',
  },
  {
    name: 'כוח הביקורות במספרים',
    id: '#product-review-stats',
    description: 'נתוני מחקר מ-PowerReviews ו-Spiegel Research Center על השפעת הדירוגים והביקורות על החלטות הרכישה ועל שיעורי ההמרה.',
  },
  {
    name: 'דירוג כוכבים, ביקורת כתובה ותמונות',
    id: '#product-review-metrics',
    description: 'שילוב נכון של דירוג מספרי, טקסט חופשי ותמונה, ומדוע דירוג ממוצע בטווח 4.0 עד 4.7 כוכבים נתפס כאמין ביותר.',
  },
  {
    name: 'אילו שדות חשוב לכלול בטופס',
    id: '#product-review-fields',
    description: 'רשימת השדות המומלצים: שם מוצר, דירוג כוכבים, כותרת, חוות דעת חופשית, צירוף תמונה ושאלת המלצה בסגנון NPS.',
  },
  {
    name: 'איך יוצרים טופס חוות דעת על מוצר',
    id: '#product-review-how-to',
    description: 'מדריך הקמה בדקות: העתקת התבנית, התאמת השדות, שיתוף הקישור אחרי הרכישה, ואיסוף וניתוח התשובות במקום אחד.',
  },
  {
    name: 'טופס מול מייל, וואטסאפ וגיליון ידני',
    id: '#product-review-vs-channels',
    description: 'טבלת השוואה בין איסוף ביקורות בהודעות, במיילים מפוזרים או בגיליון ידני לבין טופס Formy מסודר ומתועד.',
  },
  {
    name: 'איך הופכים ביקורות להמרות והוכחה חברתית',
    id: '#product-review-conversion',
    description: 'תובנות על הצגת דירוג ממוצע, ציטוטים, תמונות אמיתיות ונתוני Review ו-AggregateRating כדי להגדיל המרות.',
  },
  {
    name: 'טופס חוות דעת לפי סוג עסק',
    id: '#product-review-by-sector',
    description: 'התאמת הטופס לחנות אופנה, חנות אלקטרוניקה, מותג מזון ומשקאות ולנותני שירות, עם שדות ושאלות מותאמים.',
  },
  {
    name: 'טעויות נפוצות באיסוף ביקורות',
    id: '#product-review-mistakes',
    description: 'מה להימנע ממנו: טופס ארוך מדי, דירוג ללא טקסט, היעדר תזמון, הסתרת ביקורות שליליות ואיסוף ללא תהליך תצוגה.',
  },
  {
    name: 'למה כדאי לבנות את הטופס ב-Formy',
    id: '#product-review-why-formy',
    description: 'יתרונות בניית הטופס ב-Formy: עברית מלאה ו-RTL; לוגיקה מותנית, ייצוא והתראות בחינם; צירוף תמונות ממסלול לייט ואנליטיקת טפסים ממסלול בייסיק.',
  },
]

const charitableSurveyQuickFacts = [
  {
    label: 'למי זה מתאים',
    value: 'עמותות, מלכ"רים, מוסדות חינוך, מרכזים קהילתיים, תוכניות מנטורינג ויוזמות התנדבות שמפעילים תוכנית עם משתתפים.',
  },
  {
    label: 'מתי שולחים',
    value: 'בסמוך לסיום מחזור פעילות, סדנה, קורס, אירוע או פרויקט - וגם לפני ואחרי כדי למדוד שינוי.',
  },
  {
    label: 'מה מודדים',
    value: 'תוצאות והשפעה ולא רק שביעות רצון: שינוי בידע, בעמדות ובהתנהגות, באמצעות דירוג, NPS ושאלות פתוחות.',
  },
  {
    label: 'למה זה חשוב',
    value: 'משוב מסודר מזין שיפור, מחזק את הדיווח לתורמים ולקרנות ומאפשר החלטות מבוססות-נתונים על המשך התוכנית.',
  },
]
const charitableSurveyJumpLinks = [
  { label: 'מה זה סקר הערכת תוכנית', href: '#program-eval-what-is' },
  { label: 'מתי שולחים', href: '#program-eval-when' },
  { label: 'מה למדוד', href: '#program-eval-what-to-measure' },
  { label: 'אילו שאלות לכלול', href: '#program-eval-questions' },
  { label: 'איך בונים', href: '#program-eval-how-to-create' },
  { label: 'שיעור היענות', href: '#program-eval-response-rate' },
  { label: 'לפי סוג ארגון', href: '#program-eval-by-org' },
  { label: 'דיגיטלי מול נייר', href: '#program-eval-digital-vs-paper' },
  { label: 'מהמשוב לדיווח', href: '#program-eval-reporting' },
  { label: 'למה לבנות ב-Formy', href: '#program-eval-why-formy' },
]
const garbageCollectionQuickFacts = [
  { label: 'למי זה מתאים', value: 'רשויות, ועדי בתים, חברות ניהול ועסקים' },
  { label: 'מתי משתמשים', value: 'פינוי אשפה, גזם, מחזור או פסולת גושית' },
  { label: 'מה אוספים', value: 'סוג פסולת, כתובת, מועד וחלון זמן לאיסוף' },
  { label: 'למה זה חשוב', value: 'תיאום מסודר וזמן איסוף מדויק בלי טלפונים' },
]

const garbageCollectionJumpLinks = [
  { label: 'מה זה טופס פינוי אשפה', href: '#garbage-what-is' },
  { label: 'מתי משתמשים בטופס', href: '#garbage-when' },
  { label: 'סוגי פסולת לפינוי', href: '#garbage-waste-types' },
  { label: 'אילו שדות לכלול', href: '#garbage-fields' },
  { label: 'איך בונים טופס ב-4 שלבים', href: '#garbage-how-to' },
  { label: 'טופס דיגיטלי מול טלפון', href: '#garbage-digital-vs-phone' },
  { label: 'פינוי לפי סקטור', href: '#garbage-by-sector' },
  { label: 'שיטות עבודה מומלצות', href: '#garbage-best-practices' },
  { label: 'טעויות נפוצות שכדאי להימנע מהן', href: '#garbage-mistakes' },
  { label: 'למה לבנות את הטופס ב-Formy', href: '#garbage-why-formy' },
]

const garbageCollectionPageSections = [
  {
    name: 'מה זה טופס בקשת פינוי אשפה',
    id: '#garbage-what-is',
    description: 'הסבר על טופס דיגיטלי שמרכז בקשות לפינוי אשפה, גזם, מחזור ופסולת גושית ומספק לצוות האיסוף את כל הפרטים מראש.',
  },
  {
    name: 'מתי משתמשים בטופס פינוי אשפה',
    id: '#garbage-when',
    description: 'המצבים שבהם כדאי לפתוח בקשה מסודרת: פסולת גושית, גזם, ערימות חריגות, פינוי לאחר שיפוץ או פינוי תקופתי לעסק.',
  },
  {
    name: 'סוגי פסולת שאפשר לפנות',
    id: '#garbage-waste-types',
    description: 'טבלת זרמי הפסולת הנפוצים - אורגנית, מחזור, גזם, פסולת גושית, אלקטרונית ומסוכנת - וההבדל ביניהם בתיאום האיסוף.',
  },
  {
    name: 'אילו שדות לכלול בטופס',
    id: '#garbage-fields',
    description: 'רשימת השדות החיוניים: שם מלא, כתובת לפינוי, סוג הפסולת, תאריך וחלון זמן מועדף, טלפון ופרטים נוספים.',
  },
  {
    name: 'איך בונים טופס פינוי אשפה ב-4 שלבים',
    id: '#garbage-how-to',
    description: 'מדריך שלב אחר שלב: העתקת התבנית, התאמת שדות והנחיות, הפצה בקישור או בהטמעה, וניהול הבקשות הנכנסות.',
  },
  {
    name: 'טופס דיגיטלי מול בקשה טלפונית',
    id: '#garbage-digital-vs-phone',
    description: 'השוואה בין איסוף בקשות בטלפון או במוקד 106 לבין טופס דיגיטלי מסודר עם תיעוד, מעקב והתראות אוטומטיות.',
  },
  {
    name: 'פינוי אשפה לפי סוג גוף',
    id: '#garbage-by-sector',
    description: 'התאמת הטופס לרשויות מקומיות, ועדי בתים, חברות ניהול נכסים ועסקים בלי לשנות את מבנה הבקשה.',
  },
  {
    name: 'שיטות עבודה מומלצות',
    id: '#garbage-best-practices',
    description: 'כללים מנוסים לאיסוף בקשות איכותיות: שדות חובה נכונים, לוגיקה מותנית לפי סוג פסולת ואישור אוטומטי למבקש.',
  },
  {
    name: 'טעויות נפוצות שכדאי להימנע מהן',
    id: '#garbage-mistakes',
    description: 'הטעויות שגורמות לאיסוף כושל: כתובת חסרה, חוסר פירוט על סוג הפסולת, ללא מועד מועדף וללא דרך ליצירת קשר.',
  },
  {
    name: 'למה לבנות את הטופס ב-Formy',
    id: '#garbage-why-formy',
    description: 'התראות מייל, לוגיקה מותנית ואיסוף תמונות בהעלאת קבצים (ממסלול לייט), עם קישורים לפתרונות הטפסים הדיגיטליים ולתבנית תחזוקת ציוד.',
  },
]

const productReturnQuickFacts = [
  { label: 'למי זה מתאים', value: 'חנויות אונליין, מותגים, רשתות קמעונאיות וצוותי שירות' },
  { label: 'מתי משתמשים', value: 'בקשת החזרה, החלפה או החזר כספי על מוצר' },
  { label: 'מה אוספים', value: 'פרטי הזמנה, מוצר, סיבת החזרה, מצב המוצר ואופן ההחזר' },
  { label: 'למה זה חשוב', value: 'תהליך החזרות מסודר מגדיל אמון ומפחית פניות חוזרות' },
]

const productReturnJumpLinks = [
  { label: 'מה זה טופס החזרה והחלפה', href: '#product-return-what-is' },
  { label: 'מתי משתמשים בטופס', href: '#product-return-when' },
  { label: 'נתוני החזרות באיקומרס', href: '#product-return-stats' },
  { label: 'אילו שדות לכלול', href: '#product-return-fields' },
  { label: 'סוגי החזרות והחלפות', href: '#product-return-types' },
  { label: 'זכות ההחזרה בחוק הישראלי', href: '#product-return-law' },
  { label: 'איך בונים טופס ב-4 שלבים', href: '#product-return-how-to' },
  { label: 'טופס דיגיטלי מול ערוצים אחרים', href: '#product-return-vs-channels' },
  { label: 'טעויות נפוצות שכדאי להימנע מהן', href: '#product-return-mistakes' },
  { label: 'תבניות קשורות', href: '#product-return-why-formy' },
]

const productReturnPageSections = [
  {
    name: 'מה זה טופס החזרה והחלפה של מוצר',
    id: '#product-return-what-is',
    description: 'הסבר על טופס דיגיטלי שמרכז בקשות להחזרת מוצר, החלפה או החזר כספי ומספק לצוות השירות את כל פרטי ההזמנה והמוצר מראש.',
  },
  {
    name: 'מתי משתמשים בטופס החזרה והחלפה',
    id: '#product-return-when',
    description: 'המצבים שבהם לקוח פותח בקשה מסודרת: מוצר פגום, מידה או דגם שגוי, מוצר שלא תאם לתיאור או חרטה תוך תקופת ההחזרה.',
  },
  {
    name: 'נתוני החזרות באיקומרס שכדאי להכיר',
    id: '#product-return-stats',
    description: 'נתוני שוק על שיעורי ההחזרות בקנייה אונליין, סיבות ההחזרה הנפוצות והשפעת מדיניות החזרות ברורה על המרה ונאמנות.',
  },
  {
    name: 'אילו שדות לכלול בטופס החזרה',
    id: '#product-return-fields',
    description: 'רשימת השדות החיוניים: פרטי לקוח, מספר הזמנה, שם המוצר ומקט, סיבת ההחזרה, מצב המוצר, אופן ההחזר וצירוף תמונה.',
  },
  {
    name: 'סוגי החזרות והחלפות',
    id: '#product-return-types',
    description: 'ההבדל בין החזרה לזיכוי כספי, החלפה במוצר אחר, החלפת מידה או דגם ותיקון במסגרת אחריות - וכיצד מתאימים את הטופס לכל מקרה.',
  },
  {
    name: 'זכות ההחזרה לפי החוק הישראלי',
    id: '#product-return-law',
    description: 'סקירה כללית של תקנות הגנת הצרכן בנושא ביטול עסקה והחזרת מוצר, כולל מסגרות הזמן והזכויות - לצד הבהרה שאין מדובר בייעוץ משפטי.',
  },
  {
    name: 'איך בונים טופס החזרה ב-4 שלבים',
    id: '#product-return-how-to',
    description: 'מדריך שלב אחר שלב: העתקת התבנית, התאמת שדות ולוגיקה מותנית, הפצה בקישור או בהטמעה, וניהול הבקשות הנכנסות.',
  },
  {
    name: 'טופס דיגיטלי מול אימייל וטלפון',
    id: '#product-return-vs-channels',
    description: 'השוואה בין קליטת בקשות החזרה במייל, וואטסאפ או טלפון לבין טופס דיגיטלי מסודר עם תיעוד, מעקב והתראות אוטומטיות.',
  },
  {
    name: 'טעויות נפוצות שכדאי להימנע מהן',
    id: '#product-return-mistakes',
    description: 'הטעויות שגורמות לתהליך החזרה כושל: היעדר מספר הזמנה, חוסר פירוט על סיבת ההחזרה, ללא צילום המוצר וללא דרך ליצירת קשר.',
  },
  {
    name: 'תבניות קשורות',
    id: '#product-return-why-formy',
    description: 'קישורים לטפסי שירות לקוחות, לטופס רישום אחריות למוצר, לטפסי חנויות וקמעונאות, לטפסי ביטול ולטפסי בקשה.',
  },
]

const charitableSurveyPageSections = [
  {
    name: 'מה זה סקר הערכת תוכנית',
    id: '#program-eval-what-is',
    description: 'הסבר על כלי מדידה והערכה שאוסף משוב שיטתי על הערך, האיכות והתוצאות של תוכנית חברתית, קהילתית או חינוכית.',
  },
  {
    name: 'מתי ולמה לשלוח את הסקר',
    id: '#program-eval-when',
    description: 'התזמון הנכון לשליחת סקר הערכה - בסיום מחזור פעילות, לפני ואחרי למדידת שינוי, או באמצע התקופה לתיקון כיוון.',
  },
  {
    name: 'מה למדוד: תפוקות, תוצאות והשפעה',
    id: '#program-eval-what-to-measure',
    description: 'ההבחנה בין תפוקות (Outputs), תוצאות (Outcomes) והשפעה (Impact) במודל לוגי, ומודל קירקפטריק לארבע רמות הערכה.',
  },
  {
    name: 'אילו שאלות לכלול בסקר',
    id: '#program-eval-questions',
    description: 'תמהיל מומלץ של שאלות: סולם דירוג וליקרט, שאלת NPS, שאלות תוצאה, שאלות פתוחות ושאלות דמוגרפיה קצרות.',
  },
  {
    name: 'איך בונים סקר הערכת תוכנית ב-4 שלבים',
    id: '#program-eval-how-to-create',
    description: 'מדריך שלב אחר שלב: הגדרת מטרת הערכה, התאמת התבנית, הפצה בקישור או בהטמעה, וניתוח ודיווח של התשובות.',
  },
  {
    name: 'איך מגדילים את שיעור ההיענות',
    id: '#program-eval-response-rate',
    description: 'כללים מנוסים להעלאת שיעור ההיענות: שאלון קצר, תזמון נכון, מילוי אנונימי, נוחות במובייל ותזכורת עדינה.',
  },
  {
    name: 'הערכה לפי סוג ארגון',
    id: '#program-eval-by-org',
    description: 'התאמת הסקר לעמותות, מוסדות חינוך, תוכניות מנטורינג, יוזמות התנדבות ומרכזים קהילתיים בלי לשנות את המבנה.',
  },
  {
    name: 'סקר דיגיטלי מול נייר',
    id: '#program-eval-digital-vs-paper',
    description: 'השוואה בין סקר נייר לסקר דיגיטלי באיסוף וניתוח, שיעור היענות, אנונימיות, נגישות מובייל ודיווח לתורמים.',
  },
  {
    name: 'מהמשוב לדיווח השפעה',
    id: '#program-eval-reporting',
    description: 'איך הופכים תשובות לדיווח השפעה שמשלב מספר, מגמה וסיפור, ומחזק אמון של תורמים, קרנות וועדות היגוי.',
  },
  {
    name: 'למה לבנות את הסקר ב-Formy',
    id: '#program-eval-why-formy',
    description: 'תמיכה ב-RTL, מילוי אנונימי במובייל וחיבור להתראות ולאוטומציות.',
  },
]
const discSurveySeoKeywords = [
  'שאלון DISC',
  'שאלון DISC בעברית',
  'מבחן DISC',
  'מבחן DISC בעברית',
  'אבחון DISC',
  'מודל DISC',
  'תבנית שאלון DISC',
  'שאלון DISC חינם',
  'שאלון DISC אונליין',
  'שאלון DISC לגיוס',
  'שאלון DISC לצוות',
  'שאלון DISC למנהלים',
  'סגנונות התנהגות DISC',
  'דומיננטיות השפעה יציבות קפדנות',
  'מבחן סגנון אישי לעבודה',
  'שאלון אבחון התנהגות',
  'DISC משאבי אנוש',
  'שאלון DISC לסדנה',
  'שאלון DISC מול MBTI',
  'מבחן אישיות לעבודה בעברית',
]
const discSurveyQuickFacts = [
  {
    label: 'למי זה מתאים',
    value: 'צוותי משאבי אנוש, מגייסים, מנהלים, יועצים ארגוניים, מאמנים ומחלקות למידה ופיתוח שרוצים להפעיל שאלון DISC בעברית.',
  },
  {
    label: 'מתי משתמשים',
    value: 'בגיוס וקליטה, בבניית צוותים, בפיתוח מנהלים, בסדנאות תקשורת ובתהליכי ליווי ואימון.',
  },
  {
    label: 'מה מאבחנים',
    value: 'ארבעה סגנונות התנהגות - דומיננטיות, השפעה, יציבות וקפדנות - והשילוב ביניהם בסגנון עבודה ותקשורת.',
  },
  {
    label: 'איך להשתמש נכון',
    value: 'ככלי לשיחה, למודעות עצמית ולשיפור שיתוף פעולה - ולא כמסנן יחיד בקבלת החלטות גיוס או קידום.',
  },
]
const discSurveyJumpLinks = [
  { label: 'מה זה שאלון DISC', href: '#disc-what-is' },
  { label: 'ארבעת הסגנונות', href: '#disc-four-styles' },
  { label: 'מתי משתמשים', href: '#disc-when-to-use' },
  { label: 'אילו שדות לכלול', href: '#disc-fields' },
  { label: 'איך יוצרים', href: '#disc-how-to-create' },
  { label: 'DISC מול MBTI', href: '#disc-vs-other' },
  { label: 'לפי תחום', href: '#disc-by-sector' },
  { label: 'תוקף ומהימנות', href: '#disc-validity' },
  { label: 'טעויות נפוצות', href: '#disc-mistakes' },
  { label: 'למה לבנות ב-Formy', href: '#disc-why-formy' },
]
const discSurveyPageSections = [
  {
    name: 'מה זה שאלון DISC',
    id: '#disc-what-is',
    description: 'הסבר על מודל DISC, מקורותיו ההיסטוריים והמשמעות של ארבעת הסגנונות שמרכיבים את סגנון ההתנהגות והתקשורת.',
  },
  {
    name: 'ארבעת סגנונות ה-DISC',
    id: '#disc-four-styles',
    description: 'פירוט הסגנונות דומיננטיות, השפעה, יציבות וקפדנות לפי שני צירים - קצב ומיקוד - והשילובים הנפוצים ביניהם.',
  },
  {
    name: 'מתי ולמה כדאי להשתמש בשאלון DISC',
    id: '#disc-when-to-use',
    description: 'שימושים מומלצים - גיוס, קליטה, בניית צוותים, פיתוח מנהלים, סדנאות תקשורת ותהליכי ליווי ואימון.',
  },
  {
    name: 'אילו שדות חשוב לכלול בשאלון',
    id: '#disc-fields',
    description: 'רשימת השדות והשאלות המומלצים לשאלון DISC אפקטיבי, כולל שימוש בלוגיקה מותנית להתאמת מסלול לפי תשובות.',
  },
  {
    name: 'איך יוצרים שאלון DISC דיגיטלי',
    id: '#disc-how-to-create',
    description: 'מדריך שלב אחר שלב להעתקת התבנית, התאמת השאלות והמיתוג, שיתוף הקישור וניתוח התשובות.',
  },
  {
    name: 'DISC מול MBTI וכלי אבחון אחרים',
    id: '#disc-vs-other',
    description: 'השוואה בין DISC ל-MBTI - מה כל מודל מודד, מתי כל אחד מתאים יותר וההבדלים המעשיים ביניהם.',
  },
  {
    name: 'שאלון DISC לפי תחום',
    id: '#disc-by-sector',
    description: 'התאמת השאלון לגיוס ומשאבי אנוש, לפיתוח מנהלים, לבניית צוותים ולסדנאות תקשורת ולמידה.',
  },
  {
    name: 'תוקף, מהימנות ושימוש אחראי',
    id: '#disc-validity',
    description: 'גבולות הכלי - מהימנות גבוהה לאורך זמן אך ללא חיזוי ביצועים בתפקיד, ולמה להשתמש בו ככלי לשיחה ולמודעות.',
  },
  {
    name: 'טעויות נפוצות שכדאי להימנע מהן',
    id: '#disc-mistakes',
    description: 'מה להימנע ממנו - תווית קבועה, החלטות גיוס על סמך הסגנון בלבד, שאלון ארוך מדי וחוסר שקיפות.',
  },
  {
    name: 'למה לבנות את שאלון ה-DISC ב-Formy',
    id: '#disc-why-formy',
    description: 'שכפול התבנית בעברית מלאה עם RTL, התאמת שאלות ומיתוג, לוגיקה מותנית, ניתוח תשובות והעלאת קבצים.',
  },
]
const parentTeacherQuickFacts = [
  {
    label: 'למי זה מתאים',
    value: 'בתי ספר, מחנכות ומחנכים, מורים מקצועיים, יועצות, רכזי שכבה וצוותי מזכירות שמתאמים פגישות עם הורים.',
  },
  {
    label: 'מתי משתמשים',
    value: 'בימי הורים ושיחות אישיות, בסוף סמסטר וחלוקת תעודות, בשיחת מעקב יזומה או בפנייה ביוזמת ההורה.',
  },
  {
    label: 'מה אוספים',
    value: 'פרטי הורה ותלמיד, שם המורה או המקצוע, נושא השיחה, אופן הפגישה ומועד מועדף וחלופי - הכול במקום אחד.',
  },
  {
    label: 'למה זה חשוב',
    value: 'תיאום מסודר מוריד חסם להורים, מקטין אי-הגעה, ומחזק תקשורת רציפה ומכבדת בין הבית לבית הספר.',
  },
]
const parentTeacherJumpLinks = [
  { label: 'מה זה טופס בקשת פגישה', href: '#ptc-what-is' },
  { label: 'מתי שולחים בקשה', href: '#ptc-when' },
  { label: 'אילו שדות לכלול', href: '#ptc-fields' },
  { label: 'איך בונים ב-4 שלבים', href: '#ptc-how-to' },
  { label: 'חלונות זמן ומשך פגישה', href: '#ptc-scheduling' },
  { label: 'התאמה לפי שלב חינוכי', href: '#ptc-by-stage' },
  { label: 'דיגיטלי מול טלפון ופתקים', href: '#ptc-vs-tools' },
  { label: 'איך מפיקים ערך מהפגישה', href: '#ptc-prepare' },
  { label: 'טעויות נפוצות', href: '#ptc-mistakes' },
  { label: 'למה לבנות ב-Formy', href: '#ptc-why-formy' },
]
const parentTeacherPageSections = [
  {
    name: 'מה זה טופס בקשת פגישת הורים-מורים',
    id: '#ptc-what-is',
    description: 'הסבר על טופס דיגיטלי שבו הורה מבקש שיחה עם איש צוות חינוכי ומציין נושא, אופן הפגישה, מועד ופרטי קשר.',
  },
  {
    name: 'מתי כדאי לשלוח בקשה לפגישה',
    id: '#ptc-when',
    description: 'חלונות הזמן הטבעיים לשיחת הורים: ימי הורים, סוף סמסטר וחלוקת תעודות, שיחת מעקב או פנייה ביוזמת ההורה.',
  },
  {
    name: 'אילו שדות כדאי לכלול בטופס',
    id: '#ptc-fields',
    description: 'רשימת השדות המומלצים: פרטי הורה ותלמיד, שם המורה או המקצוע, נושא הפגישה, אופן המפגש ומועד מועדף וחלופי.',
  },
  {
    name: 'איך בונים את הטופס ב-4 שלבים',
    id: '#ptc-how-to',
    description: 'מדריך שלב אחר שלב: העתקת התבנית, הגדרת שדות ומועדים, שיתוף בקישור או בהטמעה, ותיאום עם אישור להורה במייל (ממסלול לייט).',
  },
  {
    name: 'חלונות זמן, משך פגישה ותיאום יעיל',
    id: '#ptc-scheduling',
    description: 'כללי אצבע למשך שיחה, שיחה ממוקדת, הפסקות ביום הורים ומועד גיבוי - לתיאום חלק בלי המתנות מיותרות.',
  },
  {
    name: 'התאמה לפי שלב חינוכי',
    id: '#ptc-by-stage',
    description: 'איך מתאימים את הטופס ליסודי, לחטיבת ביניים ולתיכון, כולל שילוב התלמיד בשיחה בהובלת תלמיד.',
  },
  {
    name: 'טופס דיגיטלי מול טלפונים, הודעות ופתקים',
    id: '#ptc-vs-tools',
    description: 'השוואה בין איסוף בקשות בטלפון, בוואטסאפ או בפתקים לבין טופס דיגיטלי מסודר עם תיעוד ומעקב.',
  },
  {
    name: 'איך מפיקים מהפגישה ערך מרבי',
    id: '#ptc-prepare',
    description: 'עקרונות לשיחה אפקטיבית ומכבדת: פתיחה בחיובי, הסתמכות על נתונים, צעדים מעשיים, הקשבה להורה וסגירת מעגל.',
  },
  {
    name: 'טעויות נפוצות שכדאי להימנע מהן',
    id: '#ptc-mistakes',
    description: 'הטעויות שפוגעות בתיאום ובשיחה: בקשה בלי נושא, חוסר מועד חלופי, טופס לא מותאם לנייד והיעדר אישור ותזכורת.',
  },
  {
    name: 'למה כדאי לבנות את הטופס ב-Formy',
    id: '#ptc-why-formy',
    description: 'שיתוף בקישור או הטמעה באתר בית הספר, לוגיקה מותנית לפי סוג הפגישה וחיבור להתראות.',
  },
]
const fieldTripQuickFacts = [
  {
    label: 'למי זה מתאים',
    value: 'בתי ספר, גנים, קייטנות, תנועות נוער ומסגרות חינוך שמוציאות תלמידים לטיולים, ימי סיור ופעילויות חוץ.',
  },
  {
    label: 'מתי משתמשים',
    value: 'לפני כל יציאה מאורגנת - שבוע עד שבועיים לפני הטיול, עם יעד להחזרת האישורים 3-5 ימים מראש.',
  },
  {
    label: 'מה אוספים',
    value: 'אישור השתתפות, פרטי תלמיד והורה, שני אנשי קשר לחירום, מידע רפואי והצהרת בריאות, הסכמות וחתימת הורה.',
  },
  {
    label: 'למה זה חשוב',
    value: 'בלי אישור חתום תלמיד אינו יוצא לטיול; טופס מסודר מגן על התלמיד, על הצוות ועל המוסד.',
  },
]
const fieldTripJumpLinks = [
  { label: 'מה יש בתבנית, ולמי היא מתאימה', href: '#field-trip-what-is' },
  { label: 'מה חוזרי המנכ"ל קובעים', href: '#field-trip-required' },
  { label: 'מה בטופס, ומה כדאי להוסיף', href: '#field-trip-fields' },
  { label: 'המידע הרפואי', href: '#field-trip-medical' },
  { label: 'איך שולחים ועוקבים מי אישר', href: '#field-trip-tracking' },
  { label: 'חתימת ההורה: מה היא אומרת ומה לא', href: '#field-trip-signature' },
  { label: 'פרטיות ושמירת המידע', href: '#field-trip-privacy' },
]
const fieldTripPageSections = [
  {
    name: 'מה זה טופס אישור הורים לטיול ולמה הוא חשוב',
    id: '#field-trip-what-is',
    description: 'הסבר על המסמך שבו הורה מאשר השתתפות בטיול, חושף מידע רפואי ומסמיך את הצוות לפעול בחירום.',
  },
  {
    name: 'מתי שולחים ואוספים את האישורים',
    id: '#field-trip-when',
    description: 'לוח הזמנים המומלץ: שליחה שבוע-שבועיים לפני הטיול ויעד להחזרת אישורים 3-5 ימים מראש.',
  },
  {
    name: 'מה נדרש לפי נוהל הטיולים של משרד החינוך',
    id: '#field-trip-required',
    description: 'אישור הורים בכתב, הצהרת בריאות ופרטי קשר זמינים, והסמכה לטיפול רפואי בחירום בהתאם לנהלים.',
  },
  {
    name: 'אילו שדות כדאי לכלול בטופס',
    id: '#field-trip-fields',
    description: 'רשימת השדות: תלמיד וכיתה, בית ספר, יעד ותאריך, הורה, שני אנשי קשר, מידע רפואי, הסכמות וחתימה.',
  },
  {
    name: 'מידע רפואי והצהרת בריאות',
    id: '#field-trip-medical',
    description: 'אלרגיות, מחלות כרוניות, תרופות ומינון, סימון בריא וללא מגבלות, והסמכה לטיפול רפואי בחירום.',
  },
  {
    name: 'הסכמת רחצה, צילום ופרסום',
    id: '#field-trip-consents',
    description: 'הסכמות ייעודיות לרחצה מאורגנת ולצילום ולפרסום תמונות, עם ניסוח ברור שמצמצם אי-הבנות.',
  },
  {
    name: 'איך בונים את הטופס ב-4 שלבים',
    id: '#field-trip-how-to',
    description: 'שכפול התבנית, הגדרת שדות ושדות חובה, שיתוף בקישור או בהטמעה, ואיסוף אישורים עם מעקב ותזכורת.',
  },
  {
    name: 'איסוף אישורים וחתימה דיגיטלית',
    id: '#field-trip-tracking',
    description: 'קישור משותף מול שליחה מרוכזת, תזכורות, מכסת המסמכים החתומים וייצוא.',
  },
  {
    name: 'חתימת הורה דיגיטלית על אישור הטיול',
    id: '#field-trip-signature',
    description: 'חתימה אלקטרונית רגילה, מה נשמר איתה, וסעיף 2(א) לחוק חתימה אלקטרונית.',
  },
  {
    name: 'נגישות, פרטיות ואבטחת מידע',
    id: '#field-trip-accessibility',
    description: 'הגשה נגישה מהנייד מול פתק מודפס, והגנה על מידע רפואי רגיש בהגבלת גישה ובארכיון מאובטח.',
  },
  {
    name: 'למה כדאי לבנות את הטופס ב-Formy',
    id: '#field-trip-why-formy',
    description: 'שכפול תבנית בעברית מלאה עם RTL, התאמת שדות ומיתוג, חתימה דיגיטלית, התראות ו-PDF, וקישור לערכת טפסי בית הספר.',
  },
]
const firearmsHealthQuickFacts = [
  {
    label: 'למי זה מתאים',
    value: 'מבקשי רישיון כלי ירייה פרטי (בקשה חדשה או חידוש), וכן מטווחים, חברות אבטחה ומעסיקים שמתעדים הצהרות בריאות וכשירות.',
  },
  {
    label: 'מתי משתמשים',
    value: 'בשלב הצירוף של הצהרת הבריאות לבקשה לרישיון — לארגון פרטי המבקש, ההצהרה העצמית, ההסכמה וחלק הרופא במקום אחד.',
  },
  {
    label: 'מי חותם',
    value: 'שני צדדים: המבקש על ההצהרה העצמית וההסכמה, ורופא המשפחה בקופת החולים על קביעת הכשירות הרפואית — אישור הניתן במסגרת סל הבריאות הבסיסי.',
  },
  {
    label: 'למה זה חשוב',
    value: 'בלי חתימת רופא ההצהרה אינה שלמה; פרטים שאינם תואמים לבקשה ולתעודה המזהה מעכבים את הטיפול.',
  },
  {
    label: 'מקור רשמי',
    value: 'ההצהרה מצורפת לבקשה שמוגשת למשרד לביטחון לאומי דרך אגף רישוי כלי ירייה; הנהלים מתעדכנים מעת לעת.',
  },
]
const firearmsHealthJumpLinks = [
  { label: 'מה זה הטופס', href: '#firearms-hd-overview' },
  { label: 'מי ממלא וחותם', href: '#firearms-hd-who' },
  { label: 'מה כולל', href: '#firearms-hd-contents' },
  { label: 'שלבי התהליך', href: '#firearms-hd-process' },
  { label: 'עלות וחתימת רופא', href: '#firearms-hd-cost' },
  { label: 'מול הצהרה רגילה', href: '#firearms-hd-vs-regular' },
  { label: 'חידוש רישיון', href: '#firearms-hd-renewal' },
  { label: 'שימוש ארגוני', href: '#firearms-hd-org' },
  { label: 'טעויות נפוצות', href: '#firearms-hd-mistakes' },
  { label: 'למה ב-Formy', href: '#firearms-hd-formy' },
]
const firearmsHealthPageSections = [
  {
    name: 'מה זה טופס הצהרת בריאות לנשק',
    id: '#firearms-hd-overview',
    description: 'מסמך רפואי שמצורף לבקשה לרישיון כלי ירייה פרטי ומוודא שאין מניעה רפואית או נפשית להחזקת נשק.',
  },
  {
    name: 'מי ממלא וחותם על ההצהרה — המבקש והרופא',
    id: '#firearms-hd-who',
    description: 'המבקש ממלא הצהרה עצמית ונותן הסכמה למסירת מידע רפואי; הרופא בודק את התיק הרפואי, קובע וכותב.',
  },
  {
    name: 'מה כוללת הצהרת הבריאות',
    id: '#firearms-hd-contents',
    description: 'פרטי המבקש, סוג הבקשה, הצהרה עצמית, הסכמה למסירת מידע רפואי וחלק הרופא עם קביעה וחתימה.',
  },
  {
    name: 'איך משיגים את הצהרת הבריאות — שלב אחר שלב',
    id: '#firearms-hd-process',
    description: 'פתיחת בקשה והפניה, מילוי פרטי המבקש, פנייה לרופא המשפחה לחתימה, וצירוף עם שמירת PDF חתום.',
  },
  {
    name: 'כמה עולה ואיפה מקבלים את חתימת הרופא',
    id: '#firearms-hd-cost',
    description: 'את חתימת הרופא נותן רופא המשפחה בקופת החולים, והאישור נכלל בסל הבריאות הבסיסי; רופא אינו רשאי לחתום עבור בן משפחה מדרגה ראשונה.',
  },
  {
    name: 'במה היא שונה מהצהרת בריאות רגילה',
    id: '#firearms-hd-vs-regular',
    description: 'בניגוד להצהרה עצמית לחוג או לאירוע, הצהרת בריאות לנשק נדרשת בחתימת רופא ונבחנת על ידי הרשות.',
  },
  {
    name: 'הצהרת בריאות בחידוש רישיון כלי ירייה',
    id: '#firearms-hd-renewal',
    description: 'גם בחידוש בודקים את המשך העמידה בתנאים, ולעיתים נדרש לעדכן את הצהרת הבריאות ובדיקת הרקע.',
  },
  {
    name: 'שימוש ארגוני — מטווחים, אבטחה ומעסיקים',
    id: '#firearms-hd-org',
    description: 'איסוף הצהרות בריאות וכשירות בקישור אחד, עם חתימה דיגיטלית והפקת PDF לכל רשומה לתיעוד מסודר.',
  },
  {
    name: 'טעויות נפוצות שמעכבות את הבקשה',
    id: '#firearms-hd-mistakes',
    description: 'פרטים לא תואמים, הצהרה ללא חתימת רופא, היעדר הסכמה למסירת מידע רפואי ואי-שמירת עותק חתום.',
  },
  {
    name: 'למה לבנות את ההצהרה ב-Formy',
    id: '#firearms-hd-formy',
    description: 'שכפול תבנית בעברית מלאה עם RTL, חתימה דיגיטלית של המבקש ושל הרופא, והפקת PDF מסודר לכל הצהרה.',
  },
]
const ndaSeoKeywords = [
  'הסכם סודיות',
  'הסכם סודיות NDA',
  'NDA',
  'טופס NDA',
  'מסמך NDA',
  'הסכם סודיות לדוגמא',
  'הסכם NDA לדוגמא',
  'תבנית הסכם סודיות',
  'הסכם סודיות הדדי',
  'הסכם סודיות חד צדדי',
  'הסכם אי תחרות',
  'הסכם סודיות אונליין',
  'חתימה על הסכם סודיות',
  'הסכם סודיות בעברית',
  'הסכם שמירת סודיות',
  'הסכם סודיות להורדה',
  'הסכם סודיות word',
  'הסכם סודיות לעובד',
  'הסכם סודיות לפרילנסר',
  'הסכם סודיות למשקיע',
  'NDA לבניית אפליקציה',
]
const ndaQuickFacts = [
  {
    label: 'למי זה מתאים',
    value: 'חברות, סטארטאפים, יזמים, יועצים, סוכנויות ופרילנסרים שמשתפים מידע עסקי רגיש מול גורמים חיצוניים.',
  },
  {
    label: 'מתי משתמשים',
    value: 'לפני שיתוף מידע רגיש - בפגישה עם לקוח או שותף, בגיוס עובד או פרילנסר, בהצגת רעיון, בשיחת השקעה או בשיתוף פעולה.',
  },
  {
    label: 'מה כולל NDA',
    value: 'הגדרת מידע סודי, חובות הצדדים, החרגות, מטרת שימוש, תקופת סודיות, סעדים והפרה, ותחולה וסמכות שיפוט.',
  },
  {
    label: 'חד-צדדי או הדדי',
    value: 'חד-צדדי כשרק צד אחד חושף מידע; הדדי כששני הצדדים חושפים מידע ומתחייבים הדדית לשמור עליו.',
  },
]
const ndaJumpLinks = [
  { label: 'מה זה הסכם סודיות (NDA)', href: '#nda-what-is' },
  { label: 'מתי צריך NDA', href: '#nda-when-to-use' },
  { label: 'סוגי NDA לפי תרחיש', href: '#nda-use-cases' },
  { label: 'חד-צדדי מול הדדי', href: '#nda-one-way-vs-mutual' },
  { label: 'הסעיפים המרכזיים', href: '#nda-key-clauses' },
  { label: 'מה נחשב מידע סודי', href: '#nda-confidential-info' },
  { label: 'תקופת הסודיות', href: '#nda-duration' },
  { label: 'NDA מול אי-תחרות', href: '#nda-vs-noncompete' },
  { label: 'חתימה דיגיטלית', href: '#nda-digital-signature' },
  { label: 'להורדה מול דיגיטלי', href: '#nda-download-vs-digital' },
  { label: 'טעויות נפוצות', href: '#nda-mistakes' },
  { label: 'למה ב-Formy', href: '#nda-why-formy' },
]
const ndaPageSections = [
  {
    name: 'מה זה הסכם סודיות (NDA)',
    id: '#nda-what-is',
    description: 'הגדרה של הסכם סודיות / NDA - חוזה לשמירה על מידע סודי בין הצדדים, ושמותיו הנוספים: מסמך NDA, טופס NDA והסכם אי-גילוי.',
  },
  {
    name: 'מתי צריך הסכם סודיות',
    id: '#nda-when-to-use',
    description: 'המצבים שבהם חותמים על NDA לפני חשיפת מידע: לקוח או שותף, ספק, גיוס עובד או פרילנסר, הצגת רעיון, השקעה ושיתופי פעולה.',
  },
  {
    name: 'סוגי הסכמי סודיות לפי תרחיש',
    id: '#nda-use-cases',
    description: 'הניסוח המתאים לכל תרחיש: NDA לעובד, לפרילנסר וספק, למשקיע וגיוס הון, לסטארטאפ ופיתוח תוכנה, ובין חברות לפני שיתוף פעולה.',
  },
  {
    name: 'NDA חד-צדדי מול הדדי',
    id: '#nda-one-way-vs-mutual',
    description: 'ההבדל בין הסכם סודיות חד-צדדי שבו צד אחד חושף מידע לבין הסכם סודיות הדדי (Mutual NDA) שבו שני הצדדים חושפים מידע.',
  },
  {
    name: 'הסעיפים המרכזיים בהסכם סודיות',
    id: '#nda-key-clauses',
    description: 'רשימת בדיקה של סעיפי הליבה: הגדרת מידע סודי, חובות, החרגות, מטרה, תקופה, החזרה או השמדה, סעדים ותחולה משפטית.',
  },
  {
    name: 'מה נחשב מידע סודי ומה מוחרג',
    id: '#nda-confidential-info',
    description: 'דוגמאות למידע סודי ולמידע שמקובל להחריג - מידע שפורסם, שהיה ידוע מראש או שפותח באופן עצמאי.',
  },
  {
    name: 'תקופת הסודיות ותוקף ההסכם',
    id: '#nda-duration',
    description: 'כמה זמן חלה חובת הסודיות, מה קורה אחרי סיום ההתקשרות ומתי כדאי לקבוע סודיות לזמן בלתי מוגבל.',
  },
  {
    name: 'הסכם סודיות מול הסכם אי-תחרות',
    id: '#nda-vs-noncompete',
    description: 'ההבדל בין NDA שמגן על המידע לבין הסכם אי-תחרות שמגביל עבודה אצל מתחרה, ומגבלות האכיפה בישראל.',
  },
  {
    name: 'חתימה דיגיטלית על הסכם סודיות',
    id: '#nda-digital-signature',
    description: 'איך מחתימים על NDA אונליין בקישור אחד, חותמים מהנייד ומקבלים PDF חתום עם מועד השליחה לפי שעון השרת ומסלול ביקורת.',
  },
  {
    name: 'הסכם סודיות להורדה מול טופס דיגיטלי חתום',
    id: '#nda-download-vs-digital',
    description: 'ההבדל בין קובץ Word או PDF גנרי להורדה לבין תבנית דיגיטלית שממלאים, חותמים ומפיקים ממנה PDF חתום ומתועד בלי גרסאות כפולות.',
  },
  {
    name: 'טעויות נפוצות בהסכמי סודיות',
    id: '#nda-mistakes',
    description: 'הטעויות שכדאי להימנע מהן: הגדרה מעורפלת, היעדר תקופה או החרגות, ובעיקר שיתוף מידע לפני החתימה.',
  },
  {
    name: 'למה ליצור ולחתום על NDA ב-Formy',
    id: '#nda-why-formy',
    description: 'חתימה דיגיטלית והפקת PDF מסודר לכל בקשת NDA, עם קישורים להסכם עבודה ולטפסי גיוס.',
  },
]
// Quotas from the plan matrix: letterLitePlan sits with the termination letter's facts.
const employmentConfirmationQuickFacts = computed(() => [
  {
    label: 'מה זה',
    value: 'מכתב חתום מהמעסיק שמאשר העסקה: תפקיד, תאריך תחילה והיקף משרה, ולפי הצורך גם שכר ותאריך סיום.',
  },
  {
    label: 'למי מגישים',
    value: 'לבנק בבקשת משכנתא או הלוואה, לשגרירות בבקשת ויזה ולבעל דירה לפני חוזה שכירות. לתביעת דמי אבטלה, אישור המעסיק ניתן בטופס של הביטוח הלאומי: בל/1514, או עמודים 5 ו-6 בטופס התביעה.',
  },
  {
    label: 'מי חותם',
    value: 'מורשה החתימה מטעם המעסיק, על המסך. האישור החתום יורד כקובץ PDF.',
  },
  {
    label: 'בסיום העבודה',
    value: 'המעסיק חייב לתת אישור בכתב על תחילת יחסי העבודה ועל סיומם. מעסיק שלא נתן אותו עד תום 14 ימים מיום העבודה האחרון, או עד תום 7 ימים מדרישה בכתב, לפי המוקדם, צפוי לקנס (סעיף 8 לחוק הודעה מוקדמת לפיטורים ולהתפטרות).',
  },
  {
    label: 'מסלול',
    value: `כל אישור חתום נספר כמסמך חתום אחד: במסלול החינמי ${freePlan.value.signedLimit} בכל חודש קלנדרי, ובמסלול לייט ${letterLitePlan.value.signedLimit} בחודש${letterLitePlan.value.signedWindow === 'period' ? ` (במנוי שנתי, ${signedAllowance(letterLitePlan.value, 'yearly')} בשנה)` : ''}. חותמת חברה בשדה החתימה זמינה ממסלול לייט.`,
  },
])
const employmentConfirmationJumpLinks = [
  { label: 'מתי צריך', href: '#employment-confirmation-when-to-use' },
  { label: 'מה כותבים', href: '#employment-confirmation-what-to-include' },
  { label: 'נוסח לדוגמה', href: '#employment-confirmation-sample' },
  { label: 'דמי אבטלה', href: '#employment-confirmation-national-insurance' },
  { label: 'למשכנתא ולבנק', href: '#employment-confirmation-mortgage-bank' },
  { label: 'תלוש ואישור שכר', href: '#employment-confirmation-vs-payslip' },
  { label: 'מי שסיים לעבוד', href: '#employment-confirmation-active-vs-former' },
  { label: 'Word ו-PDF', href: '#employment-confirmation-word-pdf' },
  { label: 'למה Formy', href: '#employment-confirmation-why-formy' },
]
const employmentConfirmationPageSections = [
  {
    name: 'מתי צריך אישור העסקה',
    id: '#employment-confirmation-when-to-use',
    description: 'מי מבקש אישור העסקה (בנק, שגרירות או בעל דירה) ומה כל אחד מהם צריך בו.',
  },
  {
    name: 'מה כותבים באישור העסקה',
    id: '#employment-confirmation-what-to-include',
    description: 'פרטי המעסיק והעובד, תפקיד, תאריכים, היקף משרה ושכר לפי הצורך, וחותמת חברה בשדה חתימה מסוג "חתימה וחותמת", ממסלול לייט.',
  },
  {
    name: 'נוסח אישור העסקה לדוגמה',
    id: '#employment-confirmation-sample',
    description: 'נוסח אישור העסקה מלא לדוגמה שאפשר להעתיק, להתאים ולמלא בתבנית.',
  },
  {
    name: 'אישור המעסיק לדמי אבטלה: טופס של הביטוח הלאומי',
    id: '#employment-confirmation-national-insurance',
    description: 'מתי הביטוח הלאומי מבקש אישור מהמעסיק בתביעת דמי אבטלה, ובאיזה טופס: בל/1514 או עמודים 5 ו-6 בטופס התביעה, בל/1500.',
  },
  {
    name: 'אישור העסקה למשכנתא ולבנק',
    id: '#employment-confirmation-mortgage-bank',
    description: 'מה בנקים מבקשים לרוב באישור העסקה לבקשת משכנתא או הלוואה.',
  },
  {
    name: 'אישור העסקה, תלוש שכר ואישור שכר',
    id: '#employment-confirmation-vs-payslip',
    description: 'ההבדל בין אישור העסקה, תלוש שכר ואישור שכר.',
  },
  {
    name: 'אישור לעובד מועסק ולעובד שסיים',
    id: '#employment-confirmation-active-vs-former',
    description: 'אישור לעובד פעיל ולמי שסיים, וחובת המעסיק לפי סעיף 8 לחוק הודעה מוקדמת לפיטורים ולהתפטרות.',
  },
  {
    name: 'אישור העסקה ב-Word או ב-PDF',
    id: '#employment-confirmation-word-pdf',
    description: 'מה ההבדל בין קובץ Word לעריכה לבין אישור חתום שיורד כ-PDF.',
  },
  {
    name: 'למה להפיק אישור העסקה ב-Formy',
    id: '#employment-confirmation-why-formy',
    description: 'נוסח אחיד, חתימה על המסך ו-PDF, וכמה אישורים חתומים כלולים בכל מסלול.',
  },
]

// The quick facts and section navigation below, with the page override's
// quick_facts and page_sections in them (template-page-override.js). An owned
// template's are the override's alone.
const enhancedTemplateConfig = computed(() => {
  if (!templatePageRuntime) return baseEnhancedTemplateConfig.value
  return isOwnedTemplate.value
    ? templatePageRuntime.ownedEnhancedConfig(templatePageOverride.value, { name: ownedBlockName.value })
    : templatePageRuntime.applyEnhancedConfigOverride(baseEnhancedTemplateConfig.value, templatePageOverride.value)
})

const baseEnhancedTemplateConfig = computed(() => {
  if (isForm101Template.value) {
    return {
      title: 'טופס 101 בקצרה',
      ariaId: 'form-101-quick-facts-title',
      jumpLabel: 'טופס 101 - ניווט מהיר',
      facts: form101QuickFacts,
      jumpLinks: form101JumpLinks,
      pageSections: form101PageSections,
    }
  }
  if (isNdaTemplate.value) {
    return {
      title: 'הסכם סודיות (NDA) בקצרה',
      ariaId: 'nda-quick-facts-title',
      jumpLabel: 'הסכם סודיות (NDA) - ניווט מהיר',
      facts: ndaQuickFacts,
      jumpLinks: ndaJumpLinks,
      pageSections: ndaPageSections,
    }
  }
  if (isForm119Template.value) {
    return {
      title: 'טופס 119 בקצרה',
      ariaId: 'form-119-quick-facts-title',
      jumpLabel: 'טופס 119 - ניווט מהיר',
      facts: form119QuickFacts,
      jumpLinks: form119JumpLinks,
      pageSections: form119PageSections,
    }
  }
  if (isForm116Template.value) {
    return {
      title: 'טופס 116 בקצרה',
      ariaId: 'form-116-quick-facts-title',
      jumpLabel: 'טופס 116 - ניווט מהיר',
      facts: form116QuickFacts,
      jumpLinks: form116JumpLinks,
      pageSections: form116PageSections,
    }
  }
  if (isForm1345Template.value) {
    return {
      title: 'טופס 1345 בקצרה',
      ariaId: 'form-1345-quick-facts-title',
      jumpLabel: 'טופס 1345 - ניווט מהיר',
      facts: form1345QuickFacts,
      jumpLinks: form1345JumpLinks,
      pageSections: form1345PageSections,
    }
  }
  if (isForm1346Template.value) {
    return {
      title: 'טופס 1346 בקצרה',
      ariaId: 'form-1346-quick-facts-title',
      jumpLabel: 'טופס 1346 - ניווט מהיר',
      facts: form1346QuickFacts,
      jumpLinks: form1346JumpLinks,
      pageSections: form1346PageSections,
    }
  }
  if (isForm250Template.value) {
    return {
      title: 'טופס בל/250 בקצרה',
      ariaId: 'form-250-quick-facts-title',
      jumpLabel: 'טופס בל/250 - ניווט מהיר',
      facts: form250QuickFacts,
      jumpLinks: form250JumpLinks,
      pageSections: form250PageSections,
    }
  }
  if (isForm5329Template.value) {
    return {
      title: 'טופס 5329 בקצרה',
      ariaId: 'form-5329-quick-facts-title',
      jumpLabel: 'טופס 5329 - ניווט מהיר',
      facts: form5329QuickFacts,
      jumpLinks: form5329JumpLinks,
      pageSections: form5329PageSections,
    }
  }
  if (isWorkLogTemplate.value) {
    return {
      title: 'טופס יומן עבודה בקצרה',
      ariaId: 'work-log-quick-facts-title',
      jumpLabel: 'טופס יומן עבודה - ניווט מהיר',
      facts: workLogQuickFacts,
      jumpLinks: workLogJumpLinks,
      pageSections: workLogPageSections,
    }
  }
  if (isEmploymentAgreementTemplate.value) {
    return {
      title: 'הסכם עבודה אישי בקצרה',
      ariaId: 'employment-agreement-quick-facts-title',
      jumpLabel: 'הסכם עבודה אישי - ניווט מהיר',
      facts: employmentAgreementQuickFacts,
      jumpLinks: employmentAgreementJumpLinks,
      pageSections: employmentAgreementPageSections,
    }
  }
  if (isEmploymentConfirmationTemplate.value) {
    return {
      title: 'אישור העסקה בקצרה',
      ariaId: 'employment-confirmation-quick-facts-title',
      jumpLabel: 'אישור העסקה - ניווט מהיר',
      facts: employmentConfirmationQuickFacts.value,
      jumpLinks: employmentConfirmationJumpLinks,
      pageSections: employmentConfirmationPageSections,
    }
  }
  if (isTerminationLetterTemplate.value) {
    return {
      title: 'מכתב סיום העסקה בקצרה',
      ariaId: 'termination-letter-quick-facts-title',
      jumpLabel: 'מכתב סיום העסקה - ניווט מהיר',
      facts: terminationLetterQuickFacts.value,
      jumpLinks: terminationLetterJumpLinks,
      pageSections: terminationLetterPageSections,
    }
  }
  if (isEmployeeOnboardingTemplate.value) {
    return {
      title: 'טופס קליטת עובד חדש בקצרה',
      ariaId: 'employee-onboarding-quick-facts-title',
      jumpLabel: 'טופס קליטת עובד חדש - ניווט מהיר',
      facts: employeeOnboardingQuickFacts,
      jumpLinks: employeeOnboardingJumpLinks,
      pageSections: employeeOnboardingPageSections,
    }
  }
  if (isRentalAgreementTemplate.value) {
    return {
      title: 'חוזה שכירות בקצרה',
      ariaId: 'rental-agreement-quick-facts-title',
      jumpLabel: 'חוזה שכירות - ניווט מהיר',
      facts: rentalAgreementQuickFacts,
      jumpLinks: rentalAgreementJumpLinks,
      pageSections: rentalAgreementPageSections,
    }
  }
  if (isResidentsMeetingTemplate.value) {
    return {
      title: 'פרוטוקול אסיפת דיירים בקצרה',
      ariaId: 'residents-meeting-quick-facts-title',
      jumpLabel: 'פרוטוקול אסיפת דיירים - ניווט מהיר',
      facts: residentsMeetingQuickFacts,
      jumpLinks: residentsMeetingJumpLinks,
      pageSections: residentsMeetingPageSections,
    }
  }
  if (isPriceQuoteTemplate.value) {
    return {
      title: 'הצעת מחיר בקצרה',
      ariaId: 'price-quote-quick-facts-title',
      jumpLabel: 'הצעת מחיר - ניווט מהיר',
      facts: priceQuoteQuickFacts,
      jumpLinks: priceQuoteJumpLinks,
      pageSections: priceQuotePageSections,
    }
  }
  if (isBuildingCommitteeReceiptTemplate.value) {
    return {
      title: 'קבלת ועד בית בקצרה',
      ariaId: 'building-committee-receipt-quick-facts-title',
      jumpLabel: 'קבלת ועד בית - ניווט מהיר',
      facts: buildingCommitteeReceiptQuickFacts,
      jumpLinks: buildingCommitteeReceiptJumpLinks,
      pageSections: buildingCommitteeReceiptPageSections,
    }
  }
  if (isCommitteeElectionTemplate.value) {
    return {
      title: 'פרוטוקול בחירת ועד בית בקצרה',
      ariaId: 'committee-election-quick-facts-title',
      jumpLabel: 'פרוטוקול בחירת ועד בית - ניווט מהיר',
      facts: committeeElectionQuickFacts,
      jumpLinks: committeeElectionJumpLinks,
      pageSections: committeeElectionPageSections,
    }
  }
  if (isCarSaleAgreementTemplate.value) {
    return {
      title: 'זיכרון דברים למכירת רכב בקצרה',
      ariaId: 'car-sale-agreement-quick-facts-title',
      jumpLabel: 'זיכרון דברים למכירת רכב - ניווט מהיר',
      facts: carSaleAgreementQuickFacts,
      jumpLinks: carSaleAgreementJumpLinks,
      pageSections: carSaleAgreementPageSections,
    }
  }
  if (isFirearmsHealthDeclarationTemplate.value) {
    return {
      title: 'הצהרת בריאות לרישיון נשק בקצרה',
      ariaId: 'firearms-health-quick-facts-title',
      jumpLabel: 'הצהרת בריאות לרישיון נשק - ניווט מהיר',
      facts: firearmsHealthQuickFacts,
      jumpLinks: firearmsHealthJumpLinks,
      pageSections: firearmsHealthPageSections,
    }
  }
  if (isWorkCompletionTemplate.value) {
    return {
      title: 'אישור על ביצוע עבודה בקצרה',
      ariaId: 'work-completion-quick-facts-title',
      jumpLabel: 'אישור על ביצוע עבודה - ניווט מהיר',
      facts: workCompletionQuickFacts,
      jumpLinks: workCompletionJumpLinks,
      pageSections: workCompletionPageSections,
    }
  }
  if (isCustomerFeedbackTemplate.value) {
    return {
      title: 'סקר משוב ושביעות רצון בקצרה',
      ariaId: 'customer-feedback-quick-facts-title',
      jumpLabel: 'סקר משוב ושביעות רצון - ניווט מהיר',
      facts: customerFeedbackQuickFacts,
      jumpLinks: customerFeedbackJumpLinks,
      pageSections: customerFeedbackPageSections,
    }
  }
  if (isProductFeedbackTemplate.value) {
    return {
      title: 'סקר משוב מוצר בקצרה',
      ariaId: 'product-feedback-quick-facts-title',
      jumpLabel: 'סקר משוב מוצר והערכת פיצ\'רים - ניווט מהיר',
      facts: productFeedbackQuickFacts,
      jumpLinks: productFeedbackJumpLinks,
      pageSections: productFeedbackPageSections,
    }
  }
  if (isPatientRegistrationTemplate.value) {
    return {
      title: 'רישום מטופל חדש בקצרה',
      ariaId: 'patient-registration-quick-facts-title',
      jumpLabel: 'טופס רישום מטופל - ניווט מהיר',
      facts: patientRegistrationQuickFacts,
      jumpLinks: patientRegistrationJumpLinks,
      pageSections: patientRegistrationPageSections,
    }
  }
  if (isPrescriptionRefillTemplate.value) {
    return {
      title: 'בקשת חידוש מרשם בקצרה',
      ariaId: 'prescription-refill-quick-facts-title',
      jumpLabel: 'טופס בקשת חידוש מרשם - ניווט מהיר',
      facts: prescriptionRefillQuickFacts,
      jumpLinks: prescriptionRefillJumpLinks,
      pageSections: prescriptionRefillPageSections,
    }
  }
  if (isDiscSurveyTemplate.value) {
    return {
      title: 'שאלון DISC בקצרה',
      ariaId: 'disc-survey-quick-facts-title',
      jumpLabel: 'שאלון DISC - ניווט מהיר',
      facts: discSurveyQuickFacts,
      jumpLinks: discSurveyJumpLinks,
      pageSections: discSurveyPageSections,
    }
  }
  if (isAlumniCareerSurveyTemplate.value) {
    return {
      title: 'סקר פיתוח קריירה לבוגרים בקצרה',
      ariaId: 'alumni-career-survey-quick-facts-title',
      jumpLabel: 'סקר פיתוח קריירה לבוגרים - ניווט מהיר',
      facts: alumniCareerSurveyQuickFacts,
      jumpLinks: alumniCareerSurveyJumpLinks,
      pageSections: alumniCareerSurveyPageSections,
    }
  }
  if (isAlumniFeedbackTemplate.value) {
    return {
      title: 'משוב והצעות לבוגרים בקצרה',
      ariaId: 'alumni-feedback-quick-facts-title',
      jumpLabel: 'טופס משוב לבוגרים - ניווט מהיר',
      facts: alumniFeedbackQuickFacts,
      jumpLinks: alumniFeedbackJumpLinks,
      pageSections: alumniFeedbackPageSections,
    }
  }
  if (isCourseEvaluationTemplate.value) {
    return {
      title: 'סקר הערכת קורס בקצרה',
      ariaId: 'course-evaluation-quick-facts-title',
      jumpLabel: 'סקר הערכת קורס - ניווט מהיר',
      facts: courseEvaluationQuickFacts,
      jumpLinks: courseEvaluationJumpLinks,
      pageSections: courseEvaluationPageSections,
    }
  }
  if (isCharitableSurveyTemplate.value) {
    return {
      title: 'סקר הערכת תוכנית בקצרה',
      ariaId: 'charitable-survey-quick-facts-title',
      jumpLabel: 'סקר הערכת תוכנית - ניווט מהיר',
      facts: charitableSurveyQuickFacts,
      jumpLinks: charitableSurveyJumpLinks,
      pageSections: charitableSurveyPageSections,
    }
  }
  if (isParentTeacherTemplate.value) {
    return {
      title: 'טופס בקשת פגישת הורים-מורים בקצרה',
      ariaId: 'parent-teacher-quick-facts-title',
      jumpLabel: 'בקשת פגישת הורים-מורים - ניווט מהיר',
      facts: parentTeacherQuickFacts,
      jumpLinks: parentTeacherJumpLinks,
      pageSections: parentTeacherPageSections,
    }
  }
  if (isFieldTripTemplate.value) {
    return {
      title: 'טופס אישור הורים לטיול בקצרה',
      ariaId: 'field-trip-quick-facts-title',
      jumpLabel: 'טופס אישור הורים לטיול - ניווט מהיר',
      facts: fieldTripQuickFacts,
      jumpLinks: fieldTripJumpLinks,
      pageSections: fieldTripPageSections,
    }
  }
  if (isGarbageCollectionTemplate.value) {
    return {
      title: 'בקשת פינוי אשפה בקצרה',
      ariaId: 'garbage-collection-quick-facts-title',
      jumpLabel: 'בקשת פינוי אשפה - ניווט מהיר',
      facts: garbageCollectionQuickFacts,
      jumpLinks: garbageCollectionJumpLinks,
      pageSections: garbageCollectionPageSections,
    }
  }
  if (isProductReturnTemplate.value) {
    return {
      title: 'בקשת החזרה והחלפה בקצרה',
      ariaId: 'product-return-quick-facts-title',
      jumpLabel: 'החזרה והחלפה של מוצר - ניווט מהיר',
      facts: productReturnQuickFacts,
      jumpLinks: productReturnJumpLinks,
      pageSections: productReturnPageSections,
    }
  }
  if (isPatientSatisfactionTemplate.value) {
    return {
      title: 'סקר שביעות רצון מטופלים בקצרה',
      ariaId: 'patient-satisfaction-quick-facts-title',
      jumpLabel: 'סקר שביעות רצון מטופלים - ניווט מהיר',
      facts: patientSatisfactionQuickFacts,
      jumpLinks: patientSatisfactionJumpLinks,
      pageSections: patientSatisfactionPageSections,
    }
  }
  if (isGamingTournamentTemplate.value) {
    return {
      title: 'טופס הרשמה לטורניר גיימינג בקצרה',
      ariaId: 'gaming-tournament-quick-facts-title',
      jumpLabel: 'טופס הרשמה לטורניר גיימינג - ניווט מהיר',
      facts: gamingTournamentQuickFacts,
      jumpLinks: gamingTournamentJumpLinks,
      pageSections: gamingTournamentPageSections,
    }
  }
  if (isPoliticalPetitionTemplate.value) {
    return {
      title: 'טופס עצומה פוליטית בקצרה',
      ariaId: 'political-petition-quick-facts-title',
      jumpLabel: 'טופס עצומה פוליטית - ניווט מהיר',
      facts: politicalPetitionQuickFacts,
      jumpLinks: politicalPetitionJumpLinks,
      pageSections: politicalPetitionPageSections,
    }
  }
  if (isGamingPreferencesTemplate.value) {
    return {
      title: 'טופס העדפות משחק והצעות שיפור בקצרה',
      ariaId: 'gaming-prefs-quick-facts-title',
      jumpLabel: 'טופס העדפות משחק - ניווט מהיר',
      facts: gamingPreferencesQuickFacts,
      jumpLinks: gamingPreferencesJumpLinks,
      pageSections: gamingPreferencesPageSections,
    }
  }
  if (isGameBetaTesterTemplate.value) {
    return {
      title: 'גיוס בודקי בטא למשחק בקצרה',
      ariaId: 'game-beta-tester-quick-facts-title',
      jumpLabel: 'טופס הרשמה לבודקי בטא - ניווט מהיר',
      facts: gameBetaTesterQuickFacts,
      jumpLinks: gameBetaTesterJumpLinks,
      pageSections: gameBetaTesterPageSections,
    }
  }
  if (isGameMerchTemplate.value) {
    return {
      title: "טופס הזמנת מרצ' גיימינג בקצרה",
      ariaId: 'game-merch-quick-facts-title',
      jumpLabel: "טופס הזמנת מרצ' גיימינג - ניווט מהיר",
      facts: gameMerchQuickFacts,
      jumpLinks: gameMerchJumpLinks,
      pageSections: gameMerchPageSections,
    }
  }
  if (isProductReviewTemplate.value) {
    return {
      title: 'טופס חוות דעת על מוצר בקצרה',
      ariaId: 'product-review-quick-facts-title',
      jumpLabel: 'טופס חוות דעת על מוצר - ניווט מהיר',
      facts: productReviewQuickFacts,
      jumpLinks: productReviewJumpLinks,
      pageSections: productReviewPageSections,
    }
  }
  return null
})

const breadcrumbs = computed(() => {
  if (!localizedTemplate.value) {
    return []
  }

  return [
    { name: t('templates_page.breadcrumb_templates'), to: { name: "templates" } },
    ...(isGovernmentFormTemplate.value ? [{ name: 'מאגר טפסים ממשלתיים', to: '/templates/israeli-government-forms' }] : []),
    {
      name: localizedTemplate.value.name,
      to: { name: "templates-slug", params: { slug: localizedTemplate.value.slug } },
    },
  ]
})

const copyTemplateUrl = () => {
  navigator.clipboard.writeText(window.location.href)
  useAlert().success(t('templates_page.url_copied'))
}

// A cover's 1200×630 crop is the share card, except where a government form
// has a branded card of its own (data/seo/og-cards.js).
const templateBrandedOgImage = computed(() => ogCardForTemplateSlug(legacyRouteSlug.value))
const templateCoverOg = computed(() => (
  templateCover.value && !templateBrandedOgImage.value
    ? templatePageRuntime.templateCoverOgImage(templateCover.value.slug, templateCover.value.version, templateMediaSettings)
    : null
))

// A function, so the cover's three keys exist only on a page with a cover:
// useOpnSeoMeta places every key it is given where the caller put it, so even
// an undefined one would move the twitter:image tags of every other page.
useOpnSeoMeta(() => ({
  title: () => (templateUnavailable.value ? 'התבנית לא נטענה' : isTemplateNotFound.value
    ? t('templates_page.not_found_title')
    : templateSeoTitle.value),
  description: () => (templateUnavailable.value ? 'מאגר התבניות אינו זמין כרגע. אפשר לנסות שוב בעוד רגע.' : isTemplateNotFound.value
    ? t('templates_page.not_found_description')
    : templateSeoDescription.value),
  keywords: () => templateSeoKeywords.value || undefined,
  canonical: () => (localizedTemplate.value?.slug ? `/templates/${localizedTemplate.value.slug}` : undefined),
  // Never the catalog's stock photo (image_url): without a card or a cover,
  // the page shares the site's default card.
  ogImage: () => templateBrandedOgImage.value || templateCoverOg.value?.url || null,
  // The card of the form's own first screen, over all of these, while it
  // pictures this form (useTemplatePageImages).
  pageCard: () => showTemplateCard.value,
  ...(templateCoverOg.value
    ? {
        ogImageWidth: templateCoverOg.value.width,
        ogImageHeight: templateCoverOg.value.height,
        ogImageAlt: templateCover.value.alt,
      }
    : {}),
  ogType: 'article',
  robots: () => pageTemplateRobots.value,
  breadcrumbs: () => localizedTemplate.value ? [
    { name: 'בית', url: '/' },
    { name: t('templates_page.breadcrumb_templates'), url: '/templates' },
    ...(isGovernmentFormTemplate.value ? [{ name: 'מאגר טפסים ממשלתיים', url: '/templates/israeli-government-forms' }] : []),
    ...(localizedTemplate.value ? [{ name: localizedTemplate.value.name, url: `/templates/${localizedTemplate.value.slug}` }] : []),
  ] : [],
}))

const runtimeConfig = useRuntimeConfig()
// Generated before builds/tests; optional in a fresh development checkout.
const sitemapLastmod = Object.values(import.meta.glob('../../data/seo/lastmod.generated.json', {
  eager: true,
  import: 'default',
}))[0] || {}
const seoOrigin = computed(() => String(runtimeConfig.public?.appUrl || '').replace(/\/$/, ''))
const toAbsoluteTemplateUrl = (url) => {
  if (!url || typeof url !== 'string') {
    return url || null
  }
  if (/^(https?:|data:)/i.test(url)) {
    return url
  }
  if (!seoOrigin.value) {
    return url
  }
  return `${seoOrigin.value}${url.startsWith('/') ? url : `/${url}`}`
}
const templateCanonicalUrl = computed(() => {
  if (!localizedTemplate.value?.slug) {
    return null
  }

  return seoOrigin.value
    ? `${seoOrigin.value}/templates/${localizedTemplate.value.slug}`
    : `/templates/${localizedTemplate.value.slug}`
})
const templateDownloadAbsoluteUrl = computed(() => toAbsoluteTemplateUrl(templateDownloadUrl.value))
// The tutorial video as a VideoObject node of the page graph, referenced by
// @id from the WebPage and the CreativeWork.
const templateVideoJsonLd = computed(() => {
  if (!templateVideo.value || !templatePageRuntime || !templateCanonicalUrl.value) {
    return null
  }
  return templatePageRuntime.buildTemplateVideoObject(templateVideo.value, {
    canonicalUrl: templateCanonicalUrl.value,
    origin: seoOrigin.value,
    ...templatePageRuntime.templateMediaConfig(runtimeConfig),
  })
})

// The phone figure the page shows, named by the file its image element loads.
const templateFigureImageObject = computed(() => (
  templateFigure.value && templateCanonicalUrl.value
    ? pageFigureImageObject(templateFigure.value, {
        assetUrl: publicAssetUrl,
        origin: seoOrigin.value,
        id: `${templateCanonicalUrl.value}#form-preview`,
      })
    : null
))
// The cover, while the hero shows it, by the file the hero's <img> loads. It
// is a generated still: its files carry the IPTC code and this node the same
// digitalSourceType (SEO + GEO plan item #6).
const templateCoverImageObject = computed(() => {
  const coverUrl = templateHeroCover.value ? toAbsoluteTemplateUrl(templateHeroCover.value.src) : null
  return coverUrl && templateCanonicalUrl.value
    ? {
        '@type': 'ImageObject',
        '@id': `${templateCanonicalUrl.value}#cover`,
        url: coverUrl,
        contentUrl: coverUrl,
        width: templateHeroCover.value.width,
        height: templateHeroCover.value.height,
        caption: templateCover.value.alt,
        digitalSourceType: templatePageRuntime.SCHEMA_DIGITAL_SOURCE_TYPE.trainedAlgorithmicMedia,
      }
    : null
})
// The images the structured data names, most representative first: the form's
// own preview, then the cover. The first is the page's primary image, so the
// cover is primary only while the preview is hidden. A stock or catalog hero
// is never named (docs/seo/images/README.md, "Templates").
const templatePageImageObjects = computed(() => (
  [templateFigureImageObject.value, templateCoverImageObject.value].filter(Boolean)
))
// The figures inside the page's text, in page order, each named by the file
// its image element loads. Only the WebPage lists them, after the images
// above: the CreativeWork and the Article name what pictures the template
// itself.
const templateBodyFigureImageObjects = computed(() => (
  templateCanonicalUrl.value
    ? (templateDescriptionPieces.value || [])
        .flatMap(piece => piece.figures)
        .map(figure => pageFigureImageObject(figure, {
          assetUrl: publicAssetUrl,
          origin: seoOrigin.value,
          id: `${templateCanonicalUrl.value}#figure-${figure.id}`,
        }))
        .filter(Boolean)
    : []
))
const templateWebPageImages = computed(() => [
  ...templatePageImageObjects.value,
  ...templateBodyFigureImageObjects.value,
])
const templatePrimaryImageRef = computed(() => (
  templatePageImageObjects.value.length ? { '@id': templatePageImageObjects.value[0]['@id'] } : null
))
// The same images, in the same order, as @id references (the CreativeWork)
// and as file URLs (the Article nodes of guided templates).
const templateImageRefs = computed(() => {
  const refs = templatePageImageObjects.value.map(image => ({ '@id': image['@id'] }))
  return refs.length > 1 ? refs : refs[0] || null
})
const templateArticleImage = computed(() => {
  const urls = templatePageImageObjects.value.map(image => image.contentUrl)
  return urls.length > 1 ? urls : urls[0] || null
})

const templateWebPageJsonLd = computed(() => {
  if (!localizedTemplate.value || !templateCanonicalUrl.value) {
    return null
  }

  return {
    '@type': 'WebPage',
    '@id': `${templateCanonicalUrl.value}#webpage`,
    url: templateCanonicalUrl.value,
    name: templateSeoTitle.value,
    headline: localizedTemplate.value.name,
    description: templateSeoDescription.value,
    inLanguage: 'he-IL',
    ...(templateSeoKeywords.value ? { keywords: templateSeoKeywords.value } : {}),
    ...(seoOrigin.value ? { isPartOf: { '@id': `${seoOrigin.value}/#website` } } : {}),
    ...(seoOrigin.value ? { publisher: { '@id': `${seoOrigin.value}/#organization` } } : {}),
    ...(enhancedTemplateConfig.value && !isForm101Template.value
      ? {
          hasPart: enhancedTemplateConfig.value.pageSections.map((section) => ({
            '@type': 'WebPageElement',
            '@id': `${templateCanonicalUrl.value}${section.id}`,
            name: section.name,
            description: section.description,
            url: `${templateCanonicalUrl.value}${section.id}`,
          })),
        }
      : {}),
    ...(templatePrimaryImageRef.value ? { primaryImageOfPage: templatePrimaryImageRef.value } : {}),
    ...(templateWebPageImages.value.length
      ? {
          image: templateWebPageImages.value.length > 1
            ? templateWebPageImages.value
            : templateWebPageImages.value[0],
        }
      : {}),
    mainEntity: { '@id': `${templateCanonicalUrl.value}#template` },
    ...(templateVideoJsonLd.value ? { video: { '@id': templateVideoJsonLd.value['@id'] } } : {}),
  }
})

// Pick the later of two date-ish values (ISO strings); null/unparseable are ignored.
const pickLaterDate = (a, b) => {
  const ta = a ? Date.parse(a) : NaN
  const tb = b ? Date.parse(b) : NaN
  if (Number.isNaN(ta)) return Number.isNaN(tb) ? null : b
  if (Number.isNaN(tb)) return a
  return ta >= tb ? a : b
}

// Use the same per-URL content date as the sitemap, not the latest change to
// any template in the catalog.
const templateContentDateModified = computed(() => {
  const updatedAt = localizedTemplate.value?.updated_at || null
  const generated = sitemapLastmod.entries?.[`/templates/${localizedTemplate.value?.slug}`]
  const latest = pickLaterDate(updatedAt, generated)
  // The day the template's worker last reviewed the page (its override file).
  const reviewed = templatePageOverride.value?.last_reviewed
  return reviewed && templatePageRuntime
    ? pickLaterDate(latest, templatePageRuntime.israelMidnightIso(reviewed))
    : latest
})

const formatIsraeliDate = (iso) => {
  if (!iso) return null
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return null
  return new Intl.DateTimeFormat('he-IL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Asia/Jerusalem',
  }).format(parsed)
}
// The official source as the page override states it, over the registry.
const templateOfficialSource = computed(() => {
  const registry = getGovFormSource(legacyRouteSlug.value)
  const override = templatePageOverride.value?.official_source
  return override && templatePageRuntime ? templatePageRuntime.resolveOfficialSource(registry, override) : registry
})
// Template pages that carry a long-form guide name their author under the heading
// and in their Article JSON-LD (data/seo/template-guide-bylines.js). The guide is a
// per-template package keyed by slug, so a Formy-owned template has none, except
// an owned guide to an official form, which names him in its CreativeWork.
const templateGuideAuthor = computed(() => ((isBylinedTemplateGuide(legacySlug.value) || isOwnedOfficialFormGuideTemplate.value) ? TOMER_GAL : null))
const templateGuideAuthorJsonLd = computed(() => authorPersonJsonLd(TOMER_GAL, seoOrigin.value, { image: 'avatar' }))
// Source attribution does not attest to human review or official approval.
const templateSourceReview = computed(() => {
  if (isForm101Template.value || isForm135Template.value) {
    return null
  }
  const override = templatePageOverride.value
  if (!isGovernmentFormTemplate.value && !override?.official_source && !override?.last_reviewed) {
    return null
  }
  const source = templateOfficialSource.value
  const authority = source?.authority || (override?.official_source ? source?.name : null) || null
  return {
    updatedText: formatIsraeliDate(templateContentDateModified.value),
    sourceText: authority ? `מקור רשמי: ${authority}` : null,
    // Only a page override links the source: it names the page it means.
    ...(override?.official_source && authority && source.officialUrl ? { sourceUrl: source.officialUrl } : {}),
  }
})

const employmentConfirmationItemListJsonLd = computed(() => {
  if (!isEmploymentConfirmationTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי מדריך אישור העסקה',
    numberOfItems: employmentConfirmationPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: employmentConfirmationPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
      description: section.description,
    })),
  }
})

const employmentConfirmationDefinedTermSetJsonLd = computed(() => {
  if (!isEmploymentConfirmationTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  const baseId = `${templateCanonicalUrl.value}#employment-confirmation-glossary`
  return {
    '@type': 'DefinedTermSet',
    '@id': baseId,
    name: 'מילון מונחים - אישור העסקה',
    inLanguage: 'he-IL',
    hasDefinedTerm: [
      { '@type': 'DefinedTerm', '@id': `${baseId}-employment-confirmation`, name: 'אישור העסקה', description: 'מכתב שבו המעסיק מאשר שעובד או עובדת מועסקים אצלו: תקופת העבודה, התפקיד, היקף המשרה, ולפי הצורך השכר.', inDefinedTermSet: baseId },
      { '@type': 'DefinedTerm', '@id': `${baseId}-employer-confirmation`, name: 'אישור מעסיק', description: 'שם נוסף לאישור העסקה: אישור בכתב מטעם המעסיק על העסקת העובד או העובדת, שמגישים לבנק, לשגרירות או לבעל דירה.', inDefinedTermSet: baseId },
      { '@type': 'DefinedTerm', '@id': `${baseId}-form-1514`, name: 'טופס בל/1514', description: 'אישור המעסיק על תקופת ההעסקה ועל השכר: טופס של הביטוח הלאומי לתביעת דמי אבטלה, עם סיבת הפסקת העבודה ופירוט העבודה והשכר לפי חודשים.', inDefinedTermSet: baseId },
      { '@type': 'DefinedTerm', '@id': `${baseId}-authorized-signatory`, name: 'מורשה חתימה', description: 'מי שמוסמך לחתום בשם המעסיק, ושמו, תפקידו וחתימתו מופיעים בסוף אישור ההעסקה.', inDefinedTermSet: baseId },
      { '@type': 'DefinedTerm', '@id': `${baseId}-company-stamp`, name: 'חותמת חברה', description: 'חותמת הארגון, שיש גורמים שמבקשים לצד חתימת מורשה החתימה. ב-Formy מוסיפים אותה בשדה חתימה מסוג "חתימה וחותמת", ממסלול לייט.', inDefinedTermSet: baseId },
    ],
  }
})

const templateCreativeWorkJsonLd = computed(() => {
  if (!localizedTemplate.value || !templateCanonicalUrl.value) {
    return null
  }

  const baseSchema = {
    '@type': 'CreativeWork',
    '@id': `${templateCanonicalUrl.value}#template`,
    name: localizedTemplate.value.name,
    description: templateSeoDescription.value,
    inLanguage: 'he-IL',
    url: templateCanonicalUrl.value,
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    ...(seoOrigin.value ? { isPartOf: { '@id': `${seoOrigin.value}/#website` } } : {}),
    ...(seoOrigin.value ? { publisher: { '@id': `${seoOrigin.value}/#organization` } } : {}),
    ...(templateImageRefs.value ? { image: templateImageRefs.value } : {}),
    ...(templateContentDateModified.value
      ? { dateModified: templateContentDateModified.value }
      : {}),
  }

  if (isForm135Template.value) {
    return {
      ...baseSchema,
      author: templateGuideAuthorJsonLd.value,
      ...(templateDownloadAbsoluteUrl.value
        ? {
            subjectOf: {
              '@type': 'WebPage',
              name: templateDownloadLabel.value,
              url: templateDownloadAbsoluteUrl.value,
            },
          }
        : {}),
      potentialAction: [
        ...(templateDownloadAbsoluteUrl.value
          ? [{
              '@type': 'ViewAction',
              name: templateDownloadLabel.value,
              target: {
                '@type': 'EntryPoint',
                urlTemplate: templateDownloadAbsoluteUrl.value,
              },
            }]
          : []),
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isEmploymentConfirmationTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'אישור העסקה',
        'מכתב אישור מעסיק',
        'טופס אישור העסקה לעובד',
        'אישור מעסיק',
        'אישור עבודה',
        'נוסח אישור העסקה',
      ],
      keywords: employmentConfirmationSeoKeywords.join(', '),
      isAccessibleForFree: true,
      inLanguage: 'he-IL',
      audience: [
        { '@type': 'Audience', audienceType: 'מעסיקים ובעלי עסקים' },
        { '@type': 'Audience', audienceType: 'מנהלי משאבי אנוש' },
        { '@type': 'Audience', audienceType: 'חשבות שכר ומשרדי רואי חשבון' },
        { '@type': 'Audience', audienceType: 'עובדים הזקוקים לאישור העסקה' },
      ],
      about: [
        { '@type': 'Thing', name: 'אישור העסקה' },
        { '@type': 'Thing', name: 'אישור מעסיק' },
        { '@type': 'Thing', name: 'משכנתא והלוואה' },
        { '@type': 'Thing', name: 'טופס בל/1514' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isForm101Template.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      name: 'טופס 101 להדפסה - PDF רשמי וכרטיס עובד',
      alternateName: [
        'טופס 101',
        'טופס 101 להדפסה',
        'טופס 101 דיגיטלי',
        'טופס 101 מקוון',
        'טופס 101 PDF',
        'כרטיס עובד 101',
        'כרטיס עובד ובקשה להקלה ולתיאום מס על ידי המעביד',
      ],
      keywords: 'טופס 101, כרטיס עובד, PDF רשמי, הורדה חינם, הגשה למעסיק',
      isAccessibleForFree: true,
      audience: [
        { '@type': 'Audience', audienceType: 'עובדים שכירים ועובדים חדשים' },
        { '@type': 'Audience', audienceType: 'מקבלי קצבת פנסיה וגמלאים' },
        { '@type': 'Audience', audienceType: 'מעסיקים, חשבות שכר ומחלקות משאבי אנוש' },
      ],
      citation: [
        {
          '@type': 'WebPage',
          name: 'טופס 101 באתר gov.il',
          url: 'https://www.gov.il/he/service/itc101',
        },
        {
          '@type': 'WebPage',
          name: 'טופס 101 PDF הרשמי של רשות המסים',
          url: 'https://www.gov.il/BlobFolder/service/itc101/he/Service_Pages_Income_tax_annual-report-2024_itc101.pdf',
        },
        {
          '@type': 'WebPage',
          name: 'טופס 101 בכל-זכות',
          url: 'https://www.kolzchut.org.il/he/%D7%98%D7%95%D7%A4%D7%A1_101',
        },
      ],
      about: [
        { '@type': 'Thing', name: 'טופס 101' },
        { '@type': 'Thing', name: 'כרטיס עובד' },
        { '@type': 'Thing', name: 'תיאום מס' },
        { '@type': 'Thing', name: 'נקודות זיכוי' },
        { '@type': 'Thing', name: 'ניכוי מס במקור' },
      ],
      ...(templateDownloadAbsoluteUrl.value
        ? {
            encoding: {
              '@type': 'MediaObject',
              name: 'טופס 101 PDF להדפסה',
              contentUrl: templateDownloadAbsoluteUrl.value,
              encodingFormat: 'application/pdf',
            },
            potentialAction: [
              {
                '@type': 'DownloadAction',
                name: templateDownloadLabel.value,
                target: {
                  '@type': 'EntryPoint',
                  urlTemplate: templateDownloadAbsoluteUrl.value,
                  encodingType: 'application/pdf',
                },
              },
              {
                '@type': 'ReadAction',
                name: templateFillCtaLabel.value,
                target: {
                  '@type': 'EntryPoint',
                  urlTemplate: 'https://formy.co.il/solutions/hr-forms-and-recruitment',
                },
              },
            ],
          }
        : {}),
    }
  }

  if (isForm119Template.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      name: 'טופס 119: בקשה לנקודות זיכוי על תואר או תעודת מקצוע',
      alternateName: [
        'טופס 119',
        'טופס 119 PDF',
        'טופס 119 להדפסה',
        'טופס 119 רשות המסים',
        'בקשה להקלה במס ליחיד הזכאי לתואר אקדמי / תעודת מקצוע',
      ],
      keywords: form119SeoKeywords.join(', '),
      isAccessibleForFree: true,
      audience: [
        { '@type': 'Audience', audienceType: 'בעלי תואר אקדמי ראשון, שני או שלישי' },
        { '@type': 'Audience', audienceType: 'בעלי תעודת מקצוע מוכרת' },
        { '@type': 'Audience', audienceType: 'מעסיקים וחשבות שכר' },
      ],
      citation: [
        {
          '@type': 'WebPage',
          name: 'בקשה להטבה במס לזכאים לתואר אקדמי או לתעודת מקצוע (טופס 119), רשות המסים',
          url: 'https://www.gov.il/he/service/itc119',
        },
        {
          '@type': 'WebPage',
          name: 'טופס 119, PDF מעודכן ל-11.2024',
          url: 'https://www.gov.il/BlobFolder/service/itc119/he/Service_Pages_Income_tax_annual-report-2024_itc119-2024.pdf',
        },
        {
          '@type': 'WebPage',
          name: 'עריכת תיאום מס באופן מקוון, רשות המסים',
          url: 'https://www.gov.il/he/service/tax-coordination-online',
        },
        {
          '@type': 'WebPage',
          name: 'לוח עזר לחישוב מס הכנסה ממשכורת לשנת 2026, רשות המסים',
          url: 'https://www.gov.il/he/pages/income-tax-monthly-deductions-booklet',
        },
        {
          '@type': 'Legislation',
          name: 'פקודת מס הכנסה [נוסח חדש], סעיפים 40ג עד 40ה',
          url: 'https://www.nevo.co.il/law_html/law00/84255.htm',
        },
      ],
      about: [
        { '@type': 'Thing', name: 'טופס 119' },
        { '@type': 'Thing', name: 'הקלה במס לבעלי תואר אקדמי' },
        { '@type': 'Thing', name: 'נקודות זיכוי בגין תואר' },
        { '@type': 'Thing', name: 'סעיפים 40ג-40ה לפקודת מס הכנסה' },
      ],
      ...(templateDownloadAbsoluteUrl.value
        ? {
            encoding: {
              '@type': 'MediaObject',
              name: 'טופס 119 PDF להדפסה',
              contentUrl: templateDownloadAbsoluteUrl.value,
              encodingFormat: 'application/pdf',
            },
            potentialAction: [
              {
                '@type': 'DownloadAction',
                name: templateDownloadLabel.value,
                target: {
                  '@type': 'EntryPoint',
                  urlTemplate: templateDownloadAbsoluteUrl.value,
                  encodingType: 'application/pdf',
                },
              },
              {
                '@type': 'CreateAction',
                name: templateFillCtaLabel.value,
                target: {
                  '@type': 'EntryPoint',
                  urlTemplate: templateCanonicalUrl.value,
                },
              },
            ],
          }
        : {}),
    }
  }

  if (isForm116Template.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      name: 'טופס 116 ותיאום מס 2026 - מדריך + תבנית דיגיטלית',
      alternateName: [
        'טופס 116',
        'טופס 116 2026',
        'טופס 116 דיגיטלי',
        'טופס 116 מקוון',
        'טופס 116 למילוי',
        'טופס 116 PDF',
        'טופס 116 להדפסה',
        'טופס 116 רשות המסים',
        'תיאום מס לעובד עם מספר מעסיקים, פנסיה נוספת או הכנסה אחרת',
      ],
      keywords: form116SeoKeywords.join(', '),
      isAccessibleForFree: true,
      temporalCoverage: '2026',
      audience: [
        { '@type': 'Audience', audienceType: 'עובדים שכירים עם מספר מעסיקים' },
        { '@type': 'Audience', audienceType: 'מקבלי קצבה לצד משכורת או מכמה משלמים' },
        { '@type': 'Audience', audienceType: 'שכירים שמבקשים הקלות במס' },
        { '@type': 'Audience', audienceType: 'מעסיקים, חשבות שכר, רואי חשבון ויועצי מס' },
      ],
      citation: [
        {
          '@type': 'WebPage',
          name: 'עריכת תיאום מס באופן מקוון - רשות המסים (טופס 116)',
          url: 'https://www.gov.il/he/service/tax-coordination-online',
        },
        {
          '@type': 'WebPage',
          name: 'זיכוי במס הכנסה עבור החזקת קרוב משפחה עם מוגבלות במוסד - רשות המסים',
          url: 'https://www.gov.il/he/service/itc116',
        },
        {
          '@type': 'WebPage',
          name: 'טופס 116א - בקשה לזיכוי בגין קרוב עם מוגבלות',
          url: 'https://www.gov.il/he/service/itc-request-for-tax-credits-disabled-relative',
        },
        {
          '@type': 'WebPage',
          name: 'מדריך מס הכנסה להגשת בקשה להקלה במס ולתיאום מס - רשות המסים',
          url: 'https://www.gov.il/he/departments/guides/income-tax-guide-for--tax-relief-and-tax-coordination',
        },
        {
          '@type': 'WebPage',
          name: 'חוברות הניכויים החודשיות - לוח עזר לחישוב מס הכנסה - רשות המסים',
          url: 'https://www.gov.il/he/pages/income-tax-monthly-deductions-booklet',
        },
        {
          '@type': 'WebPage',
          name: 'תיאום מס הכנסה - כל-זכות',
          url: 'https://www.kolzchut.org.il/he/%D7%AA%D7%99%D7%90%D7%95%D7%9D_%D7%9E%D7%A1_%D7%94%D7%9B%D7%A0%D7%A1%D7%94',
        },
      ],
      about: [
        { '@type': 'Thing', name: 'טופס 116' },
        { '@type': 'Thing', name: 'תיאום מס' },
        { '@type': 'Thing', name: 'אישור תיאום מס' },
        { '@type': 'Thing', name: 'פקיד שומה' },
        { '@type': 'Thing', name: 'ניכוי מס במקור' },
      ],
      ...(templateDownloadAbsoluteUrl.value
        ? {
            encoding: {
              '@type': 'MediaObject',
              name: 'טופס 116 PDF להדפסה',
              contentUrl: templateDownloadAbsoluteUrl.value,
              encodingFormat: 'application/pdf',
            },
            potentialAction: [
              {
                '@type': 'DownloadAction',
                name: templateDownloadLabel.value,
                target: {
                  '@type': 'EntryPoint',
                  urlTemplate: templateDownloadAbsoluteUrl.value,
                  encodingType: 'application/pdf',
                },
              },
              {
                '@type': 'CreateAction',
                name: templateFillCtaLabel.value,
                target: {
                  '@type': 'EntryPoint',
                  urlTemplate: templateCanonicalUrl.value,
                },
              },
            ],
          }
        : {}),
    }
  }

  if (isForm1346Template.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      name: templateHeading.value,
      alternateName: [
        'טופס 1346',
        'טופס 1346 לשנת 2025',
        'טופס 1346 PDF',
        'טופס 1346 רשות המסים',
        'עמדה חייבת בדיווח',
        'דיווח בגין נקיטת עמדה החייבת בדיווח',
      ],
      keywords: form1346SeoKeywords.join(', '),
      isAccessibleForFree: true,
      temporalCoverage: '2025',
      audience: [
        { '@type': 'Audience', audienceType: 'רואי חשבון, יועצי מס ועורכי דין שמייצגים נישומים' },
        { '@type': 'Audience', audienceType: 'נישומים, עוסקים ויבואנים שנקטו עמדה חייבת בדיווח' },
      ],
      citation: [
        {
          '@type': 'WebPage',
          name: 'דיווח בגין נקיטת עמדה החייבת בדיווח (מס הכנסה, מכס, מע"מ) (טופס 1346), רשות המסים',
          url: 'https://www.gov.il/he/service/itc1346',
        },
        {
          '@type': 'WebPage',
          name: 'טופס 1346 למס הכנסה, דוח שנתי 2025, PDF מעודכן ל-1.2026',
          url: 'https://www.gov.il/BlobFolder/service/itc1346/he/Service_Pages_Income_tax_Income-tax-1346-2025.pdf',
        },
        {
          '@type': 'WebPage',
          name: 'עמדות החייבות בדיווח, רשות המסים',
          url: 'https://www.gov.il/he/Departments/policies/positionsmustbereported',
        },
        {
          '@type': 'Legislation',
          name: 'פקודת מס הכנסה [נוסח חדש], סעיפים 131ה ו-191(ג1)',
          url: 'https://www.nevo.co.il/law_html/law00/84255.htm',
        },
      ],
      about: [
        { '@type': 'Thing', name: 'טופס 1346' },
        { '@type': 'Thing', name: 'עמדה חייבת בדיווח' },
        { '@type': 'Thing', name: 'סעיף 131ה לפקודת מס הכנסה' },
        { '@type': 'Thing', name: 'רשימת העמדות החייבות בדיווח' },
        { '@type': 'Thing', name: 'יתרון מס' },
        { '@type': 'Thing', name: 'דיווח לרשות המסים במס הכנסה, במע"מ, במכס ובבלו' },
      ],
      ...(templateDownloadAbsoluteUrl.value
        ? {
            encoding: {
              '@type': 'MediaObject',
              name: 'טופס 1346 לשנת 2025, PDF של רשות המסים',
              contentUrl: templateDownloadAbsoluteUrl.value,
              encodingFormat: 'application/pdf',
            },
            potentialAction: [
              {
                '@type': 'DownloadAction',
                name: templateDownloadLabel.value,
                target: {
                  '@type': 'EntryPoint',
                  urlTemplate: templateDownloadAbsoluteUrl.value,
                  encodingType: 'application/pdf',
                },
              },
              {
                '@type': 'CreateAction',
                name: templateFillCtaLabel.value,
                target: {
                  '@type': 'EntryPoint',
                  urlTemplate: templateCanonicalUrl.value,
                },
              },
            ],
          }
        : {}),
    }
  }

  if (isForm1345Template.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      name: templateHeading.value,
      alternateName: [
        'טופס 1345',
        'טופס 1345 PDF',
        'טופס 1345 רשות המסים',
        'דיווח בגין חוות דעת',
        'דיווח לרשות המסים בעקבות חוות דעת מומחה',
      ],
      keywords: form1345SeoKeywords.join(', '),
      isAccessibleForFree: true,
      audience: [
        { '@type': 'Audience', audienceType: 'רואי חשבון, יועצי מס ועורכי דין שמייצגים נישומים' },
        { '@type': 'Audience', audienceType: 'נישומים, עוסקים ויבואנים שקיבלו חוות דעת חייבת בדיווח' },
      ],
      citation: [
        {
          '@type': 'WebPage',
          name: 'דיווח לרשות המסים בעקבות חוות דעת מומחה (טופס 1345), רשות המסים',
          url: 'https://www.gov.il/he/service/itc1345',
        },
        {
          '@type': 'WebPage',
          name: 'טופס 1345 למס הכנסה, PDF מעודכן ל-10.2021',
          url: 'https://www.gov.il/BlobFolder/service/itc1345/he/Service_Pages_Income_tax_annual-report-2021_1345-2021.pdf',
        },
        {
          '@type': 'Legislation',
          name: 'פקודת מס הכנסה [נוסח חדש], סעיפים 131ד ו-191(ג1)',
          url: 'https://www.nevo.co.il/law_html/law00/84255.htm',
        },
        {
          '@type': 'Legislation',
          name: 'חוק מס ערך מוסף, סעיפים 67ג ו-96ב',
          url: 'https://www.nevo.co.il/law_html/law00/72813.htm',
        },
      ],
      about: [
        { '@type': 'Thing', name: 'טופס 1345' },
        { '@type': 'Thing', name: 'חוות דעת מומחה במס' },
        { '@type': 'Thing', name: 'סעיף 131ד לפקודת מס הכנסה' },
        { '@type': 'Thing', name: 'סעיף 67ג לחוק מס ערך מוסף' },
        { '@type': 'Thing', name: 'תכנון מדף' },
        { '@type': 'Thing', name: 'יתרון מס' },
        { '@type': 'Thing', name: 'קנס גירעון לפי סעיף 191(ג1) לפקודה' },
      ],
      ...(templateDownloadAbsoluteUrl.value
        ? {
            encoding: {
              '@type': 'MediaObject',
              name: 'טופס 1345, PDF של רשות המסים (מהדורת 10.2021)',
              contentUrl: templateDownloadAbsoluteUrl.value,
              encodingFormat: 'application/pdf',
            },
            potentialAction: [
              {
                '@type': 'DownloadAction',
                name: templateDownloadLabel.value,
                target: {
                  '@type': 'EntryPoint',
                  urlTemplate: templateDownloadAbsoluteUrl.value,
                  encodingType: 'application/pdf',
                },
              },
              {
                '@type': 'CreateAction',
                name: templateFillCtaLabel.value,
                target: {
                  '@type': 'EntryPoint',
                  urlTemplate: templateCanonicalUrl.value,
                },
              },
            ],
          }
        : {}),
    }
  }

  if (isForm5329Template.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      name: 'שאלון הכנה לטופס 5329: דו"ח פרטים אישיים והצהרה על מקורות הכנסה',
      alternateName: [
        'טופס 5329',
        'טופס 5329 PDF',
        'טופס 5329 רשות המסים',
        'שאלון הכנה לטופס 5329',
        'דוח פרטים אישיים והצהרה על מקורות הכנסה',
        'דו"ח פרטים אישיים והצהרה על מקורות הכנסה',
      ],
      keywords: form5329SeoKeywords.join(', '),
      isAccessibleForFree: true,
      audience: [
        { '@type': 'Audience', audienceType: 'מי שפקיד השומה דרש מהם את הדו"ח' },
        { '@type': 'Audience', audienceType: 'פותחי תיק במס הכנסה: עצמאים, מעסיקי עובדים ומשכירי נכס' },
        { '@type': 'Audience', audienceType: 'מייצגים: רואי חשבון, עורכי דין ויועצי מס' },
      ],
      citation: [
        {
          '@type': 'WebPage',
          name: 'דו"ח פרטים אישיים והצהרה על מקורות הכנסה (טופס 5329): עמוד השירות באתר gov.il',
          url: 'https://www.gov.il/he/service/itc5329',
        },
        {
          '@type': 'Legislation',
          name: 'פקודת מס הכנסה [נוסח חדש], סעיפים 135 ו-216',
          url: 'https://www.nevo.co.il/law_html/law01/255_001.htm',
        },
      ],
      about: [
        { '@type': 'Thing', name: 'טופס 5329' },
        { '@type': 'Thing', name: 'דוח פרטים אישיים והצהרה על מקורות הכנסה' },
        { '@type': 'Thing', name: 'סעיף 135 לפקודת מס הכנסה' },
        { '@type': 'Thing', name: 'פתיחת תיק במס הכנסה' },
      ],
      ...(templateDownloadAbsoluteUrl.value
        ? {
            subjectOf: {
              '@type': 'WebPage',
              name: 'עמוד השירות הרשמי לטופס 5329',
              url: templateDownloadAbsoluteUrl.value,
            },
            potentialAction: [
              {
                '@type': 'ViewAction',
                name: templateDownloadLabel.value,
                target: {
                  '@type': 'EntryPoint',
                  urlTemplate: templateDownloadAbsoluteUrl.value,
                },
              },
              {
                '@type': 'CreateAction',
                name: templateFillCtaLabel.value,
                target: {
                  '@type': 'EntryPoint',
                  urlTemplate: templateCanonicalUrl.value,
                },
              },
            ],
          }
        : {}),
    }
  }

  if (isCourseEvaluationTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'סקר הערכת קורס',
        'שאלון הערכת קורס',
        'טופס הערכת קורס',
        'סקר משוב על קורס',
        'שאלון משוב לקורס',
        'סקר הערכת מרצה',
        'סקר סוף קורס',
        'תבנית סקר הערכת קורס',
      ],
      keywords: courseEvaluationSeoKeywords.join(', '),
      isAccessibleForFree: true,
      audience: [
        { '@type': 'Audience', audienceType: 'מרצים, מנחים וצוותי הוראה' },
        { '@type': 'Audience', audienceType: 'מכללות, אוניברסיטאות ומוסדות אקדמיים' },
        { '@type': 'Audience', audienceType: 'מרכזי הדרכה וגופי הכשרה מקצועית' },
        { '@type': 'Audience', audienceType: 'צוותי למידה ופיתוח בארגונים' },
      ],
      about: [
        { '@type': 'Thing', name: 'סקר הערכת קורס' },
        { '@type': 'Thing', name: 'משוב על הוראה' },
        { '@type': 'Thing', name: 'שביעות רצון מקורס' },
        { '@type': 'Thing', name: 'הערכת מרצה' },
        { '@type': 'Thing', name: 'הערכה מסכמת והערכה מעצבת' },
        { '@type': 'Thing', name: 'מודל ההערכה של קירקפטריק' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isResidentsMeetingTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'פרוטוקול אסיפת דיירים',
        'טופס פרוטוקול אסיפת דיירים',
        'פרוטוקול ועד בית',
        'פרוטוקול אסיפת ועד בית',
        'תבנית פרוטוקול אסיפת דיירים',
        'פרוטוקול אסיפת בעלי דירות',
        'פרוטוקול אסיפה כללית ועד בית',
        'דוגמה לפרוטוקול אסיפת דיירים',
      ],
      keywords: residentsMeetingSeoKeywords.join(', '),
      isAccessibleForFree: true,
      audience: [
        { '@type': 'Audience', audienceType: 'ועדי בתים, יושבי ראש ומזכירי ועד' },
        { '@type': 'Audience', audienceType: 'מנהלי בניינים וחברות ניהול ואחזקה' },
        { '@type': 'Audience', audienceType: 'בעלי דירות ודיירים בבית משותף' },
        { '@type': 'Audience', audienceType: 'ועדי שכונות ומתחמי מגורים' },
      ],
      about: [
        { '@type': 'Thing', name: 'פרוטוקול אסיפת דיירים' },
        { '@type': 'Thing', name: 'אסיפת ועד בית' },
        { '@type': 'Thing', name: 'ניהול בית משותף' },
        { '@type': 'Thing', name: 'תיעוד החלטות ועד בית' },
        { '@type': 'Thing', name: 'הצבעה באסיפת דיירים' },
        { '@type': 'Thing', name: 'התקנון המצוי לבית משותף' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isBuildingCommitteeReceiptTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'קבלות ועד בית',
        'קבלה לתשלום ועד בית',
        'קבלות ועד בית להדפסה',
        'קבלה דיגיטלית ועד בית',
        'אישור תשלום ועד בית',
        'פנקס קבלות ועד בית',
        'תבנית קבלה ועד בית',
        'קבלה על דמי ועד',
      ],
      keywords: buildingCommitteeReceiptSeoKeywords.join(', '),
      isAccessibleForFree: true,
      audience: [
        { '@type': 'Audience', audienceType: 'ועדי בתים וגזברי ועד' },
        { '@type': 'Audience', audienceType: 'מנהלי בניינים וחברות ניהול ואחזקה' },
        { '@type': 'Audience', audienceType: 'בעלי דירות ודיירים בבית משותף' },
        { '@type': 'Audience', audienceType: 'ועדי שכונות ומתחמי מגורים' },
      ],
      about: [
        { '@type': 'Thing', name: 'קבלה לתשלום ועד בית' },
        { '@type': 'Thing', name: 'גביית ועד בית' },
        { '@type': 'Thing', name: 'דמי ועד בית' },
        { '@type': 'Thing', name: 'ניהול כספי בית משותף' },
        { '@type': 'Thing', name: 'תיעוד תשלומים' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isCommitteeElectionTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'פרוטוקול בחירת ועד בית',
        'טופס פרוטוקול בחירת ועד בית',
        'פרוטוקול בחירת נציגות הבית המשותף',
        'בחירת ועד בית',
        'מינוי ועד בית',
        'פרוטוקול אסיפת בחירות',
        'טופס פרוטוקול לבחירת ועד',
        'דוגמה לפרוטוקול בחירת ועד בית',
      ],
      keywords: committeeElectionSeoKeywords.join(', '),
      isAccessibleForFree: true,
      audience: [
        { '@type': 'Audience', audienceType: 'בעלי דירות ודיירים בבית משותף' },
        { '@type': 'Audience', audienceType: 'ועדי בתים, יושבי ראש ומזכירי ועד' },
        { '@type': 'Audience', audienceType: 'מנהלי בניינים וחברות ניהול ואחזקה' },
        { '@type': 'Audience', audienceType: 'ועדי שכונות ומתחמי מגורים' },
      ],
      about: [
        { '@type': 'Thing', name: 'בחירת ועד בית' },
        { '@type': 'Thing', name: 'נציגות הבית המשותף' },
        { '@type': 'Thing', name: 'אסיפת בעלי דירות' },
        { '@type': 'Thing', name: 'ניהול בית משותף' },
        { '@type': 'Thing', name: 'התקנון המצוי לבית משותף' },
        { '@type': 'Thing', name: 'חוק המקרקעין' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isCarSaleAgreementTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'זיכרון דברים למכירת רכב',
        'זיכרון דברים רכב',
        'חוזה מכירת רכב',
        'הסכם מכירת רכב',
        'טופס מכירת רכב יד שנייה',
        'זיכרון דברים רכב דוגמה',
        'מסמך מכירת רכב',
      ],
      keywords: carSaleAgreementSeoKeywords.join(', '),
      isAccessibleForFree: true,
      audience: [
        { '@type': 'Audience', audienceType: 'מוכרים פרטיים של רכב יד שנייה' },
        { '@type': 'Audience', audienceType: 'קונים פרטיים של רכב יד שנייה' },
      ],
      about: [
        { '@type': 'Thing', name: 'זיכרון דברים' },
        { '@type': 'Thing', name: 'מכירת רכב' },
        { '@type': 'Thing', name: 'רכב יד שנייה' },
        { '@type': 'Thing', name: 'העברת בעלות רכב' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isPriceQuoteTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'הצעת מחיר',
        'תבנית הצעת מחיר',
        'טופס הצעת מחיר',
        'הצעת מחיר לדוגמה',
        'הצעת מחיר אונליין',
        'הצעת מחיר עם מע״מ',
        'נוסח הצעת מחיר',
        'הצעת מחיר מקצועית',
      ],
      keywords: priceQuoteSeoKeywords.join(', '),
      isAccessibleForFree: true,
      audience: [
        { '@type': 'Audience', audienceType: 'עצמאים, פרילנסרים ובעלי עסקים קטנים' },
        { '@type': 'Audience', audienceType: 'נותני שירות, יועצים וסוכנויות' },
        { '@type': 'Audience', audienceType: 'קבלנים ובעלי מקצוע בתחום השיפוצים והבנייה' },
        { '@type': 'Audience', audienceType: 'ספקים ועסקים שמוכרים מוצרים בכמות משתנה' },
      ],
      about: [
        { '@type': 'Thing', name: 'הצעת מחיר' },
        { '@type': 'Thing', name: 'תמחור' },
        { '@type': 'Thing', name: 'מע״מ' },
        { '@type': 'Thing', name: 'תנאי תשלום' },
        { '@type': 'Thing', name: 'מסמך מסחרי' },
        { '@type': 'Thing', name: 'הצעה ללקוח' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isCustomerFeedbackTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'טופס משוב לקוחות',
        'סקר שביעות רצון',
        'סקר שביעות רצון לקוחות',
        'שאלון משוב לקוחות',
        'טופס משוב',
        'סקר משוב לקוחות',
        'שאלון שביעות רצון',
        'תבנית סקר שביעות רצון',
      ],
      keywords: customerFeedbackSeoKeywords.join(', '),
      isAccessibleForFree: true,
      inLanguage: 'he-IL',
      audience: [
        { '@type': 'Audience', audienceType: 'עסקים קטנים ובינוניים' },
        { '@type': 'Audience', audienceType: 'חברות שירות, תמיכה וחוויית לקוח' },
        { '@type': 'Audience', audienceType: 'חנויות אונליין וקמעונאות' },
        { '@type': 'Audience', audienceType: 'חברות SaaS וצוותי מוצר' },
        { '@type': 'Audience', audienceType: 'מסעדות, סוכנויות ונותני שירות' },
      ],
      about: [
        { '@type': 'Thing', name: 'משוב לקוחות' },
        { '@type': 'Thing', name: 'סקר שביעות רצון' },
        { '@type': 'Thing', name: 'מדד NPS' },
        { '@type': 'Thing', name: 'שביעות רצון לקוחות (CSAT)' },
        { '@type': 'Thing', name: 'מאמץ הלקוח (CES)' },
        { '@type': 'Thing', name: 'חוויית לקוח' },
        { '@type': 'Thing', name: 'נאמנות לקוחות' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isProductFeedbackTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'סקר משוב מוצר',
        'סקר הערכת פיצ\'רים',
        'שאלון משוב מוצר',
        'סקר שביעות רצון מוצר',
        'משוב משתמשים',
        'קול המשתמש',
        'תבנית סקר משוב מוצר',
        'סקר מוצר ל-SaaS',
      ],
      keywords: productFeedbackSeoKeywords.join(', '),
      isAccessibleForFree: true,
      inLanguage: 'he-IL',
      audience: [
        { '@type': 'Audience', audienceType: 'מנהלי מוצר וצוותי מוצר' },
        { '@type': 'Audience', audienceType: 'חברות SaaS וסטארטאפים' },
        { '@type': 'Audience', audienceType: 'צוותי UX ומחקר משתמשים' },
        { '@type': 'Audience', audienceType: 'צוותי הצלחת לקוח ותמיכה' },
        { '@type': 'Audience', audienceType: 'מייסדים ומנהלי שיווק מוצר' },
      ],
      about: [
        { '@type': 'Thing', name: 'משוב על מוצר' },
        { '@type': 'Thing', name: 'הערכת פיצ\'רים' },
        { '@type': 'Thing', name: 'מדד NPS' },
        { '@type': 'Thing', name: 'התאמה למוצר-שוק (PMF)' },
        { '@type': 'Thing', name: 'מודל Kano' },
        { '@type': 'Thing', name: 'תעדוף פיצ\'רים' },
        { '@type': 'Thing', name: 'מפת דרכים למוצר' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isPatientRegistrationTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'טופס רישום מטופל',
        'טופס קליטת מטופל',
        'טופס רישום מטופל חדש',
        'טופס אינטייק רפואי',
        'טופס פתיחת תיק רפואי',
        'טופס ויתור סודיות רפואית',
        'טופס הסכמה לטיפול',
        'שאלון רפואי למטופל',
      ],
      keywords: patientRegistrationSeoKeywords.join(', '),
      isAccessibleForFree: true,
      inLanguage: 'he-IL',
      audience: [
        { '@type': 'Audience', audienceType: 'מרפאות פרטיות וקליניקות' },
        { '@type': 'Audience', audienceType: 'רופאי שיניים ומרפאות שיניים' },
        { '@type': 'Audience', audienceType: 'פיזיותרפיסטים ומטפלי גוף' },
        { '@type': 'Audience', audienceType: 'פסיכולוגים ומטפלי נפש' },
        { '@type': 'Audience', audienceType: 'מטפלים ברפואה משלימה ודיאטניות' },
      ],
      about: [
        { '@type': 'Thing', name: 'רישום מטופל' },
        { '@type': 'Thing', name: 'קליטת מטופל חדש' },
        { '@type': 'Thing', name: 'אינטייק רפואי' },
        { '@type': 'Thing', name: 'תיק רפואי' },
        { '@type': 'Thing', name: 'ויתור סודיות רפואית' },
        { '@type': 'Thing', name: 'הסכמה מדעת לטיפול' },
        { '@type': 'Thing', name: 'הגנת הפרטיות והמידע הרפואי' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isPrescriptionRefillTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'טופס בקשת חידוש מרשם',
        'טופס חידוש מרשם',
        'בקשת מרשם חוזר',
        'טופס מרשם חוזר',
        'בקשת חידוש תרופה',
      ],
      keywords: prescriptionRefillSeoKeywords.join(', '),
      isAccessibleForFree: true,
      inLanguage: 'he-IL',
      audience: [
        { '@type': 'Audience', audienceType: 'מרפאות קהילה וקליניקות פרטיות' },
        { '@type': 'Audience', audienceType: 'רופאי משפחה ורופאים מטפלים' },
        { '@type': 'Audience', audienceType: 'בתי מרקחת' },
        { '@type': 'Audience', audienceType: 'מוקדי שירות רפואי וצוותי אדמיניסטרציה' },
      ],
      about: [
        { '@type': 'Thing', name: 'חידוש מרשם' },
        { '@type': 'Thing', name: 'מרשם חוזר' },
        { '@type': 'Thing', name: 'תרופות מרשם' },
        { '@type': 'Thing', name: 'שירות רפואי דיגיטלי' },
        { '@type': 'Thing', name: 'סודיות רפואית והגנת מידע' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isParentTeacherTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'טופס בקשת פגישת הורים-מורים',
        'טופס פגישת הורים מורים',
        'טופס תיאום פגישה עם המורה',
        'טופס יום הורים',
        'טופס שיחות הורים',
        'תבנית טופס שיחת הורים',
        'בקשת פגישה עם מחנכת',
        'בקשת פגישה עם רכז שכבה',
      ],
      keywords: parentTeacherSeoKeywords.join(', '),
      isAccessibleForFree: true,
      inLanguage: 'he-IL',
      audience: [
        { '@type': 'Audience', audienceType: 'בתי ספר ומוסדות חינוך' },
        { '@type': 'Audience', audienceType: 'מחנכות, מחנכים ומורים מקצועיים' },
        { '@type': 'Audience', audienceType: 'יועצות חינוכיות ורכזי שכבה' },
        { '@type': 'Audience', audienceType: 'הורים ואפוטרופוסים' },
        { '@type': 'Audience', audienceType: 'צוותי מזכירות וניהול בית ספר' },
      ],
      about: [
        { '@type': 'Thing', name: 'פגישת הורים-מורים' },
        { '@type': 'Thing', name: 'יום הורים' },
        { '@type': 'Thing', name: 'שיחת הורים' },
        { '@type': 'Thing', name: 'תקשורת בית-בית ספר' },
        { '@type': 'Thing', name: 'תיאום פגישות בבית הספר' },
        { '@type': 'Thing', name: 'מעורבות הורים' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isFieldTripTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'טופס אישור הורים לטיול',
        'אישור הורים לטיול',
        'טופס הסכמת הורים',
        'הסכמת הורים לטיול',
        'אישור יציאה לטיול',
        'טופס אישור יציאה לטיול',
        'אישור השתתפות בטיול',
        'תבנית אישור הורים לטיול',
      ],
      keywords: fieldTripSeoKeywords.join(', '),
      isAccessibleForFree: true,
      inLanguage: 'he-IL',
      audience: [
        { '@type': 'Audience', audienceType: 'בתי ספר ומוסדות חינוך' },
        { '@type': 'Audience', audienceType: 'מחנכים, רכזי טיולים וצוותי חינוך' },
        { '@type': 'Audience', audienceType: 'קייטנות, תנועות נוער ומרכזים קהילתיים' },
        { '@type': 'Audience', audienceType: 'הורים ואפוטרופוסים' },
        { '@type': 'Audience', audienceType: 'צוותי מזכירות וניהול בית ספר' },
      ],
      about: [
        { '@type': 'Thing', name: 'אישור הורים לטיול' },
        { '@type': 'Thing', name: 'טיול בית ספר' },
        { '@type': 'Thing', name: 'הצהרת בריאות' },
        { '@type': 'Thing', name: 'בטיחות בטיולים' },
        { '@type': 'Thing', name: 'חתימת הורה דיגיטלית' },
        { '@type': 'Thing', name: 'אישור השתתפות' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isWorkCompletionTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'טופס אישור על ביצוע עבודה',
        'אישור ביצוע עבודה',
        'אישור השלמת עבודה',
        'אישור סיום עבודה',
        'תעודת גמר',
        'טופס מסירת עבודה',
        'אישור מסירה וקבלה',
        'תבנית אישור ביצוע עבודה',
      ],
      keywords: workCompletionSeoKeywords.join(', '),
      isAccessibleForFree: true,
      audience: [
        { '@type': 'Audience', audienceType: 'חשמלאים, אינסטלטורים ושיפוצניקים' },
        { '@type': 'Audience', audienceType: 'הנדימנים, מתקינים וטכנאים' },
        { '@type': 'Audience', audienceType: 'קבלני משנה ונותני שירות בשטח' },
        { '@type': 'Audience', audienceType: 'פרילנסרים ועצמאים' },
      ],
      about: [
        { '@type': 'Thing', name: 'אישור על ביצוע עבודה' },
        { '@type': 'Thing', name: 'תעודת גמר' },
        { '@type': 'Thing', name: 'אישור מסירה וקבלה' },
        { '@type': 'Thing', name: 'הוכחת ביצוע עבודה' },
        { '@type': 'Thing', name: 'חתימה אלקטרונית על מסירת עבודה' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isAlumniFeedbackTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'טופס משוב לבוגרים',
        'טופס משוב והצעות לבוגרים',
        'סקר בוגרים',
        'שאלון בוגרים',
        'סקר שביעות רצון בוגרים',
        'משוב בוגרים',
        'שאלון משוב לבוגרים',
        'תבנית סקר בוגרים',
      ],
      keywords: alumniFeedbackSeoKeywords.join(', '),
      isAccessibleForFree: true,
      audience: [
        { '@type': 'Audience', audienceType: 'אגודות וארגוני בוגרים' },
        { '@type': 'Audience', audienceType: 'אוניברסיטאות, מכללות ובתי ספר' },
        { '@type': 'Audience', audienceType: 'מרכזי קריירה ויחידות קשרי בוגרים' },
        { '@type': 'Audience', audienceType: 'עמותות וקהילות מקצועיות' },
      ],
      about: [
        { '@type': 'Thing', name: 'משוב בוגרים' },
        { '@type': 'Thing', name: 'סקר שביעות רצון בוגרים' },
        { '@type': 'Thing', name: 'מדד המלצה נטו (NPS)' },
        { '@type': 'Thing', name: 'מעורבות וקהילת בוגרים' },
        { '@type': 'Thing', name: 'איסוף הצעות לשיפור' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isGamingTournamentTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'טופס הרשמה לטורניר גיימינג',
        'טופס הרשמה לטורניר אי-ספורט',
        'טופס רישום לטורניר',
        'טופס הרשמה לקבוצת גיימינג',
        'הרשמה לטורניר אונליין',
        'טופס הרשמה לטורניר LAN',
        'שאלון הרשמה לטורניר',
        'תבנית טופס הרשמה לטורניר',
      ],
      keywords: gamingTournamentSeoKeywords.join(', '),
      isAccessibleForFree: true,
      audience: [
        { '@type': 'Audience', audienceType: 'מארגני טורנירי גיימינג ואי-ספורט' },
        { '@type': 'Audience', audienceType: 'קהילות דיסקורד ומועדוני אי-ספורט' },
        { '@type': 'Audience', audienceType: 'בתי ספר, תנועות נוער ומתנ"סים' },
        { '@type': 'Audience', audienceType: 'מותגים ומפיקים שמריצים תחרויות קהילתיות' },
      ],
      about: [
        { '@type': 'Thing', name: 'הרשמה לטורניר גיימינג' },
        { '@type': 'Thing', name: 'אי-ספורט ותחרויות וידאו' },
        { '@type': 'Thing', name: 'ניהול קבוצות והרכבי שחקנים' },
        { '@type': 'Thing', name: 'פורמטים של טורניר ושיבוץ' },
        { '@type': 'Thing', name: 'אישור הורה לקטינים וכללי הגינות' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isPoliticalPetitionTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'טופס עצומה פוליטית',
        'טופס עצומה',
        'עצומה דיגיטלית',
        'טופס איסוף חתימות',
        'עצומה אונליין',
        'טופס תמיכה ציבורית',
        'פנייה לנבחרי ציבור',
        'תבנית עצומה',
      ],
      keywords: politicalPetitionSeoKeywords.join(', '),
      isAccessibleForFree: true,
      inLanguage: 'he-IL',
      audience: [
        { '@type': 'Audience', audienceType: 'מטות קמפיין ופעילים חברתיים' },
        { '@type': 'Audience', audienceType: 'ועדי תושבים ויוזמות קהילתיות' },
        { '@type': 'Audience', audienceType: 'עמותות וארגוני חברה אזרחית' },
        { '@type': 'Audience', audienceType: 'מובילי מאבקים ציבוריים ופניות לנבחרי ציבור' },
      ],
      about: [
        { '@type': 'Thing', name: 'עצומה פוליטית ולחץ ציבורי' },
        { '@type': 'Thing', name: 'איסוף חתימות ופרטי קשר אונליין' },
        { '@type': 'Thing', name: 'הזכות לפנות לרשויות ולנבחרי ציבור' },
        { '@type': 'Thing', name: 'עצומה מול עתירה לבג״ץ והצעת חוק' },
        { '@type': 'Thing', name: 'פרטיות וניהול מאגר חתימות' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isGamingPreferencesTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'טופס העדפות משחק',
        'סקר העדפות שחקנים',
        'טופס משוב גיימרים',
        'שאלון העדפות גיימינג',
        'טופס פידבק לשחקנים',
        'טופס הצעות לשיפור משחק',
        'סקר משוב למשחק',
        'תבנית סקר העדפות גיימרים',
      ],
      keywords: gamingPreferencesSeoKeywords.join(', '),
      isAccessibleForFree: true,
      inLanguage: 'he-IL',
      audience: [
        { '@type': 'Audience', audienceType: 'סטודיו פיתוח משחקים ומפתחים עצמאיים' },
        { '@type': 'Audience', audienceType: 'מנהלי מוצר וצוותי UX ו-Game Design' },
        { '@type': 'Audience', audienceType: 'מנהלי קהילה וארגוני אי-ספורט' },
        { '@type': 'Audience', audienceType: 'צוותי שיווק במשחקים וסטרימרים' },
      ],
      about: [
        { '@type': 'Thing', name: 'העדפות משחק ומשוב שחקנים' },
        { '@type': 'Thing', name: 'מודל מניעי הגיימרים' },
        { '@type': 'Thing', name: 'פילוח לפי פלטפורמה וסוגה' },
        { '@type': 'Thing', name: 'מדד המלצה (NPS) למשחק' },
        { '@type': 'Thing', name: 'הצעות לשיפור ופיתוח מוצר' },
        { '@type': 'Thing', name: 'מעורבות קהילת גיימרים' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isGameBetaTesterTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'טופס הרשמה לבודקי בטא',
        'טופס בודקי בטא למשחק',
        'טופס מועמדות לבטא',
        'טופס פלייטסט',
        'טופס הרשמה לבטא סגורה',
        'גיוס בודקי בטא',
        'תבנית טופס בטא טסטרים',
      ],
      keywords: gameBetaTesterSeoKeywords.join(', '),
      isAccessibleForFree: true,
      inLanguage: 'he-IL',
      audience: [
        { '@type': 'Audience', audienceType: 'אולפני משחקים ומפתחי אינדי' },
        { '@type': 'Audience', audienceType: 'צוותי מוצר, QA ובדיקות' },
        { '@type': 'Audience', audienceType: 'מנהלי קהילה וארגוני אי-ספורט' },
        { '@type': 'Audience', audienceType: 'מפיצי משחקים ופלטפורמות גיימינג' },
      ],
      about: [
        { '@type': 'Thing', name: 'גיוס בודקי בטא למשחק' },
        { '@type': 'Thing', name: 'בטא סגורה ובטא פתוחה' },
        { '@type': 'Thing', name: 'פלייטסט ובדיקות טרום-השקה' },
        { '@type': 'Thing', name: 'Early Access' },
        { '@type': 'Thing', name: 'הסכם סודיות (NDA) בבדיקות משחק' },
        { '@type': 'Thing', name: 'בדיקות איכות (QA) למשחק' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isGameMerchTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        "טופס הזמנת מרצ' גיימינג",
        "טופס מכירת מרצ'",
        'טופס הזמנת מוצרים ממותגים',
        'טופס מכירת חולצות גיימינג',
        'טופס הזמנה לחנות מרצ׳',
        'טופס מכירה לסטרימרים',
        'תבנית טופס הזמנת מרצ׳',
      ],
      keywords: gameMerchSeoKeywords.join(', '),
      isAccessibleForFree: true,
      inLanguage: 'he-IL',
      audience: [
        { '@type': 'Audience', audienceType: 'מפתחי משחקים, סטודיואים וחנויות מרצ׳' },
        { '@type': 'Audience', audienceType: 'סטרימרים ויוצרי תוכן בגיימינג' },
        { '@type': 'Audience', audienceType: 'קבוצות אי-ספורט וקהילות גיימינג' },
        { '@type': 'Audience', audienceType: 'מארגני טורנירים ואירועי גיימינג' },
      ],
      about: [
        { '@type': 'Thing', name: 'מכירת מרצ׳ גיימינג' },
        { '@type': 'Thing', name: 'טופס הזמנת מוצרים ממותגים' },
        { '@type': 'Thing', name: 'מרצ׳ לאיספורט' },
        { '@type': 'Thing', name: 'הזמנה מוקדמת (pre-order) של מרצ׳' },
        { '@type': 'Thing', name: 'איסוף פרטי משלוח והזמנה' },
        { '@type': 'Thing', name: 'שיפור המרות בטופס הזמנה' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isProductReviewTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'טופס חוות דעת על מוצר',
        'טופס ביקורת מוצר',
        'טופס דירוג מוצר',
        'שאלון שביעות רצון ממוצר',
        'טופס איסוף ביקורות',
        'טופס חוות דעת לקוחות',
        'תבנית טופס ביקורות מוצר',
      ],
      keywords: productReviewSeoKeywords.join(', '),
      isAccessibleForFree: true,
      inLanguage: 'he-IL',
      audience: [
        { '@type': 'Audience', audienceType: 'חנויות אונליין ואתרי איקומרס' },
        { '@type': 'Audience', audienceType: 'מותגי מכירה ישירה לצרכן (D2C)' },
        { '@type': 'Audience', audienceType: 'מנהלי מוצר ומנהלי קטלוג' },
        { '@type': 'Audience', audienceType: 'צוותי שיווק וחוויית לקוח' },
      ],
      about: [
        { '@type': 'Thing', name: 'חוות דעת על מוצר' },
        { '@type': 'Thing', name: 'דירוג וביקורות מוצר' },
        { '@type': 'Thing', name: 'הוכחה חברתית במסחר אלקטרוני' },
        { '@type': 'Thing', name: 'איסוף תמונות מלקוחות' },
        { '@type': 'Thing', name: 'שביעות רצון לקוחות' },
        { '@type': 'Thing', name: 'שיפור המרות באמצעות ביקורות' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isPatientSatisfactionTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'סקר שביעות רצון מטופלים בעברית',
        'שאלון שביעות רצון מטופלים',
        'סקר חווית מטופל',
        'סקר HCAHPS בעברית',
        'סקר NPS למטופלים',
        'סקר שביעות רצון מרפאה',
        'סקר שביעות רצון בית חולים',
        'תבנית סקר שביעות רצון מטופלים',
      ],
      keywords: patientSatisfactionSeoKeywords.join(', '),
      isAccessibleForFree: true,
      audience: [
        { '@type': 'Audience', audienceType: 'מרפאות וקופות חולים' },
        { '@type': 'Audience', audienceType: 'בתי חולים ומחלקות אשפוז' },
        { '@type': 'Audience', audienceType: 'מרפאות שיניים ומכונים רפואיים' },
        { '@type': 'Audience', audienceType: 'שירותי טל-רפואה וצוותי בריאות הנפש' },
      ],
      about: [
        { '@type': 'Thing', name: 'שביעות רצון מטופלים' },
        { '@type': 'Thing', name: 'חווית מטופל' },
        { '@type': 'Thing', name: 'מסגרת HCAHPS' },
        { '@type': 'Thing', name: 'מדד המלצה נטו (NPS)' },
        { '@type': 'Thing', name: 'איכות שירות רפואי' },
        { '@type': 'Thing', name: 'סודיות רפואית ופרטיות' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isGarbageCollectionTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'טופס בקשת פינוי אשפה',
        'בקשת פינוי אשפה',
        'טופס פינוי גזם',
        'טופס פינוי פסולת גושית',
        'טופס פינוי מחזור',
        'בקשת פינוי פסולת',
        'טופס תיאום פינוי אשפה',
        'תבנית טופס פינוי אשפה',
      ],
      keywords: garbageCollectionSeoKeywords.join(', '),
      isAccessibleForFree: true,
      audience: [
        { '@type': 'Audience', audienceType: 'רשויות מקומיות ומחלקות תברואה' },
        { '@type': 'Audience', audienceType: 'ועדי בתים ונציגי דיירים' },
        { '@type': 'Audience', audienceType: 'חברות ניהול ואחזקת נכסים' },
        { '@type': 'Audience', audienceType: 'עסקים שזקוקים לפינוי פסולת מסודר' },
      ],
      about: [
        { '@type': 'Thing', name: 'פינוי אשפה' },
        { '@type': 'Thing', name: 'פינוי גזם' },
        { '@type': 'Thing', name: 'פינוי פסולת גושית' },
        { '@type': 'Thing', name: 'פינוי פסולת למחזור' },
        { '@type': 'Thing', name: 'תיאום מועד איסוף' },
        { '@type': 'Thing', name: 'בקשת שירות עירוני' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isProductReturnTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'טופס החזרה והחלפה של מוצר',
        'טופס החזרת מוצר',
        'טופס החלפת מוצר',
        'בקשת החזרת מוצר',
        'טופס ביטול עסקה והחזר כספי',
        'טופס החזרות לחנות אונליין',
        'מדיניות החזרות והחלפות',
        'תבנית טופס החזרת מוצר',
      ],
      keywords: productReturnSeoKeywords.join(', '),
      isAccessibleForFree: true,
      audience: [
        { '@type': 'Audience', audienceType: 'חנויות אונליין ואתרי איקומרס' },
        { '@type': 'Audience', audienceType: 'מותגים ויבואנים' },
        { '@type': 'Audience', audienceType: 'רשתות קמעונאיות וחנויות פיזיות' },
        { '@type': 'Audience', audienceType: 'צוותי שירות לקוחות ותפעול' },
      ],
      about: [
        { '@type': 'Thing', name: 'החזרת מוצר' },
        { '@type': 'Thing', name: 'החלפת מוצר' },
        { '@type': 'Thing', name: 'החזר כספי' },
        { '@type': 'Thing', name: 'ביטול עסקה' },
        { '@type': 'Thing', name: 'מדיניות החזרות' },
        { '@type': 'Thing', name: 'שירות לקוחות באיקומרס' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isNdaTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'הסכם סודיות',
        'הסכם סודיות NDA',
        'טופס NDA',
        'מסמך NDA',
        'הסכם סודיות לדוגמא',
        'תבנית הסכם סודיות',
        'הסכם אי-גילוי',
        'הסכם שמירת סודיות',
      ],
      keywords: ndaSeoKeywords.join(', '),
      isAccessibleForFree: true,
      audience: [
        { '@type': 'Audience', audienceType: 'חברות, סטארטאפים ויזמים' },
        { '@type': 'Audience', audienceType: 'יועצים, סוכנויות ופרילנסרים' },
        { '@type': 'Audience', audienceType: 'צוותי פיתוח עסקי, מכירות ורכש' },
        { '@type': 'Audience', audienceType: 'צוותים משפטיים ומשאבי אנוש' },
      ],
      about: [
        { '@type': 'Thing', name: 'הסכם סודיות' },
        { '@type': 'Thing', name: 'NDA' },
        { '@type': 'Thing', name: 'הסכם סודיות חד-צדדי והדדי' },
        { '@type': 'Thing', name: 'מידע סודי וסודות מסחריים' },
        { '@type': 'Thing', name: 'הסכם אי-תחרות' },
        { '@type': 'Thing', name: 'חתימה דיגיטלית על הסכם סודיות' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isDiscSurveyTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'שאלון DISC',
        'שאלון DISC בעברית',
        'מבחן DISC',
        'אבחון DISC',
        'מודל DISC',
        'תבנית שאלון DISC',
        'שאלון סגנונות התנהגות',
        'מבחן סגנון אישי לעבודה',
      ],
      keywords: discSurveySeoKeywords.join(', '),
      isAccessibleForFree: true,
      audience: [
        { '@type': 'Audience', audienceType: 'צוותי משאבי אנוש ומגייסים' },
        { '@type': 'Audience', audienceType: 'מנהלים ומובילי צוותים' },
        { '@type': 'Audience', audienceType: 'יועצים ארגוניים ומאמנים' },
        { '@type': 'Audience', audienceType: 'מחלקות למידה ופיתוח' },
      ],
      about: [
        { '@type': 'Thing', name: 'שאלון DISC' },
        { '@type': 'Thing', name: 'מודל DISC' },
        { '@type': 'Thing', name: 'סגנונות התנהגות' },
        { '@type': 'Thing', name: 'תקשורת בין-אישית בצוות' },
        { '@type': 'Thing', name: 'גיוס ופיתוח עובדים' },
        { '@type': 'Thing', name: 'מודעות עצמית ובניית צוות' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isWorkLogTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'יומן עבודה דיגיטלי',
        'יומן עבודה למילוי מהנייד',
        'טופס יומן עבודה',
        'תבנית יומן עבודה',
        'דוח עבודה דיגיטלי',
        'דוח שטח דיגיטלי',
        'דוח תקלות דיגיטלי',
        'יומן עבודה לאנשי שטח',
        'יומן עבודה אונליין',
      ],
      keywords: workLogSeoKeywords.join(', '),
      isAccessibleForFree: true,
      audience: [
        { '@type': 'Audience', audienceType: 'טכנאים, מתקינים ואנשי שטח' },
        { '@type': 'Audience', audienceType: 'קבלנים וצוותי בנייה ושיפוצים' },
        { '@type': 'Audience', audienceType: 'חברות שירות, אחזקה וניקיון' },
      ],
      about: [
        { '@type': 'Thing', name: 'יומן עבודה דיגיטלי' },
        { '@type': 'Thing', name: 'דוח עבודה לאנשי שטח' },
        { '@type': 'Thing', name: 'דיווח שעות וחומרים בשטח' },
        { '@type': 'Thing', name: 'יומן עבודה ריק להדפסה' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isEmploymentAgreementTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'הסכם עבודה אישי',
        'חוזה עבודה לדוגמה',
        'תבנית חוזה העסקה',
        'הסכם העסקה אישי',
        'נוסח הסכם עבודה',
        'חוזה העסקה דיגיטלי',
        'הודעה לעובד על תנאי עבודה',
      ],
      keywords: employmentAgreementSeoKeywords.join(', '),
      isAccessibleForFree: true,
      inLanguage: 'he-IL',
      audience: [
        { '@type': 'Audience', audienceType: 'מעסיקים ובעלי עסקים' },
        { '@type': 'Audience', audienceType: 'מנהלי משאבי אנוש' },
      ],
      about: [
        { '@type': 'Thing', name: 'הסכם עבודה אישי' },
        { '@type': 'Thing', name: 'חוזה העסקה' },
        { '@type': 'Thing', name: 'חוק הודעה לעובד ולמועמד לעבודה' },
        { '@type': 'Thing', name: 'תנאי העסקה' },
        { '@type': 'Thing', name: 'זכויות עובד' },
        { '@type': 'Thing', name: 'קליטת עובד חדש' },
      ],
      citation: [
        {
          '@type': 'Legislation',
          name: 'חוק הודעה לעובד ולמועמד לעבודה (תנאי עבודה והליכי מיון וקבלה לעבודה), התשס"ב-2002',
          url: 'https://www.nevo.co.il/law_html/law00/71702.htm',
        },
        {
          '@type': 'Legislation',
          name: 'חוק הגנת השכר, התשי"ח-1958',
          url: 'https://www.nevo.co.il/law_html/law01/090_001.htm',
        },
        {
          '@type': 'Legislation',
          name: 'חוק שעות עבודה ומנוחה, התשי"א-1951',
          url: 'https://www.nevo.co.il/law_html/law01/P225_001.htm',
        },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isEmployeeOnboardingTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'טופס קליטת עובד חדש',
        'טופס עובד חדש',
        'תבנית קליטת עובד',
        'טופס onboarding',
        'טופס קליטה למעסיקים',
        'טופס פרטי עובד',
      ],
      keywords: employeeOnboardingSeoKeywords.join(', '),
      isAccessibleForFree: true,
      inLanguage: 'he-IL',
      audience: [
        { '@type': 'Audience', audienceType: 'מנהלי משאבי אנוש וצוותי HR' },
        { '@type': 'Audience', audienceType: 'בעלי עסקים קטנים ובינוניים' },
        { '@type': 'Audience', audienceType: 'אדמיניסטרציה ותפעול' },
        { '@type': 'Audience', audienceType: 'עמותות, רשתות וחברות טכנולוגיה' },
      ],
      about: [
        { '@type': 'Thing', name: 'קליטת עובד חדש' },
        { '@type': 'Thing', name: 'טופס קליטת עובד' },
        { '@type': 'Thing', name: 'איסוף פרטי עובד ללא חתימה' },
        { '@type': 'Thing', name: 'תהליכי משאבי אנוש וגיוס' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isRentalAgreementTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'חוזה שכירות',
        'הסכם שכירות',
        'חוזה שכירות לדוגמה',
        'נוסח הסכם שכירות',
        'חוזה שכירות למגורים',
        'חוזה שכירות מסחרי',
        'חוזה שכירות דיגיטלי',
      ],
      keywords: rentalAgreementJsonLdKeywords.value.join(', '),
      isAccessibleForFree: true,
      inLanguage: 'he-IL',
      audience: [
        { '@type': 'Audience', audienceType: 'בעלי דירות ומשקיעי נדל"ן' },
        { '@type': 'Audience', audienceType: 'מתווכים ומנהלי נכסים' },
        { '@type': 'Audience', audienceType: 'בעלי עסקים בשכירות מסחרית' },
        { '@type': 'Audience', audienceType: 'שוכרי דירה ושטח מסחרי' },
      ],
      about: [
        { '@type': 'Thing', name: 'הסכם שכירות' },
        { '@type': 'Thing', name: 'חוזה שכירות' },
        { '@type': 'Thing', name: 'שכירות למגורים' },
        { '@type': 'Thing', name: 'שכירות מסחרית' },
        { '@type': 'Thing', name: 'פיקדון ובטוחות' },
        { '@type': 'Thing', name: 'חתימה דיגיטלית על חוזה' },
      ],
      citation: [
        {
          '@type': 'Legislation',
          name: 'חוק השכירות והשאילה (תיקון) התשע"ז-2017 - "חוק שכירות הוגנת"',
          url: 'https://www.gov.il/he/pages/rent_law',
        },
        {
          '@type': 'WebPage',
          name: 'השכרת דירה - מידע למשכיר - כל זכות',
          url: 'https://www.kolzchut.org.il/he/השכרת_דירה_-_מידע_למשכיר',
        },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isAlumniCareerSurveyTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      alternateName: [
        'סקר פיתוח קריירה לבוגרים',
        'סקר בוגרים',
        'תבנית סקר בוגרים',
        'סקר תעסוקת בוגרים',
        'שאלון בוגרים',
        'סקר יעד ראשוני',
        'סקר השמת בוגרים',
        'דוגמה לסקר בוגרים',
      ],
      keywords: alumniCareerSurveySeoKeywords.join(', '),
      isAccessibleForFree: true,
      audience: [
        { '@type': 'Audience', audienceType: 'אוניברסיטאות, מכללות ובתי ספר מקצועיים' },
        { '@type': 'Audience', audienceType: 'מרכזי קריירה ויחידות קשרי בוגרים' },
        { '@type': 'Audience', audienceType: 'עמותות וארגוני בוגרים' },
        { '@type': 'Audience', audienceType: 'חוקרי מעקב בוגרים ותעסוקה' },
      ],
      about: [
        { '@type': 'Thing', name: 'סקר פיתוח קריירה לבוגרים' },
        { '@type': 'Thing', name: 'סקר יעד ראשוני (First-Destination Survey)' },
        { '@type': 'Thing', name: 'שיעור ידיעה (Knowledge Rate)' },
        { '@type': 'Thing', name: 'מעקב תעסוקת בוגרים' },
        { '@type': 'Thing', name: 'קשרי בוגרים' },
        { '@type': 'Thing', name: 'שביעות רצון תעסוקתית' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  if (isFirearmsHealthDeclarationTemplate.value) {
    return {
      ...baseSchema,
      '@type': ['CreativeWork', 'DigitalDocument'],
      name: 'טופס הצהרת בריאות לנשק | תבנית למילוי ולחתימת רופא בעברית',
      alternateName: [
        'טופס הצהרת בריאות לנשק',
        'הצהרת בריאות לרישיון נשק',
        'הצהרת בריאות לנשק',
        'טופס בריאות רישיון נשק',
        'הצהרת בריאות וכשירות רפואית',
        'הצהרת בריאות לנשק בחתימת רופא',
      ],
      keywords: 'טופס הצהרת בריאות לנשק, הצהרת בריאות לרישיון נשק, הצהרת בריאות וכשירות רפואית, הצהרת בריאות לנשק בחתימת רופא, חידוש רישיון כלי ירייה',
      isAccessibleForFree: true,
      audience: [
        { '@type': 'Audience', audienceType: 'מבקשי רישיון כלי ירייה פרטי' },
        { '@type': 'Audience', audienceType: 'מטווחים, חברות אבטחה ומעסיקים' },
        { '@type': 'Audience', audienceType: 'רופאי משפחה הממלאים את חלק הרופא' },
      ],
      about: [
        { '@type': 'Thing', name: 'הצהרת בריאות לרישיון נשק' },
        { '@type': 'Thing', name: 'כשירות רפואית להחזקת נשק' },
        { '@type': 'Thing', name: 'רישיון כלי ירייה פרטי' },
        { '@type': 'Thing', name: 'אגף רישוי כלי ירייה' },
      ],
      potentialAction: [
        {
          '@type': 'CreateAction',
          name: templateFillCtaLabel.value,
          target: {
            '@type': 'EntryPoint',
            urlTemplate: templateCanonicalUrl.value,
          },
        },
      ],
    }
  }

  // An owned guide to an official form: the same author as the byline.
  if (isOwnedOfficialFormGuideTemplate.value) {
    return { ...baseSchema, author: templateGuideAuthorJsonLd.value }
  }

  if (!isForm101Template.value) {
    return baseSchema
  }

  return {
    ...baseSchema,
    '@type': ['CreativeWork', 'DigitalDocument'],
    name: 'טופס 101 להדפסה - PDF רשמי והכוונה למעסיק',
    alternateName: [
      'טופס 101',
      'טופס 101 דיגיטלי',
      'טופס 101 מקוון',
      'טופס 101 למילוי',
      'טופס 101 PDF',
      'טופס 101 להדפסה',
      'טופס 101 רשות המסים',
      'כרטיס עובד ובקשה להקלה ולתיאום מס',
    ],
    keywords: 'טופס 101, כרטיס עובד, PDF רשמי, הורדה חינם, הגשה למעסיק',
    isAccessibleForFree: true,
    audience: [
      { '@type': 'Audience', audienceType: 'עובדים שכירים' },
      { '@type': 'Audience', audienceType: 'מעסיקים וחשבות שכר' },
      { '@type': 'Audience', audienceType: 'מקבלי קצבת פנסיה' },
    ],
    citation: [
      {
        '@type': 'WebPage',
        name: 'טופס 101 באתר gov.il',
        url: 'https://www.gov.il/he/service/itc101',
      },
      {
        '@type': 'WebPage',
        name: 'טופס 101 להדפסה PDF',
        url: 'https://www.gov.il/BlobFolder/service/itc101/he/Service_Pages_Income_tax_annual-report-2024_itc101.pdf',
      },
      {
        '@type': 'WebPage',
        name: 'טופס 101 בכל-זכות',
        url: 'https://www.kolzchut.org.il/he/טופס_101',
      },
    ],
    about: [
      { '@type': 'Thing', name: 'טופס 101' },
      { '@type': 'Thing', name: 'כרטיס עובד' },
      { '@type': 'Thing', name: 'תיאום מס' },
      { '@type': 'Thing', name: 'טפסי משאבי אנוש' },
    ],
    ...(templateDownloadAbsoluteUrl.value
      ? {
          encoding: {
            '@type': 'MediaObject',
            name: 'טופס 101 PDF להדפסה',
            contentUrl: templateDownloadAbsoluteUrl.value,
            encodingFormat: 'application/pdf',
          },
          potentialAction: [
            {
              '@type': 'DownloadAction',
              name: templateDownloadLabel.value,
              target: {
                '@type': 'EntryPoint',
                urlTemplate: templateDownloadAbsoluteUrl.value,
                encodingType: 'application/pdf',
              },
            },
            {
              '@type': 'ReadAction',
              name: templateFillCtaLabel.value,
              target: {
                '@type': 'EntryPoint',
                urlTemplate: 'https://formy.co.il/solutions/hr-forms-and-recruitment',
              },
            },
          ],
        }
      : {}),
  }
})

const form116HowToJsonLd = computed(() => {
  if (!isForm116Template.value || !templateCanonicalUrl.value) {
    return null
  }

  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-fill-form-116`,
    // Rendered visibly as the steps box, so it must say only what the sourced
    // copy says (gov.il/he/service/tax-coordination-online, updated 03.11.2026,
    // read 2026-11-05).
    // Its name differs from the "איך מבצעים תיאום מס" H2 to avoid a duplicate heading.
    name: 'איך עורכים תיאום מס מקוון - 5 שלבים',
    description: 'תיאום מס לשנת המס 2026 עורכים ללא תשלום באתר רשות המסים, או מול פקיד השומה. טופס 116, "בקשה להקלה ולתיאום בחישוב ניכויי המס", הוא גם הטופס המודפס שנשלח לפקיד השומה. טופס 116א הוא טופס נפרד, לזיכוי ממס בגין קרוב עם מוגבלות.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    supply: [
      { '@type': 'HowToSupply', name: 'מספרי תיקי הניכויים של כל המעסיקים או המשלמים' },
      { '@type': 'HowToSupply', name: 'תלוש שכר או קצבה מכל משלם' },
      { '@type': 'HowToSupply', name: 'מסמכים לכל הקלה שמבקשים' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'מכינים את הנתונים והמסמכים',
        text: 'מכינים את מספרי תיקי הניכויים של כל המעסיקים או המשלמים, רצוי תלוש שכר או קצבה מכל משלם, ומסמכים לכל הקלה שמבקשים. תבנית דיגיטלית עוזרת לרכז אותם מראש במקום אחד (צירוף מסמכים ממסלול לייט).',
      },
      {
        '@type': 'HowToStep',
        name: 'נרשמים ומזדהים באזור האישי',
        text: 'נכנסים לשירות "עריכת תיאום מס באופן מקוון" באתר רשות המסים. השירות ניתן ללא תשלום, ודורש רישום והזדהות באזור האישי.',
      },
      {
        '@type': 'HowToStep',
        name: 'מדווחים על ההכנסות הצפויות',
        text: 'מדווחים על ההכנסות הצפויות בשנה מכל משכורת, קצבה או הכנסה אחרת, והמערכת מחשבת את ההכנסה השנתית הצפויה. בקשה שלא הסתיימה נשמרת כטיוטה.',
      },
      {
        '@type': 'HowToStep',
        name: 'בוחרים הקלות במס',
        text: 'בוחרים את ההקלות שמבקשים, כמו נקודות זיכוי בעד ילדים, עולה חדש, חייל משוחרר, תואר אקדמי או יישוב מזכה, ומעלים מסמכים שתומכים בבקשה כשצריך.',
      },
      {
        '@type': 'HowToStep',
        name: 'מקבלים אישור ומוסרים אותו לכל משלם',
        text: 'חלק מהאישורים מופקים מיד באזור האישי, ואחרים עוברים לבדיקה ומתקבלים תוך כמה ימי עבודה. את האישורים מוסרים לכל מעסיק או משלם, והם מעדכנים לפיהם את הניכוי בתלוש. מי שאינו יכול לערוך תיאום מקוון פונה לפקיד השומה באזור המגורים, בתור שנקבע מראש.',
      },
    ],
  }
})

const form116ServiceJsonLd = computed(() => {
  if (!isForm116Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'Service',
    '@id': `${templateCanonicalUrl.value}#service`,
    name: 'תבנית Formy לאיסוף נתונים לתיאום מס',
    serviceType: 'תבנית דיגיטלית בעברית לאיסוף מקורות הכנסה לקראת תיאום מס',
    provider: {
      '@type': 'Organization',
      name: 'Formy',
      url: 'https://formy.co.il',
    },
    areaServed: { '@type': 'Country', name: 'ישראל' },
    availableLanguage: [{ '@type': 'Language', name: 'עברית', alternateName: 'he-IL' }],
    audience: [
      { '@type': 'Audience', audienceType: 'עובדים שכירים עם מספר מעסיקים' },
      { '@type': 'Audience', audienceType: 'מקבלי קצבה לצד משכורת או מכמה משלמים' },
      { '@type': 'Audience', audienceType: 'רואי חשבון ויועצי מס שאוספים נתונים מלקוחות' },
      { '@type': 'Audience', audienceType: 'מעסיקים, חשבות שכר ומנהלי משאבי אנוש' },
      { '@type': 'Audience', audienceType: 'עולים חדשים, חיילים משוחררים ותושבי יישוב מזכה' },
    ],
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'ILS',
      availability: 'https://schema.org/InStock',
      url: templateCanonicalUrl.value,
    },
    termsOfService: 'https://formy.co.il/terms-conditions',
    hoursAvailable: {
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
      opens: '00:00',
      closes: '23:59',
    },
  }
})

const form116GovernmentServiceJsonLd = computed(() => {
  if (!isForm116Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'GovernmentService',
    '@id': `${templateCanonicalUrl.value}#gov-service`,
    name: 'עריכת תיאום מס',
    serviceType: 'תיאום מס והקלות בחישוב ניכויי המס לשכירים, למקבלי קצבה ולבעלי עסק זעיר',
    url: 'https://www.gov.il/he/service/tax-coordination-online',
    inLanguage: 'he-IL',
    provider: {
      '@type': 'GovernmentOrganization',
      name: 'רשות המסים בישראל',
      url: 'https://www.gov.il/he/departments/israel_tax_authority',
    },
    areaServed: { '@type': 'Country', name: 'ישראל' },
    audience: [
      { '@type': 'Audience', audienceType: 'יחידים תושבי ישראל החייבים במס הכנסה' },
    ],
    availableChannel: [
      {
        '@type': 'ServiceChannel',
        name: 'מערכת תיאום מס מקוון באזור האישי',
        serviceUrl: 'https://www.gov.il/he/service/tax-coordination-online',
      },
      {
        '@type': 'ServiceChannel',
        name: 'טופס 116 מודפס לפקיד השומה באזור המגורים',
        serviceUrl: 'https://www.gov.il/he/service/tax-coordination-online',
      },
    ],
    termsOfService: 'https://www.gov.il/he/departments/israel_tax_authority',
    isRelatedTo: [
      { '@type': 'GovernmentService', name: 'טופס 101 - כרטיס עובד' },
      { '@type': 'GovernmentService', name: 'אישור תיאום מס' },
    ],
  }
})

const form116ItemListJsonLd = computed(() => {
  if (!isForm116Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי מדריך טופס 116',
    numberOfItems: form116PageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: form116PageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
      description: section.description,
    })),
  }
})

const form116DefinedTermSetJsonLd = computed(() => {
  if (!isForm116Template.value || !templateCanonicalUrl.value) {
    return null
  }
  const baseId = `${templateCanonicalUrl.value}#form-116-glossary`
  return {
    '@type': 'DefinedTermSet',
    '@id': baseId,
    name: 'מילון מונחים - תיאום מס וטופס 116',
    inLanguage: 'he-IL',
    // The visible glossary (#form-116-glossary) term for term. The page
    // override's glossary replaces these terms at runtime; keep the two in step.
    hasDefinedTerm: [
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-teum-mas`,
        name: 'תיאום מס',
        description: 'חישוב של רשות המסים, לבקשת מי שיש לו כמה משלמים או שזכאי להקלות, שקובע את שיעור הניכוי אצל כל מעסיק או משלם.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-ishur-teum-mas`,
        name: 'אישור תיאום מס',
        description: 'האישור שרשות המסים מפיקה לכל מעסיק או משלם, עם הניכוי שנקבע לו לשנת המס.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-maasik-ikari`,
        name: 'מעסיק עיקרי',
        description: 'לפי ההנחיות בטופס 116, המעסיק שמשלם את המשכורת העיקרית. כשאין משכורת קבועה, משלם הקצבה הקבועה.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-mas-mirbi`,
        name: 'מס מרבי',
        description: 'הניכוי בשיעור המס הגבוה ביותר, 47% ב-2026, שמנכה משלם שאינו העיקרי כשאין תיאום מס.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-kibua-zchuyot`,
        name: 'קיבוע זכויות',
        description: 'פנייה לפקיד השומה של מי שהגיע לגיל הזכאות משנת 2012 ואילך, שבה נקבע אחוז הפטור מהקצבה. מי שבגיל הזכאות ולא ערך אותו אינו יכול לערוך תיאום מקוון.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-tofes-116b`,
        name: 'טופס 116ב',
        description: 'נספח לטופס 116 לבקשת תיאום מס על הכנסה מריבית, מול פקיד השומה.',
        inDefinedTermSet: baseId,
      },
    ],
  }
})

const form116DatasetJsonLd = computed(() => {
  if (!isForm116Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'Dataset',
    '@id': `${templateCanonicalUrl.value}#dataset-tax-coordination`,
    name: 'מדרגות מס הכנסה חודשיות לשנת 2026 וחישוב ניכוי לדוגמה בתיאום מס',
    description: 'מדרגות מס הכנסה החודשיות לשנת 2026 על הכנסה מיגיעה אישית, מלוח העזר של רשות המסים לחישוב מס הכנסה ממשכורת (מעודכן לאפריל 2026), וחישוב לדוגמה של הניכוי מהכנסה נוספת בלי תיאום מס (47%) ועם תיאום. המחשה בלבד, לפני נקודות זיכוי והקלות.',
    isBasedOn: 'https://www.gov.il/he/pages/income-tax-monthly-deductions-booklet',
    inLanguage: 'he-IL',
    keywords: ['תיאום מס', 'מדרגות מס 2026', 'שיעור ניכוי', 'מעסיק נוסף', 'טופס 116'],
    creator: { '@type': 'Organization', name: 'Formy', url: 'https://formy.co.il' },
    license: 'https://formy.co.il/terms-conditions',
    url: `${templateCanonicalUrl.value}#form-116-tax-savings`,
    variableMeasured: ['הכנסה חודשית', 'שיעור המס במדרגה'],
    isAccessibleForFree: true,
  }
})

const form116ArticleJsonLd = computed(() => {
  if (!isForm116Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'Article',
    '@id': `${templateCanonicalUrl.value}#article`,
    headline: 'טופס 116 ותיאום מס מקוון: מי צריך, מה מכינים ואיך מגישים',
    description: 'טופס 116 ותיאום מס ב-2026: התיאום המקוון באתר רשות המסים, מי צריך את טופס ה-PDF ומגיש אותו לפקיד השומה, מה מכינים, מה עושים כשמשהו משתנה באמצע השנה, חישוב לדוגמה לפי מדרגות 2026, וטופס 116א.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    datePublished: '2026-05-29',
    dateModified: templateContentDateModified.value || '2026-05-29',
    author: templateGuideAuthorJsonLd.value,
    publisher: {
      '@type': 'Organization',
      name: 'Formy',
      url: 'https://formy.co.il',
      logo: {
        '@type': 'ImageObject',
        url: 'https://formy.co.il/img/logo-square-color.png',
      },
    },
    about: [
      { '@type': 'Thing', name: 'טופס 116' },
      { '@type': 'Thing', name: 'תיאום מס' },
      { '@type': 'Thing', name: 'ניכוי מס במקור' },
      { '@type': 'Thing', name: 'אישור תיאום מס' },
    ],
    keywords: form116SeoKeywords.slice(0, 15).join(', '),
    image: templateArticleImage.value || undefined,
    isAccessibleForFree: true,
  }
})

const form119HowToJsonLd = computed(() => {
  if (!isForm119Template.value || !templateCanonicalUrl.value) {
    return null
  }

  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-fill-form-119`,
    // Rendered visibly as the steps box, so it must say only what the sourced
    // copy says (gov.il/he/service/itc119, updated 18.03.2026, and the form's
    // PDF, revision 11.2024, both read 2026-11-05).
    // Its name differs from the "איך מקבלים את ההטבה" H2 to avoid a duplicate heading.
    name: 'בקשת נקודות זיכוי על תואר בטופס 119, בארבעה שלבים',
    description: 'אין טופס 119 מקוון: מדפיסים וממלאים את הטופס, מצרפים את המסמכים ומקבלים את ההטבה דרך טופס 101 אצל המעסיק או בתיאום מס מקוון באתר רשות המסים. לכל שנת זכאות מגישים בקשה נפרדת.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    supply: [
      { '@type': 'HowToSupply', name: 'טופס 119, ה-PDF של רשות המסים (מעודכן ל-11.2024)' },
      { '@type': 'HowToSupply', name: 'אישור זכאות לתואר, או אישור לתעודת מקצוע בהיקף של 1,700 שעות לפחות' },
      { '@type': 'HowToSupply', name: 'תלוש שכר אחרון מכל משלם או מעסיק בשנת המס' },
      { '@type': 'HowToSupply', name: 'אישור על הטבות מס נוספות, אם יש' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'מדפיסים וממלאים את טופס 119',
        text: 'מורידים את טופס 119 מעמוד השירות של רשות המסים, מדפיסים וממלאים את פרטי המעביד והעובד, את שנת המס ואת המסלול שמתאים ללימודים, וחותמים על ההצהרה.',
      },
      {
        '@type': 'HowToStep',
        name: 'מצרפים את המסמכים',
        text: 'מצרפים אישור זכאות לתואר או אישור לתעודת מקצוע בהיקף של 1,700 שעות לפחות, תלוש שכר אחרון מכל משלם או מעסיק בשנת המס, ואישור על הטבות מס נוספות אם יש.',
      },
      {
        '@type': 'HowToStep',
        name: 'מגישים דרך המעסיק או בתיאום מס מקוון',
        text: 'מצרפים את טופס 119 לטופס 101 שמגישים למעסיק בתחילת שנת המס, והמעסיק מעדכן את ההטבה בתלוש השכר. מי שלא עדכן דרך טופס 101 מבקש את ההטבה בתיאום מס מקוון באתר רשות המסים, מ-1.1 עד 31.12 של השנה השוטפת.',
      },
      {
        '@type': 'HowToStep',
        name: 'מעבירים את האישור למעסיק',
        text: 'בתיאום המקוון, הודעה על הפקת האישור נשלחת במייל או ב-SMS, והאישור זמין להורדה באזור האישי. מעבירים אותו למעסיק. לכל שנת זכאות מגישים בקשה נפרדת.',
      },
    ],
  }
})

const form119ServiceJsonLd = computed(() => {
  if (!isForm119Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'Service',
    '@id': `${templateCanonicalUrl.value}#service`,
    name: 'תבנית Formy לאיסוף נתונים לטופס 119',
    serviceType: 'תבנית דיגיטלית בעברית לאיסוף פרטי לימודים ואישורי זכאות לקראת טופס 119',
    provider: {
      '@type': 'Organization',
      name: 'Formy',
      url: 'https://formy.co.il',
    },
    areaServed: { '@type': 'Country', name: 'ישראל' },
    availableLanguage: [{ '@type': 'Language', name: 'עברית', alternateName: 'he-IL' }],
    audience: [
      { '@type': 'Audience', audienceType: 'בוגרי תואר אקדמי ראשון, שני ושלישי' },
      { '@type': 'Audience', audienceType: 'בעלי תעודת הוראה ותעודת מקצוע מוכרת' },
      { '@type': 'Audience', audienceType: 'מעסיקים, חשבות שכר ומנהלי משאבי אנוש' },
    ],
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'ILS',
      availability: 'https://schema.org/InStock',
      url: templateCanonicalUrl.value,
    },
    termsOfService: 'https://formy.co.il/terms-conditions',
    hoursAvailable: {
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
      opens: '00:00',
      closes: '23:59',
    },
  }
})

const form119ItemListJsonLd = computed(() => {
  if (!isForm119Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי מדריך טופס 119',
    numberOfItems: form119PageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: form119PageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
      description: section.description,
    })),
  }
})

const form119DefinedTermSetJsonLd = computed(() => {
  if (!isForm119Template.value || !templateCanonicalUrl.value) {
    return null
  }
  const baseId = `${templateCanonicalUrl.value}#form-119-glossary`
  return {
    '@type': 'DefinedTermSet',
    '@id': baseId,
    name: 'מילון מונחים - טופס 119 ונקודות זיכוי',
    inLanguage: 'he-IL',
    // The visible glossary (#form-119-glossary) term for term. The page
    // override's glossary replaces these terms at runtime; keep the two in step.
    hasDefinedTerm: [
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-nekudat-zikui`,
        name: 'נקודת זיכוי',
        description: 'סכום שמקוזז כנגד המס של שנת המס (סעיף 33א לפקודה). ב-2026 נקודה שווה 242 ש"ח לחודש.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-ishur-zakaut`,
        name: 'אישור זכאות לתואר',
        description: 'האישור של המוסד שהלימודים הסתיימו ושהבוגר זכאי לתואר. בלעדיו ההטבה לא ניתנת.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-teudat-miktzoa`,
        name: 'תעודת מקצוע',
        description: 'תעודה שניתנת בסיום לימודי מקצוע בהיקף של 1,700 שעות לפחות, ומוכרת בידי משרד ממשלתי.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-maslul-yashir`,
        name: 'מסלול ישיר לתואר שלישי',
        description: 'לימודים מתואר ראשון ישירות לתואר שלישי. מזכה בנקודה על התואר הראשון ובחצי נקודה לשנתיים על השלישי.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-sade-181-182`,
        name: 'שדה 181/182',
        description: 'השדה בדוח השנתי (טופס 1301 או 135) שבו ממלאים את קוד המסלול מטופס 119.',
        inDefinedTermSet: baseId,
      },
    ],
  }
})

const form119ArticleJsonLd = computed(() => {
  if (!isForm119Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'Article',
    '@id': `${templateCanonicalUrl.value}#article`,
    headline: 'טופס 119: בקשה לנקודות זיכוי על תואר או תעודת מקצוע',
    description: 'טופס 119 של רשות המסים: ה-PDF להורדה, כמה נקודות זיכוי נותן כל מסלול ולכמה שנים, איך מקבלים את ההטבה דרך המעסיק או בתיאום מס מקוון, מה מצרפים, ומה התבנית ב-Formy אוספת.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    datePublished: '2026-05-29',
    dateModified: templateContentDateModified.value || '2026-05-29',
    author: templateGuideAuthorJsonLd.value,
    publisher: {
      '@type': 'Organization',
      name: 'Formy',
      url: 'https://formy.co.il',
      logo: {
        '@type': 'ImageObject',
        url: 'https://formy.co.il/img/logo-square-color.png',
      },
    },
    about: [
      { '@type': 'Thing', name: 'טופס 119' },
      { '@type': 'Thing', name: 'נקודות זיכוי בגין תואר אקדמי' },
      { '@type': 'Thing', name: 'הקלות מס לבוגרי תואר' },
    ],
    keywords: form119SeoKeywords.slice(0, 15).join(', '),
    image: templateArticleImage.value || undefined,
    isAccessibleForFree: true,
  }
})

const form1345HowToJsonLd = computed(() => {
  if (!isForm1345Template.value || !templateCanonicalUrl.value) {
    return null
  }

  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-fill-form-1345`,
    // Rendered visibly as the steps box, so it must say only what the sourced
    // copy says (gov.il/he/service/itc1345, updated 02.01.2023, the form's PDF,
    // revision 10.2021, and section 131ד of the Income Tax Ordinance, all read
    // 2026-11-05).
    name: 'דיווח על חוות דעת בטופס 1345, בארבעה שלבים',
    description: 'המייצג אוסף מהלקוח פרטים בשאלון, בודק אם חוות הדעת חייבת בדיווח, ממלא את הטופס הרשמי ומגיש אותו. השאלון אינו הטופס ואינו מוגש לרשות המסים.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    supply: [
      { '@type': 'HowToSupply', name: 'טופס 1345, ה-PDF של רשות המסים (מעודכן ל-10.2021)' },
      { '@type': 'HowToSupply', name: 'מספר זהות או ח.פ. של הנישום, שנת המס ופקיד השומה' },
      { '@type': 'HowToSupply', name: 'שם המייצג ומספר המייצג' },
      { '@type': 'HowToSupply', name: 'הפעולה או הנכס שבחוות הדעת, וסוג סוגיית המיסוי' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'אוספים את הפרטים מהלקוח',
        text: 'המייצג שולח ללקוח את השאלון, והלקוח ממלא את פרטיו ואת נושא חוות הדעת ומאשר בשם מלא. השאלון אינו טופס 1345 ואינו מוגש לרשות המסים.',
      },
      {
        '@type': 'HowToStep',
        name: 'בודקים אם חוות הדעת חייבת בדיווח',
        text: 'המייצג בודק אם שכר הטרחה, 100,000 ש"ח לפחות, תלוי ביתרון המס או שחוות הדעת היא תכנון מדף, ואם הנישום עומד בתנאי ההכנסה שבסעיף 131ד לפקודה.',
      },
      {
        '@type': 'HowToStep',
        name: 'ממלאים את הטופס הרשמי',
        text: 'ממלאים את הפרטים האישיים ואת פרטי המייצג, מסמנים בחלק 1 אם פעלו לפי חוות הדעת, מתארים בחלק 2 את הפעולה או הנכס, ומסמנים בחלק 3 את סוג סוגיית המיסוי. את חוות הדעת עצמה לא מצרפים.',
      },
      {
        '@type': 'HowToStep',
        name: 'מגישים עם הדוח השנתי',
        text: 'לפי עמוד השירות של רשות המסים, מדפיסים את הטופס, ממלאים בכתב יד ומצרפים לדוח השנתי המקוון. המועדים מופיעים בתיבה "טופס 1345 בקצרה". במע"מ, במכס ובמס קנייה יש טופס 1345 נפרד.',
      },
    ],
  }
})

const form1345ServiceJsonLd = computed(() => {
  if (!isForm1345Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'Service',
    '@id': `${templateCanonicalUrl.value}#service`,
    name: 'תבנית Formy לאיסוף פרטים לפני טופס 1345',
    serviceType: 'שאלון בעברית שמייצג שולח ללקוח לאיסוף פרטים לפני מילוי טופס 1345',
    provider: {
      '@type': 'Organization',
      name: 'Formy',
      url: 'https://formy.co.il',
    },
    areaServed: { '@type': 'Country', name: 'ישראל' },
    availableLanguage: [{ '@type': 'Language', name: 'עברית', alternateName: 'he-IL' }],
    audience: [
      { '@type': 'Audience', audienceType: 'רואי חשבון, יועצי מס ועורכי דין שמייצגים נישומים' },
      { '@type': 'Audience', audienceType: 'לקוחות של מייצגים שקיבלו חוות דעת של מומחה מס' },
    ],
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'ILS',
      availability: 'https://schema.org/InStock',
      url: templateCanonicalUrl.value,
    },
    termsOfService: 'https://formy.co.il/terms-conditions',
    hoursAvailable: {
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
      opens: '00:00',
      closes: '23:59',
    },
  }
})

const form1345GovernmentServiceJsonLd = computed(() => {
  if (!isForm1345Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'GovernmentService',
    '@id': `${templateCanonicalUrl.value}#gov-service`,
    name: 'דיווח לרשות המסים בעקבות חוות דעת מומחה (טופס 1345)',
    serviceType: 'דיווח לרשות המסים על קבלת חוות דעת של מומחה מס, לפי סעיף 131ד לפקודת מס הכנסה',
    inLanguage: 'he-IL',
    provider: {
      '@type': 'GovernmentOrganization',
      name: 'רשות המסים בישראל',
      url: 'https://www.gov.il/he/departments/israel_tax_authority',
    },
    areaServed: { '@type': 'Country', name: 'ישראל' },
    audience: [
      { '@type': 'Audience', audienceType: 'נישומים, עוסקים ויבואנים שקיבלו חוות דעת חייבת בדיווח' },
    ],
    availableChannel: [
      {
        '@type': 'ServiceChannel',
        name: 'עמוד השירות של טופס 1345 באתר gov.il',
        serviceUrl: 'https://www.gov.il/he/service/itc1345',
      },
    ],
    termsOfService: 'https://www.gov.il/he/departments/israel_tax_authority',
    isRelatedTo: [
      { '@type': 'GovernmentService', name: 'דיווח בגין נקיטת עמדה החייבת בדיווח (טופס 1346)' },
      { '@type': 'GovernmentService', name: 'הדוח השנתי למס הכנסה' },
    ],
  }
})

const form1345ItemListJsonLd = computed(() => {
  if (!isForm1345Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי מדריך טופס 1345',
    numberOfItems: form1345PageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: form1345PageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
      description: section.description,
    })),
  }
})

const form1345ArticleJsonLd = computed(() => {
  if (!isForm1345Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'Article',
    '@id': `${templateCanonicalUrl.value}#article`,
    headline: 'טופס 1345: דיווח לרשות המסים בעקבות חוות דעת מומחה',
    description: 'טופס 1345 של רשות המסים: מתי חוות דעת חייבת בדיווח ועל מי חלה החובה, מה ממלאים בטופס הרשמי, איך ומתי מגישים, ומה השאלון ב-Formy אוסף לפני המילוי.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    datePublished: '2026-05-29',
    dateModified: templateContentDateModified.value || '2026-05-29',
    author: templateGuideAuthorJsonLd.value,
    publisher: {
      '@type': 'Organization',
      name: 'Formy',
      url: 'https://formy.co.il',
      logo: {
        '@type': 'ImageObject',
        url: 'https://formy.co.il/img/logo-square-color.png',
      },
    },
    about: [
      { '@type': 'Thing', name: 'טופס 1345' },
      { '@type': 'Thing', name: 'חוות דעת מומחה במס' },
      { '@type': 'Thing', name: 'סעיף 131ד לפקודת מס הכנסה' },
      { '@type': 'Thing', name: 'דיווח לרשות המסים' },
    ],
    keywords: form1345SeoKeywords.slice(0, 15).join(', '),
    image: templateArticleImage.value || undefined,
    isAccessibleForFree: true,
  }
})

const form1346HowToJsonLd = computed(() => {
  if (!isForm1346Template.value || !templateCanonicalUrl.value) {
    return null
  }

  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-fill-form-1346`,
    // Rendered visibly as the steps box, so it must say only what the sourced
    // copy says (gov.il/he/service/itc1346, updated 13.01.2026, its 2025 forms,
    // section 131ה of the Income Tax Ordinance and section 67ד of the VAT Law,
    // all read 2026-11-05).
    name: 'דיווח על עמדה בטופס 1346, בארבעה שלבים',
    description: 'המייצג אוסף מהלקוח פרטים בשאלון, בודק אם העמדה חייבת בדיווח, ממלא את הטופס של תחום המס ומגיש אותו. השאלון אינו הטופס ואינו מוגש לרשות המסים.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    supply: [
      { '@type': 'HowToSupply', name: 'טופס 1346 של תחום המס, מעמוד השירות של רשות המסים' },
      { '@type': 'HowToSupply', name: 'רשימת העמדות החייבות בדיווח של רשות המסים' },
      { '@type': 'HowToSupply', name: 'מספר זהות או ח.פ. של הנישום, שנת המס ומשרד השומה' },
      { '@type': 'HowToSupply', name: 'שם המייצג ומספר המייצג' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'אוספים את הפרטים מהלקוח',
        text: 'המייצג שולח ללקוח את השאלון, והלקוח ממלא את פרטיו ואת תחום המס, מצרף מסמכים (ממסלול לייט) ומאשר בשם מלא. השאלון אינו טופס 1346 ואינו מוגש לרשות המסים.',
      },
      {
        '@type': 'HowToStep',
        name: 'בודקים אם העמדה חייבת בדיווח',
        text: 'המייצג משווה את העמדה לרשימת העמדות שרשות המסים פרסמה, ובודק אם יתרון המס עובר את הסף ואם הנישום עומד בתנאי ההכנסה. הספים מופיעים בתיבה "טופס 1346 בקצרה".',
      },
      {
        '@type': 'HowToStep',
        name: 'ממלאים את הטופס של תחום המס',
        text: 'בטופס של מס הכנסה ממלאים מספר זהות או ח.פ., שם הנישום, פרטי המייצג, שנת המס ומשרד השומה, ומסמנים את המספרים של העמדות שננקטו. אין בו שדה לסכום יתרון המס.',
      },
      {
        '@type': 'HowToStep',
        name: 'מגישים במועד',
        text: 'במס הכנסה מגישים עם הדוח השנתי או אחריו, ובמע"מ, במכס ובבלו שולחים את הטופס לכתובת שבדברי ההסבר בו. המועדים מופיעים בתיבה "טופס 1346 בקצרה".',
      },
    ],
  }
})

const form1346ServiceJsonLd = computed(() => {
  if (!isForm1346Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'Service',
    '@id': `${templateCanonicalUrl.value}#service`,
    name: 'תבנית Formy לאיסוף פרטים לפני טופס 1346',
    serviceType: 'שאלון בעברית שמייצג שולח ללקוח לאיסוף פרטים לפני מילוי טופס 1346',
    provider: {
      '@type': 'Organization',
      name: 'Formy',
      url: 'https://formy.co.il',
    },
    areaServed: { '@type': 'Country', name: 'ישראל' },
    availableLanguage: [{ '@type': 'Language', name: 'עברית', alternateName: 'he-IL' }],
    audience: [
      { '@type': 'Audience', audienceType: 'רואי חשבון, יועצי מס ועורכי דין שמייצגים נישומים' },
      { '@type': 'Audience', audienceType: 'לקוחות של מייצגים שנקטו עמדה חייבת בדיווח' },
    ],
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'ILS',
      availability: 'https://schema.org/InStock',
      url: templateCanonicalUrl.value,
    },
    termsOfService: 'https://formy.co.il/terms-conditions',
    hoursAvailable: {
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
      opens: '00:00',
      closes: '23:59',
    },
  }
})

const form1346GovernmentServiceJsonLd = computed(() => {
  if (!isForm1346Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'GovernmentService',
    '@id': `${templateCanonicalUrl.value}#gov-service`,
    name: 'דיווח בגין נקיטת עמדה החייבת בדיווח (מס הכנסה, מכס, מע"מ) (טופס 1346)',
    serviceType: 'דיווח לרשות המסים על נקיטת עמדה שסותרת עמדה שהרשות פרסמה, לפי סעיף 131ה לפקודת מס הכנסה וההוראות המקבילות במע"מ, במכס ובבלו',
    inLanguage: 'he-IL',
    provider: {
      '@type': 'GovernmentOrganization',
      name: 'רשות המסים בישראל',
      url: 'https://www.gov.il/he/departments/israel_tax_authority',
    },
    areaServed: { '@type': 'Country', name: 'ישראל' },
    audience: [
      { '@type': 'Audience', audienceType: 'נישומים, עוסקים ויבואנים שנקטו עמדה חייבת בדיווח' },
    ],
    availableChannel: [
      {
        '@type': 'ServiceChannel',
        name: 'עמוד השירות של טופס 1346 באתר gov.il',
        serviceUrl: 'https://www.gov.il/he/service/itc1346',
      },
    ],
    termsOfService: 'https://www.gov.il/he/departments/israel_tax_authority',
    isRelatedTo: [
      { '@type': 'GovernmentService', name: 'דיווח לרשות המסים בעקבות חוות דעת מומחה (טופס 1345)' },
      { '@type': 'GovernmentService', name: 'הדוח השנתי למס הכנסה' },
    ],
  }
})

const form1346ItemListJsonLd = computed(() => {
  if (!isForm1346Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי מדריך טופס 1346',
    numberOfItems: form1346PageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: form1346PageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
      description: section.description,
    })),
  }
})

const form1346ArticleJsonLd = computed(() => {
  if (!isForm1346Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'Article',
    '@id': `${templateCanonicalUrl.value}#article`,
    headline: 'טופס 1346: דיווח על נקיטת עמדה חייבת בדיווח',
    description: 'טופס 1346 של רשות המסים: מתי עמדה חייבת בדיווח, הספים והמועדים במס הכנסה, במע"מ, במכס ובבלו, איפה רשימת העמדות, הטופס של כל תחום, ומה השאלון ב-Formy אוסף לפני המילוי.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    datePublished: '2026-06-17',
    dateModified: templateContentDateModified.value || '2026-06-17',
    author: templateGuideAuthorJsonLd.value,
    publisher: {
      '@type': 'Organization',
      name: 'Formy',
      url: 'https://formy.co.il',
      logo: {
        '@type': 'ImageObject',
        url: 'https://formy.co.il/img/logo-square-color.png',
      },
    },
    about: [
      { '@type': 'Thing', name: 'טופס 1346' },
      { '@type': 'Thing', name: 'עמדה חייבת בדיווח' },
      { '@type': 'Thing', name: 'סעיף 131ה לפקודת מס הכנסה' },
      { '@type': 'Thing', name: 'דיווח לרשות המסים' },
    ],
    keywords: form1346SeoKeywords.slice(0, 15).join(', '),
    image: templateArticleImage.value || undefined,
    isAccessibleForFree: true,
  }
})

const form101HowToJsonLd = computed(() => {
  if (!isForm101Template.value || !templateCanonicalUrl.value) {
    return null
  }

  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-fill-form-101`,
    name: 'איך למלא טופס 101',
    description: 'מעבר על חלקי טופס 101 הרשמי, המסמכים שמצרפים והמועדים להגשה למעסיק.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    supply: [
      { '@type': 'HowToSupply', name: 'תעודת זהות וספח' },
      { '@type': 'HowToSupply', name: 'פרטי המעסיק ותיק הניכויים' },
      { '@type': 'HowToSupply', name: 'אישורים להקלות מס או תיאום מס אם קיימים' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'מורידים PDF או פותחים טופס דיגיטלי',
        text: 'הורידו את ה-PDF הרשמי בחינם להדפסה, או השתמשו במערכת שאליה הפנה המעסיק. שדה שנת המס ריק ומיועד לשנת ההצהרה, לא למהדורת הקובץ.',
      },
      {
        '@type': 'HowToStep',
        name: 'ממלאים פרטי מעסיק ועובד',
        text: 'חלק א׳ הוא פרטי המעסיק, וחלק ב׳ הוא פרטי העובד. בדקו את הפרטים מול חשבות השכר והמסמכים הרלוונטיים.',
      },
      {
        '@type': 'HowToStep',
        name: 'מסמנים ילדים, הכנסות ובקשות מס',
        text: 'מלאו את הילדים (חלק ג׳), סוג ההכנסה מהמעסיק (חלק ד׳), הכנסות אחרות (חלק ה׳, גם כשאין), בן או בת הזוג (חלק ו׳), ובקשות לפטור, לזיכוי או לתיאום מס (חלקים ח׳ ו-ט׳) לפי המצב האישי.',
      },
      {
        '@type': 'HowToStep',
        name: 'מצרפים מסמכים וחותמים',
        text: 'צרפו מסמכים לפי ההוראות; צילום זהות שסופק בעבר נדרש שוב רק אם הפרטים השתנו. בדקו את הפרטים וחתמו בחלק י׳.',
      },
      {
        '@type': 'HowToStep',
        name: 'מגישים למעסיק במסלול שנקבע',
        text: 'דף השירות מורה להגיש בתוך 7 ימים מתחילת העבודה, ובנפרד למלא, לחתום ולהגיש מחדש בתחילת כל שנת מס. את אופן ההגשה והעדכון מבררים עם חשבות השכר.',
      },
    ],
  }
})

const workLogHowToJsonLd = computed(() => {
  if (!isWorkLogTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-work-log`,
    name: 'איך הופכים יומן עבודה לדיגיטלי בשלושה צעדים',
    description: 'יצירת עותק בחשבון, פרסום קישור ובדיקת דיווחים יומיים נפרדים עם חיבור לאינטרנט.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    tool: [
      { '@type': 'HowToTool', name: 'טלפון נייד עם דפדפן' },
      { '@type': 'HowToTool', name: 'תבנית יומן עבודה דיגיטלי של Formy' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'מעתיקים את התבנית ומתאימים את השדות',
        text: 'צרו עותק של תבנית יומן העבודה בחשבון ושמרו. לדיווח ללא העלאות במסלול Free הסירו את שדה התמונות. אפשר להסיר גם את החתימה.',
        url: `${templateCanonicalUrl.value}#work-log-fields`,
      },
      {
        '@type': 'HowToStep',
        name: 'משתפים קישור לאנשי השטח',
        text: 'פרסמו ושלחו את קישור המילוי לצוות. פותחים מילוי חדש לכל יום בדפדפן עם חיבור לאינטרנט.',
        url: `${templateCanonicalUrl.value}#work-log-who`,
      },
      {
        '@type': 'HowToStep',
        name: 'בודקים דיווחים עצמאיים ברשומות',
        text: 'שלחו שני דיווחי ניסיון שונים ובדקו שנשמרו בנפרד. PDF מורידים מתוך הרשומה ובודקים לפני העברה.',
        url: `${templateCanonicalUrl.value}#work-log-formy`,
      },
    ],
  }
})

const jointAccountHowToJsonLd = computed(() => {
  if (!isJointAccountTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-joint-account-protocol`,
    name: 'איך מכינים פרוטוקול לפתיחת חשבון בנק משותף',
    description: 'ארבעה צעדים להפיכת ההסכמות שלפני פתיחת חשבון בנק משותף לפרוטוקול דיגיטלי ברור בעברית: שיחה פתוחה בין הצדדים, הגדרת זכויות חתימה ואופן קבלת החלטות, מילוי הטופס וחתימה דיגיטלית של כל בעלי החשבון.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT15M',
    tool: [
      { '@type': 'HowToTool', name: 'תבנית פרוטוקול פתיחת חשבון משותף של Formy' },
      { '@type': 'HowToTool', name: 'דפדפן בנייד או במחשב' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'פרטי כל בעלי החשבון: שם מלא ומספר תעודת זהות' },
      { '@type': 'HowToSupply', name: 'שם הבנק והסניף שבו נפתח החשבון' },
      { '@type': 'HowToSupply', name: 'הסכמות על מטרת החשבון, זכויות חתימה ומגבלות משיכה' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'מנהלים שיחה פתוחה ומגדירים ציפיות',
        text: 'לפני פתיחת החשבון, שבו יחד והעלו ציפיות, גבולות ושאלות: מי בעלי החשבון, מה מטרת החשבון ואיך תרצו לנהל אותו. שיחה כנה בשלב הזה מונעת אי הבנות בהמשך.',
      },
      {
        '@type': 'HowToStep',
        name: 'מגדירים זכויות חתימה ואופן קבלת החלטות',
        text: 'קבעו מי רשאי לחתום, האם נדרשת חתימה משותפת, מהן מגבלות המשיכה ואיך מתקבלות החלטות. הגדרה מדויקת של הכללים היא הלב של הפרוטוקול.',
      },
      {
        '@type': 'HowToStep',
        name: 'ממלאים את הפרוטוקול הדיגיטלי בעברית',
        text: 'העתיקו את התבנית, התאימו את השדות והניסוח למצב שלכם, ומלאו את פרטי בעלי החשבון, מטרת החשבון, זכויות החתימה, המגבלות ודרך הטיפול במחלוקות.',
      },
      {
        '@type': 'HowToStep',
        name: 'אוספים חתימה דיגיטלית ושומרים את הפרוטוקול',
        text: 'אספו חתימה דיגיטלית מכל בעלי החשבון, שמרו את הפרוטוקול במקום נגיש ושמרו היסטוריית גרסאות. כך יש לכם נקודת ייחוס מסודרת שאפשר לחזור אליה בכל שלב.',
      },
    ],
  }
})

const firearmsHealthHowToJsonLd = computed(() => {
  if (!isFirearmsHealthDeclarationTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-firearms-health`,
    name: 'איך משיגים ומסדרים הצהרת בריאות לרישיון נשק - שלב אחר שלב',
    description: 'ארבעה צעדים לארגון מסודר של הצהרת הבריאות והכשירות הרפואית הנדרשת לבקשת רישיון כלי ירייה פרטי, בטופס דיגיטלי בעברית: פתיחת בקשה והפניה, מילוי פרטי המבקש וההצהרה העצמית, חתימת רופא המשפחה, וחתימה דיגיטלית עם הפקת PDF לצירוף. חינוכי בלבד; אינו אישור רפואי ואינו מגיש את הבקשה.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT15M',
    tool: [
      { '@type': 'HowToTool', name: 'תבנית הצהרת בריאות לרישיון נשק של Formy' },
      { '@type': 'HowToTool', name: 'דפדפן בנייד או במחשב' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'תעודה מזהה בתוקף' },
      { '@type': 'HowToSupply', name: 'הפניה למילוי הצהרת בריאות מאגף רישוי כלי ירייה' },
      { '@type': 'HowToSupply', name: 'אישור וחתימה של רופא המשפחה' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'פותחים בקשה ומקבלים הפניה להצהרת בריאות',
        text: 'מתחילים את הבקשה לרישיון מול אגף רישוי כלי ירייה ומקבלים הפניה למילוי הצהרת בריאות וכשירות רפואית.',
        url: `${templateCanonicalUrl.value}#firearms-hd-process`,
      },
      {
        '@type': 'HowToStep',
        name: 'ממלאים את פרטי המבקש וההצהרה העצמית',
        text: 'מלאו בטופס את פרטי הזיהוי ואת ההצהרה העצמית, וודאו שהפרטים זהים לאלה שבבקשה ובתעודה המזהה.',
        url: `${templateCanonicalUrl.value}#firearms-hd-contents`,
      },
      {
        '@type': 'HowToStep',
        name: 'פונים לרופא המשפחה לאישור וחתימה',
        text: 'מעבירים את ההצהרה לרופא המשפחה בקופת החולים, שבודק את התיק הרפואי, קובע אם יש מניעה רפואית או נפשית, וחותם.',
        url: `${templateCanonicalUrl.value}#firearms-hd-who`,
      },
      {
        '@type': 'HowToStep',
        name: 'חותמים דיגיטלית ושומרים PDF לצירוף',
        text: 'חותמים דיגיטלית, מצרפים את ההצהרה לבקשה הרשמית מול אגף רישוי כלי ירייה ושומרים עותק PDF חתום לתיעוד.',
        url: `${templateCanonicalUrl.value}#firearms-hd-process`,
      },
    ],
  }
})

const firearmsHealthItemListJsonLd = computed(() => {
  if (!isFirearmsHealthDeclarationTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי המדריך להצהרת בריאות לרישיון נשק',
    numberOfItems: firearmsHealthPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: firearmsHealthPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
      description: section.description,
    })),
  }
})

const workLogItemListJsonLd = computed(() => {
  if (!isWorkLogTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי המדריך ליומן עבודה דיגיטלי',
    numberOfItems: workLogPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: workLogPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
    })),
  }
})

const customerFeedbackHowToJsonLd = computed(() => {
  if (!isCustomerFeedbackTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-customer-feedback`,
    name: 'איך בונים סקר משוב ושביעות רצון לקוחות',
    description: 'שלבים ליצירת טופס משוב לקוחות וסקר שביעות רצון בעברית: התאמת השאלות והמדדים, פרסום ושיתוף הקישור, ואיסוף וניתוח התובנות.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT10M',
    tool: [
      { '@type': 'HowToTool', name: 'מחשב או טלפון נייד עם דפדפן' },
      { '@type': 'HowToTool', name: 'תבנית סקר שביעות רצון של Formy' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'רשימת שאלות המשוב ומדדי שביעות הרצון (NPS, CSAT, CES)' },
      { '@type': 'HowToSupply', name: 'ערוץ הפצה ללקוחות - מייל, SMS, QR או הטמעה באתר' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'מעתיקים את התבנית',
        text: 'פותחים את תבנית סקר שביעות הרצון ומתחילים מבסיס מוכן בעברית במקום לבנות מאפס.',
        url: `${templateCanonicalUrl.value}#cf-how-to-create`,
      },
      {
        '@type': 'HowToStep',
        name: 'מתאימים שאלות ומיתוג',
        text: 'בוחרים את מדדי המשוב הרלוונטיים (NPS, CSAT, CES), מוסיפים לוגו וצבעים ומגדירים לוגיקה מותנית לשאלות המשך.',
        url: `${templateCanonicalUrl.value}#cf-questions`,
      },
      {
        '@type': 'HowToStep',
        name: 'מפרסמים ומשתפים',
        text: 'שולחים את הקישור במייל, ב-SMS או ב-QR בסיום שירות, או משבצים את הטופס באתר.',
        url: `${templateCanonicalUrl.value}#cf-when-to-use`,
      },
      {
        '@type': 'HowToStep',
        name: 'אוספים ומנתחים תובנות',
        text: 'צופים בתשובות, מייצאים לגיליון, מחברים ל-Webhook, וממנו גם ל-Zapier או ל-Make, ופועלים לפי הממצאים.',
        url: `${templateCanonicalUrl.value}#cf-metrics`,
      },
    ],
  }
})

const customerFeedbackItemListJsonLd = computed(() => {
  if (!isCustomerFeedbackTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי המדריך לסקר משוב ושביעות רצון לקוחות',
    numberOfItems: customerFeedbackPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: customerFeedbackPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
    })),
  }
})

const productFeedbackHowToJsonLd = computed(() => {
  if (!isProductFeedbackTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-product-feedback`,
    name: 'איך בונים סקר משוב מוצר והערכת פיצ\'רים',
    description: 'שלבים ליצירת סקר משוב מוצר בעברית: התאמת השאלות והמדדים (NPS, CSAT, PMF), פרסום ושיתוף הקישור, ואיסוף וניתוח התובנות לתעדוף שיפורים.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT10M',
    tool: [
      { '@type': 'HowToTool', name: 'מחשב או טלפון נייד עם דפדפן' },
      { '@type': 'HowToTool', name: 'תבנית סקר משוב מוצר של Formy' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'רשימת שאלות המשוב ומדדי המוצר (NPS, CSAT, אימוץ פיצ\'רים, PMF)' },
      { '@type': 'HowToSupply', name: 'ערוץ הפצה למשתמשים - מייל, הודעה במוצר, QR או הטמעה באתר' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'מעתיקים את התבנית',
        text: 'פותחים את תבנית סקר משוב המוצר ומתחילים מבסיס מוכן בעברית במקום לבנות מאפס.',
        url: `${templateCanonicalUrl.value}#pf-how-to-create`,
      },
      {
        '@type': 'HowToStep',
        name: 'מתאימים שאלות ומדדים',
        text: 'בוחרים את מדדי המוצר הרלוונטיים (NPS, שביעות רצון, אימוץ פיצ\'רים, שאלת PMF), מוסיפים מיתוג ומגדירים לוגיקה מותנית לשאלות המשך.',
        url: `${templateCanonicalUrl.value}#pf-questions`,
      },
      {
        '@type': 'HowToStep',
        name: 'מפרסמים ומשתפים',
        text: 'שולחים את הקישור במייל, בהודעה בתוך המוצר או ב-QR אחרי השקת פיצ\'ר, או משבצים את הטופס באתר.',
        url: `${templateCanonicalUrl.value}#pf-when-to-use`,
      },
      {
        '@type': 'HowToStep',
        name: 'אוספים ומתעדפים שיפורים',
        text: 'צופים בתשובות, מנתחים פערים לפי מודל Kano, מתעדפים בעזרת RICE ופועלים לפי הממצאים.',
        url: `${templateCanonicalUrl.value}#pf-prioritize`,
      },
    ],
  }
})

const productFeedbackItemListJsonLd = computed(() => {
  if (!isProductFeedbackTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי המדריך לסקר משוב מוצר והערכת פיצ\'רים',
    numberOfItems: productFeedbackPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: productFeedbackPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
    })),
  }
})

const patientRegistrationHowToJsonLd = computed(() => {
  if (!isPatientRegistrationTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-patient-registration`,
    name: 'איך בונים טופס רישום מטופל חדש',
    description: 'שלבים ליצירת טופס רישום וקליטת מטופל בעברית: התאמת השדות והמיתוג, הוספת הסכמות וחתימה דיגיטלית, ופרסום ושיתוף קישור מאובטח.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT10M',
    tool: [
      { '@type': 'HowToTool', name: 'מחשב או טלפון נייד עם דפדפן' },
      { '@type': 'HowToTool', name: 'תבנית טופס רישום מטופל של Formy' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'רשימת השדות הנדרשים - פרטים אישיים, ביטוח, רקע רפואי ואלרגיות' },
      { '@type': 'HowToSupply', name: 'נוסח הסכמה מדעת וויתור סודיות רפואית' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'מעתיקים את התבנית',
        text: 'פותחים את תבנית טופס רישום המטופל ומתחילים מבסיס מוכן בעברית במקום לבנות מאפס.',
        url: `${templateCanonicalUrl.value}#patient-reg-how-to-create`,
      },
      {
        '@type': 'HowToStep',
        name: 'מתאימים שדות ומיתוג',
        text: 'בוחרים את השדות הרלוונטיים לתחום הטיפול, מוסיפים לוגו וצבעים ומגדירים לוגיקה מותנית לשאלות המשך.',
        url: `${templateCanonicalUrl.value}#patient-reg-fields`,
      },
      {
        '@type': 'HowToStep',
        name: 'מוסיפים הסכמות וחתימה',
        text: 'משלבים סעיף הסכמה מדעת, ויתור סודיות רפואית ושדה חתימה דיגיטלית כדי לאסוף אישור חתום מראש.',
        url: `${templateCanonicalUrl.value}#patient-reg-privacy`,
      },
      {
        '@type': 'HowToStep',
        name: 'מפרסמים ומשתפים קישור מאובטח',
        text: 'שולחים את הקישור למטופל לפני הביקור במייל, ב-SMS או ב-QR, או משבצים את הטופס באתר המרפאה.',
        url: `${templateCanonicalUrl.value}#patient-reg-when-to-use`,
      },
    ],
  }
})

const patientRegistrationItemListJsonLd = computed(() => {
  if (!isPatientRegistrationTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי המדריך לטופס רישום מטופל',
    numberOfItems: patientRegistrationPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: patientRegistrationPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
    })),
  }
})

const prescriptionRefillHowToJsonLd = computed(() => {
  if (!isPrescriptionRefillTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-prescription-refill`,
    name: 'איך בונים טופס בקשת חידוש מרשם',
    description: 'שלבים ליצירת טופס בקשת חידוש מרשם בעברית: התאמת השדות והמיתוג, פרסום ושיתוף קישור, ואיסוף הבקשות לטיפול מסודר.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT10M',
    tool: [
      { '@type': 'HowToTool', name: 'מחשב או טלפון נייד עם דפדפן' },
      { '@type': 'HowToTool', name: 'תבנית טופס בקשת חידוש מרשם של Formy' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'רשימת השדות הנדרשים - פרטי מטופל, שם תרופה, מינון וכמות' },
      { '@type': 'HowToSupply', name: 'נהלי בדיקה ואישור של הצוות הרפואי' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'מעתיקים את התבנית',
        text: 'פותחים את תבנית טופס בקשת חידוש המרשם ומתחילים מבסיס מוכן בעברית במקום לבנות מאפס.',
        url: `${templateCanonicalUrl.value}#prescription-refill-how-to`,
      },
      {
        '@type': 'HowToStep',
        name: 'מתאימים שדות ומיתוג',
        text: 'בוחרים את השדות הרלוונטיים לתרופה ולמטופל, מוסיפים לוגו וצבעים ומגדירים שדות חובה ולוגיקה מותנית.',
        url: `${templateCanonicalUrl.value}#prescription-refill-fields`,
      },
      {
        '@type': 'HowToStep',
        name: 'מפרסמים ומשתפים קישור',
        text: 'שולחים למטופלים קישור במייל או ב-SMS, מטמיעים את הטופס באתר או מציגים קוד QR בדלפק.',
        url: `${templateCanonicalUrl.value}#prescription-refill-when-to-use`,
      },
      {
        '@type': 'HowToStep',
        name: 'אוספים ומטפלים בבקשות',
        text: 'צופים בבקשות במקום אחד, מחברים התראות לצוות, מסמנים מה אושר ומחזירים למטופל מענה מסודר.',
        url: `${templateCanonicalUrl.value}#prescription-refill-who`,
      },
    ],
  }
})

const prescriptionRefillItemListJsonLd = computed(() => {
  if (!isPrescriptionRefillTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי המדריך לטופס בקשת חידוש מרשם',
    numberOfItems: prescriptionRefillPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: prescriptionRefillPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
    })),
  }
})

const workCompletionHowToJsonLd = computed(() => {
  if (!isWorkCompletionTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-work-completion`,
    name: 'איך יוצרים אישור על ביצוע עבודה דיגיטלי',
    description: 'שלבים ליצירת אישור על ביצוע עבודה בעברית, מילוי פרטי העבודה, החתמת הלקוח מהנייד וייצוא האישור כקובץ PDF.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT5M',
    tool: [
      { '@type': 'HowToTool', name: 'טלפון נייד עם דפדפן' },
      { '@type': 'HowToTool', name: 'תבנית אישור ביצוע עבודה של Formy' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'פרטי נותן השירות ושם הלקוח או המזמין' },
      { '@type': 'HowToSupply', name: 'תיאור העבודה שבוצעה, תאריך ומיקום' },
      { '@type': 'HowToSupply', name: 'אישור שביעות רצון וחתימה אלקטרונית של הלקוח' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'מעתיקים ומתאימים את התבנית',
        text: 'העתיקו את תבנית אישור הביצוע, התאימו את השדות לסוג העבודה שלכם והוסיפו את שם העסק והלוגו.',
        url: `${templateCanonicalUrl.value}#work-completion-how-to-create`,
      },
      {
        '@type': 'HowToStep',
        name: 'ממלאים את פרטי העבודה',
        text: 'מלאו את תיאור העבודה שבוצעה, התאריך, המיקום ופרטי הלקוח, וסמנו את מידת שביעות הרצון מהעבודה.',
        url: `${templateCanonicalUrl.value}#work-completion-what-to-include`,
      },
      {
        '@type': 'HowToStep',
        name: 'מחתימים את הלקוח ושומרים PDF',
        text: 'החתימו את הלקוח חתימה דיגיטלית ישירות מהמסך, שמרו את האישור וייצאו אותו כקובץ PDF להוצאת חשבונית או לארכיון.',
        url: `${templateCanonicalUrl.value}#work-completion-digital-vs-paper`,
      },
    ],
  }
})

const workCompletionItemListJsonLd = computed(() => {
  if (!isWorkCompletionTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי המדריך לאישור על ביצוע עבודה',
    numberOfItems: workCompletionPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: workCompletionPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
    })),
  }
})

const charitableSurveyHowToJsonLd = computed(() => {
  if (!isCharitableSurveyTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-program-evaluation`,
    name: 'איך בונים סקר הערכת תוכנית חברתית ב-4 שלבים',
    description: 'שלבים לבניית סקר הערכת תוכנית בעברית: הגדרת מטרת הערכה, התאמת התבנית, הפצה בקישור או בהטמעה, וניתוח התשובות ודיווח השפעה לתורמים ולהנהלה.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT10M',
    tool: [
      { '@type': 'HowToTool', name: 'תבנית סקר הערכת תוכנית של Formy' },
      { '@type': 'HowToTool', name: 'מחשב או טלפון נייד עם דפדפן' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'מטרות התוכנית והשאלות שרוצים לבדוק' },
      { '@type': 'HowToSupply', name: 'רשימת תפוצה של משתתפים, מתנדבים או בעלי עניין' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'מגדירים מטרת הערכה',
        text: 'מחליטים מה רוצים ללמוד מהסקר ואילו החלטות הוא יזין - שיפור התוכנית, דיווח לתורמים או המשך מימון.',
        url: `${templateCanonicalUrl.value}#program-eval-how-to-create`,
      },
      {
        '@type': 'HowToStep',
        name: 'מעתיקים ומתאימים את התבנית',
        text: 'בוחרים שאלות דירוג, NPS ושאלות פתוחות, מתאימים שפה ומיתוג, ומשאירים את השאלון קצר וממוקד כדי לשמור על שיעור היענות גבוה.',
        url: `${templateCanonicalUrl.value}#program-eval-questions`,
      },
      {
        '@type': 'HowToStep',
        name: 'מפיצים בקישור או בהטמעה',
        text: 'שולחים את הסקר במייל או בוואטסאפ או מטמיעים אותו בעמוד, ומאפשרים מילוי אנונימי ונוח במובייל וב-RTL.',
        url: `${templateCanonicalUrl.value}#program-eval-response-rate`,
      },
      {
        '@type': 'HowToStep',
        name: 'מנתחים ומדווחים השפעה',
        text: 'אוספים את התשובות בלוח אחד, מחשבים דירוגים ממוצעים וציון NPS, בוחרים ציטוטים, ובונים דיווח השפעה לתורמים ולהנהלה.',
        url: `${templateCanonicalUrl.value}#program-eval-reporting`,
      },
    ],
  }
})

const charitableSurveyItemListJsonLd = computed(() => {
  if (!isCharitableSurveyTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי המדריך לסקר הערכת תוכנית',
    numberOfItems: charitableSurveyPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: charitableSurveyPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
    })),
  }
})

const parentTeacherHowToJsonLd = computed(() => {
  if (!isParentTeacherTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-parent-teacher`,
    name: 'איך בונים טופס בקשת פגישת הורים-מורים ב-4 שלבים',
    description: 'שלבים לבניית טופס בקשת פגישת הורים-מורים בעברית: העתקת התבנית, הגדרת שדות ומועדים, שיתוף בקישור או בהטמעה, ותיאום עם אישור להורה במייל (ממסלול לייט).',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT5M',
    tool: [
      { '@type': 'HowToTool', name: 'תבנית בקשת פגישת הורים-מורים של Formy' },
      { '@type': 'HowToTool', name: 'מחשב או טלפון נייד עם דפדפן' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'שמות המורים והמקצועות שאליהם מתאמים פגישה' },
      { '@type': 'HowToSupply', name: 'חלונות שעות פנויים לשיחות הורים' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'מעתיקים את התבנית',
        text: 'מתחילים מהתבנית המוכנה ומתאימים שם, לוגו ושפה למסגרת החינוכית.',
        url: `${templateCanonicalUrl.value}#ptc-how-to`,
      },
      {
        '@type': 'HowToStep',
        name: 'מגדירים שדות ומועדים',
        text: 'בוחרים אילו פרטים לבקש - הורה, תלמיד, מורה, נושא ואופן פגישה - ומגדירים את חלונות השעות הפנויים לשיחה.',
        url: `${templateCanonicalUrl.value}#ptc-fields`,
      },
      {
        '@type': 'HowToStep',
        name: 'משתפים בקישור או בהטמעה',
        text: 'שולחים את הקישור להורים במייל, באפליקציה או בוואטסאפ, או מטמיעים את הטופס בעמוד הכיתה באתר בית הספר.',
        url: `${templateCanonicalUrl.value}#ptc-scheduling`,
      },
      {
        '@type': 'HowToStep',
        name: 'מתאמים ומתעדכנים',
        text: 'כל בקשה נכנסת לרשימה מסודרת; מחברים התראות אימייל, וממסלול לייט אפשר לשלוח להורה גם אישור במייל.',
        url: `${templateCanonicalUrl.value}#ptc-why-formy`,
      },
    ],
  }
})

const parentTeacherItemListJsonLd = computed(() => {
  if (!isParentTeacherTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי המדריך לטופס בקשת פגישת הורים-מורים',
    numberOfItems: parentTeacherPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: parentTeacherPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
    })),
  }
})

const fieldTripHowToJsonLd = computed(() => {
  if (!isFieldTripTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-field-trip`,
    name: 'איך בונים טופס אישור הורים לטיול ב-4 שלבים',
    description: 'שלבים לבניית טופס אישור הורים לטיול בעברית: העתקת התבנית, הגדרת שדות והסכמות, שיתוף בקישור או בהטמעה, ואיסוף אישורים חתומים עם מעקב ותזכורת.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT5M',
    tool: [
      { '@type': 'HowToTool', name: 'תבנית אישור הורים לטיול של Formy' },
      { '@type': 'HowToTool', name: 'מחשב או טלפון נייד עם דפדפן' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'פרטי הטיול: יעד, תאריך ופעילויות' },
      { '@type': 'HowToSupply', name: 'רשימת התלמידים והכיתות המשתתפות' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'מעתיקים את התבנית',
        text: 'מתחילים מהתבנית המוכנה ומתאימים שם, לוגו ושפה למסגרת החינוכית.',
        url: `${templateCanonicalUrl.value}#field-trip-how-to`,
      },
      {
        '@type': 'HowToStep',
        name: 'מגדירים שדות והסכמות',
        text: 'בוחרים אילו פרטים לבקש - תלמיד, הורה, אנשי קשר לחירום, מידע רפואי, הסכמת רחצה והסכמה לצילום - ומסמנים שדות חובה.',
        url: `${templateCanonicalUrl.value}#field-trip-fields`,
      },
      {
        '@type': 'HowToStep',
        name: 'משתפים בקישור או בהטמעה',
        text: 'שולחים את הקישור להורים בוואטסאפ, במייל או באפליקציה, או מטמיעים את הטופס בעמוד הכיתה באתר בית הספר.',
        url: `${templateCanonicalUrl.value}#field-trip-how-to`,
      },
      {
        '@type': 'HowToStep',
        name: 'אוספים אישורים ומייצאים',
        text: 'משווים את התגובות לרשימת הכיתה, שולחים תזכורת למי שלא ענה, ומייצאים את הרשימה למי שמלווה את היציאה.',
        url: `${templateCanonicalUrl.value}#field-trip-tracking`,
      },
    ],
  }
})

const fieldTripItemListJsonLd = computed(() => {
  if (!isFieldTripTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי המדריך לטופס אישור הורים לטיול',
    numberOfItems: fieldTripPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: fieldTripPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
    })),
  }
})

const garbageCollectionHowToJsonLd = computed(() => {
  if (!isGarbageCollectionTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-garbage-collection`,
    name: 'איך בונים טופס בקשת פינוי אשפה ב-4 שלבים',
    description: 'מדריך מעשי לבניית טופס בקשת פינוי אשפה, גזם ופסולת גושית בעברית - מהעתקת התבנית ועד ניהול הבקשות הנכנסות.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT10M',
    tool: [
      { '@type': 'HowToTool', name: 'מערכת הטפסים של Formy' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'פרטי המבקש וכתובת לפינוי' },
      { '@type': 'HowToSupply', name: 'סוג הפסולת ומועד איסוף מועדף' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'העתקת התבנית והתאמת השדות',
        text: 'התחילו מתבנית טופס פינוי האשפה המוכנה, התאימו את שם הטופס, השדות וההנחיות לצרכים שלכם.',
        url: `${templateCanonicalUrl.value}#garbage-how-to`,
      },
      {
        '@type': 'HowToStep',
        name: 'הגדרת שדות הבקשה החיוניים',
        text: 'ודאו שהטופס אוסף שם מלא, כתובת לפינוי, סוג הפסולת, תאריך וחלון זמן מועדף וטלפון ליצירת קשר.',
        url: `${templateCanonicalUrl.value}#garbage-fields`,
      },
      {
        '@type': 'HowToStep',
        name: 'הפצת הטופס בקישור או בהטמעה',
        text: 'שתפו את הטופס בקישור ישיר, הטמיעו אותו באתר הרשות או בעמוד הוועד, או שלחו אותו במייל ובוואטסאפ.',
        url: `${templateCanonicalUrl.value}#garbage-digital-vs-phone`,
      },
      {
        '@type': 'HowToStep',
        name: 'ניהול הבקשות והמשך טיפול',
        text: 'עקבו אחר הבקשות הנכנסות, אשרו אותן, תאמו מועד איסוף וחברו את הטופס להתראות ולאוטומציה.',
        url: `${templateCanonicalUrl.value}#garbage-why-formy`,
      },
    ],
  }
})

const garbageCollectionItemListJsonLd = computed(() => {
  if (!isGarbageCollectionTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'מדריך טופס בקשת פינוי אשפה - תוכן העניינים',
    numberOfItems: garbageCollectionPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: garbageCollectionPageSections.map((section, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
    })),
  }
})

const productReturnHowToJsonLd = computed(() => {
  if (!isProductReturnTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-product-return`,
    name: 'איך בונים טופס החזרה והחלפה של מוצר ב-4 שלבים',
    description: 'מדריך מעשי לבניית טופס בקשת החזרה, החלפה או החזר כספי בעברית - מהעתקת התבנית ועד ניהול הבקשות הנכנסות.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT10M',
    tool: [
      { '@type': 'HowToTool', name: 'מערכת הטפסים של Formy' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'פרטי הלקוח ומספר ההזמנה' },
      { '@type': 'HowToSupply', name: 'שם המוצר, סיבת ההחזרה ואופן ההחזר המבוקש' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'העתקת התבנית והתאמת השדות',
        text: 'התחילו מתבנית טופס ההחזרה וההחלפה המוכנה, התאימו את שם הטופס, השדות וההנחיות למדיניות החנות שלכם.',
        url: `${templateCanonicalUrl.value}#product-return-how-to`,
      },
      {
        '@type': 'HowToStep',
        name: 'הגדרת שדות הבקשה החיוניים',
        text: 'ודאו שהטופס אוסף פרטי לקוח, מספר הזמנה, שם המוצר ומקט, סיבת ההחזרה, מצב המוצר ואופן ההחזר המבוקש.',
        url: `${templateCanonicalUrl.value}#product-return-fields`,
      },
      {
        '@type': 'HowToStep',
        name: 'הפצת הטופס בקישור או בהטמעה',
        text: 'שתפו את הטופס בקישור ישיר, הטמיעו אותו בעמוד ההחזרות באתר, או שלחו אותו ללקוחות במייל ובוואטסאפ.',
        url: `${templateCanonicalUrl.value}#product-return-vs-channels`,
      },
      {
        '@type': 'HowToStep',
        name: 'ניהול הבקשות והמשך טיפול',
        text: 'עקבו אחר בקשות ההחזרה הנכנסות, אשרו אותן, תאמו איסוף או החזר וחברו את הטופס להתראות ולאוטומציה.',
        url: `${templateCanonicalUrl.value}#product-return-how-to`,
      },
    ],
  }
})

const productReturnItemListJsonLd = computed(() => {
  if (!isProductReturnTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'מדריך טופס החזרה והחלפה של מוצר - תוכן העניינים',
    numberOfItems: productReturnPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: productReturnPageSections.map((section, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
    })),
  }
})

const gamingPreferencesHowToJsonLd = computed(() => {
  if (!isGamingPreferencesTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-gaming-preferences`,
    name: 'איך בונים טופס העדפות משחק והצעות שיפור ב-4 שלבים',
    description: 'שלבים לבניית סקר העדפות שחקנים בעברית: הגדרת מטרת הסקר, התאמת השאלות והמיתוג, הפצה בדיסקורד, בתוך המשחק ובמייל, וניתוח התשובות, פילוח לפי פלטפורמה וסגירת מעגל מול הקהילה.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT5M',
    tool: [
      { '@type': 'HowToTool', name: 'תבנית טופס העדפות משחק של Formy' },
      { '@type': 'HowToTool', name: 'מחשב או טלפון נייד עם דפדפן' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'מטרת הסקר והשאלות שרוצים לבדוק' },
      { '@type': 'HowToSupply', name: 'ערוצי הפצה לקהילת השחקנים - דיסקורד, בתוך המשחק, מייל ורשתות' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'מגדירים את מטרת הסקר',
        text: 'מחליטים מה רוצים ללמוד - העדפות פלטפורמה וסוגה, שביעות רצון מעדכון או רעיונות לפיצרים - ואילו החלטות מוצר הסקר יזין.',
        url: `${templateCanonicalUrl.value}#gaming-prefs-why`,
      },
      {
        '@type': 'HowToStep',
        name: 'מעתיקים ומתאימים את התבנית',
        text: 'בוחרים שאלות סגורות ופתוחות לפי מודל מניעי הגיימרים, מוסיפים ציון המלצה (NPS) ושאלות מותנות, ומשאירים את הסקר קצר של עד חמש דקות.',
        url: `${templateCanonicalUrl.value}#gaming-prefs-questions`,
      },
      {
        '@type': 'HowToStep',
        name: 'מפיצים בערוצי הקהילה',
        text: 'משתפים את הקישור בדיסקורד, בתוך המשחק, במייל וברשתות, ומציעים תמריץ קליל כדי להעלות את שיעור המענה.',
        url: `${templateCanonicalUrl.value}#gaming-prefs-response-rate`,
      },
      {
        '@type': 'HowToStep',
        name: 'מנתחים, מפלחים וסוגרים מעגל',
        text: 'אוספים את התשובות בלוח אחד, מפלחים לפי פלטפורמה, גיל וסוגה, מזהים מגמות ורעיונות חוזרים, ומספרים לקהילה מה יושם בזכות המשוב.',
        url: `${templateCanonicalUrl.value}#gaming-prefs-platforms`,
      },
    ],
  }
})

const gamingPreferencesItemListJsonLd = computed(() => {
  if (!isGamingPreferencesTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי המדריך לטופס העדפות משחק והצעות שיפור',
    numberOfItems: gamingPreferencesPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: gamingPreferencesPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
    })),
  }
})

const gameBetaTesterHowToJsonLd = computed(() => {
  if (!isGameBetaTesterTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-game-beta-tester`,
    name: 'איך יוצרים טופס הרשמה לבודקי בטא למשחק',
    description: 'שלבים ליצירת טופס הרשמה לבודקי בטא בעברית: התאמת השדות, הפלטפורמות וה-NDA, הטמעה באתר ובדיסקורד, ומיון המועמדים.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT5M',
    tool: [
      { '@type': 'HowToTool', name: 'דפדפן במחשב או בנייד' },
      { '@type': 'HowToTool', name: 'תבנית טופס הרשמה לבודקי בטא של Formy' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'פרטי המשחק, הפלטפורמות ושלב הבדיקה (בטא סגורה, פתוחה או פלייטסט)' },
      { '@type': 'HowToSupply', name: 'קריטריוני הסינון לבחירת בודקים' },
      { '@type': 'HowToSupply', name: 'נוסח הסכם סודיות (NDA) ומדיניות פרטיות' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'מעתיקים ומתאימים את התבנית',
        text: 'העתיקו את תבנית טופס בודקי הבטא והתאימו את השדות, הניסוח והמיתוג למשחק ולסבב הבטא. שדות הפלטפורמה, הזמינות וה-NDA כבר בתבנית.',
        url: `${templateCanonicalUrl.value}#beta-tester-how-to-create`,
      },
      {
        '@type': 'HowToStep',
        name: 'מפרסמים ומשתפים את הקישור',
        text: 'פרסמו את הטופס והטמיעו אותו באתר המשחק, בעמוד הקהילה או בקישור לדיסקורד כדי לקבל זרם מסודר של מועמדויות.',
        url: `${templateCanonicalUrl.value}#beta-tester-fields`,
      },
      {
        '@type': 'HowToStep',
        name: 'מסננים ובוחרים בודקים',
        text: 'הפעילו התראות במייל, דרגו את המועמדים לפי פלטפורמה, ניסיון וזמינות, ובחרו את הבודקים האיכותיים ביותר לכל סבב.',
        url: `${templateCanonicalUrl.value}#beta-tester-screening`,
      },
    ],
  }
})

const gameBetaTesterItemListJsonLd = computed(() => {
  if (!isGameBetaTesterTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי המדריך לטופס הרשמה לבודקי בטא למשחק',
    numberOfItems: gameBetaTesterPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: gameBetaTesterPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
    })),
  }
})

const gameMerchHowToJsonLd = computed(() => {
  if (!isGameMerchTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-game-merch`,
    name: "איך יוצרים טופס הזמנת מרצ' גיימינג",
    description: "שלבים ליצירת טופס הזמנת מרצ' גיימינג בעברית: התאמת הפריטים, המידות וקוד ההנחה, הטמעה באתר ובקהילה, מייל אישור (מ-Lite) ומעבר לתשלום אחרי ההזמנה.",
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT5M',
    tool: [
      { '@type': 'HowToTool', name: 'דפדפן במחשב או בנייד' },
      { '@type': 'HowToTool', name: "תבנית טופס הזמנת מרצ' גיימינג של Formy" },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'רשימת המוצרים, המידות והצבעים למכירה' },
      { '@type': 'HowToSupply', name: 'פרטי המשלוח והאזורים שאליהם שולחים' },
      { '@type': 'HowToSupply', name: 'קישור לעמוד התשלום שלכם וקוד הנחה במידת הצורך' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'מעתיקים ומתאימים את התבנית',
        text: 'העתיקו את התבנית והתאימו את הפריטים, המידות, הטקסטים והמיתוג לקהל שלכם. אפשר להוסיף שדה צבע לפי הצורך.',
        url: `${templateCanonicalUrl.value}#game-merch-fields`,
      },
      {
        '@type': 'HowToStep',
        name: 'מגדירים מעבר לתשלום ומייל אישור',
        text: 'שימו קישור לעמוד התשלום שלכם בהודעת התודה; מ-Lite אפשר גם להפנות אליו אוטומטית אחרי השליחה ולשלוח ללקוח מייל אישור. בלוגיקה מותנית מציגים שדות לפי הפריט שנבחר.',
        url: `${templateCanonicalUrl.value}#game-merch-conversion`,
      },
      {
        '@type': 'HowToStep',
        name: 'מפרסמים ומשתפים את הטופס',
        text: 'פרסמו את הטופס, הטמיעו אותו בעמוד הנחיתה או באתר ושתפו את הקישור בקהילה וברשתות כדי לקבל זרם מסודר של הזמנות.',
        url: `${templateCanonicalUrl.value}#game-merch-why-formy`,
      },
    ],
  }
})

const gameMerchItemListJsonLd = computed(() => {
  if (!isGameMerchTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: "נושאי המדריך לטופס הזמנת מרצ' גיימינג",
    numberOfItems: gameMerchPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: gameMerchPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
    })),
  }
})

const ndaHowToJsonLd = computed(() => {
  if (!isNdaTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-nda`,
    name: 'איך יוצרים ומחתימים על הסכם סודיות אונליין',
    description: 'שלבים ליצירת הסכם סודיות (NDA) דיגיטלי בעברית: התאמת התבנית והסעיפים, הגדרת המידע הסודי, הוספת שדה חתימה ושליחת קישור לחתימה, וקבלת קובץ PDF חתום ומתועד.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT10M',
    tool: [
      { '@type': 'HowToTool', name: 'דפדפן במחשב או בנייד' },
      { '@type': 'HowToTool', name: 'תבנית הסכם סודיות (NDA) של Formy' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'פרטי הצדדים שיחתמו על ההסכם' },
      { '@type': 'HowToSupply', name: 'הגדרה ברורה של המידע הסודי ומטרת השימוש' },
      { '@type': 'HowToSupply', name: 'החלטה אם ה-NDA חד-צדדי או הדדי ותקופת הסודיות' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'מעתיקים ומתאימים את התבנית',
        text: 'העתיקו את תבנית הסכם הסודיות, התאימו את השדות והניסוח לעברית מלאה, ובחרו אם מדובר ב-NDA חד-צדדי או הדדי לפי התרחיש שלכם.',
        url: `${templateCanonicalUrl.value}#nda-use-cases`,
      },
      {
        '@type': 'HowToStep',
        name: 'מגדירים את המידע הסודי והסעיפים',
        text: 'הגדירו מה נחשב מידע סודי, מה מוחרג, מטרת השימוש, תקופת הסודיות והסעדים במקרה הפרה, כדי שההסכם יכסה את כל הסעיפים המרכזיים.',
        url: `${templateCanonicalUrl.value}#nda-key-clauses`,
      },
      {
        '@type': 'HowToStep',
        name: 'מוסיפים שדה חתימה ושולחים קישור',
        text: 'הוסיפו שדה חתימה דיגיטלית ושלחו קישור אחד לצד שצריך לחתום. הצד השני קורא, מאשר וחותם מהנייד או מהמחשב בלי הדפסה וסריקה.',
        url: `${templateCanonicalUrl.value}#nda-digital-signature`,
      },
      {
        '@type': 'HowToStep',
        name: 'מקבלים PDF חתום ושומרים תיעוד',
        text: 'לאחר החתימה מתקבל קובץ PDF חתום, עם הפרטים שמילא החותם ומועד השליחה לפי שעון השרת. שמרו עותק מסודר לכל בקשה כדי לשמור מסלול ביקורת מלא.',
        url: `${templateCanonicalUrl.value}#nda-download-vs-digital`,
      },
    ],
  }
})

const ndaItemListJsonLd = computed(() => {
  if (!isNdaTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי המדריך להסכם סודיות (NDA)',
    numberOfItems: ndaPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: ndaPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
      description: section.description,
    })),
  }
})

const productReviewHowToJsonLd = computed(() => {
  if (!isProductReviewTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-product-review`,
    name: 'איך יוצרים טופס חוות דעת על מוצר',
    description: 'שלבים ליצירת טופס חוות דעת על מוצר בעברית: התאמת שם המוצר, הדירוג והשדות, הוספת שדה תמונה (ממסלול לייט) ושאלת המלצה, שיתוף הקישור אחרי הרכישה, ואיסוף וניתוח הביקורות במקום אחד.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT5M',
    tool: [
      { '@type': 'HowToTool', name: 'דפדפן במחשב או בנייד' },
      { '@type': 'HowToTool', name: 'תבנית טופס חוות דעת על מוצר של Formy' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'רשימת המוצרים שעליהם רוצים לאסוף ביקורות' },
      { '@type': 'HowToSupply', name: 'שאלות דירוג וטקסט פתוח מותאמות למותג' },
      { '@type': 'HowToSupply', name: 'ערוץ שיתוף הקישור אחרי הרכישה (מייל, QR או עמוד תודה)' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'מעתיקים ומתאימים את התבנית',
        text: 'העתיקו את התבנית, התאימו את שם המוצר, הדירוג והשדות למותג שלכם, והוסיפו שדה תמונה (ממסלול לייט) ושאלת המלצה לפי הצורך.',
        url: `${templateCanonicalUrl.value}#product-review-fields`,
      },
      {
        '@type': 'HowToStep',
        name: 'משתפים את הטופס בזמן הנכון',
        text: 'שתפו את הקישור מיד אחרי הרכישה במייל, בעמוד תודה או בקוד QR על האריזה, והפעילו התראות אוטומטיות כדי לקבל כל חוות דעת מיד.',
        url: `${templateCanonicalUrl.value}#product-review-how-to`,
      },
      {
        '@type': 'HowToStep',
        name: 'אוספים, מנתחים ומציגים ביקורות',
        text: 'רכזו את התשובות בלוח אחד, חשבו דירוג ממוצע וזהו מגמות, ואז הציגו את הביקורות והדירוג ללקוחות הבאים כדי לחזק אמון ולהגדיל המרות.',
        url: `${templateCanonicalUrl.value}#product-review-conversion`,
      },
    ],
  }
})

const productReviewItemListJsonLd = computed(() => {
  if (!isProductReviewTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי המדריך לטופס חוות דעת על מוצר',
    numberOfItems: productReviewPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: productReviewPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
    })),
  }
})

const alumniFeedbackHowToJsonLd = computed(() => {
  if (!isAlumniFeedbackTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-alumni-feedback`,
    name: 'איך יוצרים טופס משוב והצעות לבוגרים',
    description: 'שלבים ליצירת סקר בוגרים בעברית - התאמת השאלות והמיתוג, שיתוף הקישור עם הבוגרים, ואיסוף וניתוח התשובות.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT10M',
    tool: [
      { '@type': 'HowToTool', name: 'דפדפן במחשב או בנייד' },
      { '@type': 'HowToTool', name: 'תבנית טופס משוב לבוגרים של Formy' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'מטרות מדידה - שביעות רצון, מעורבות ורעיונות לשיפור' },
      { '@type': 'HowToSupply', name: 'רשימת תפוצה או קישור הפצה לקהילת הבוגרים' },
      { '@type': 'HowToSupply', name: 'פילוח לפי שנת סיום ותחום לימודים' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'מעתיקים ומתאימים את התבנית',
        text: 'העתיקו את תבנית משוב הבוגרים והתאימו את השאלות, הניסוח והמיתוג למוסד שלכם. שאלת ההמלצה (NPS) ושנת הסיום כבר בטופס.',
        url: `${templateCanonicalUrl.value}#alumni-feedback-how-to`,
      },
      {
        '@type': 'HowToStep',
        name: 'משתפים את הקישור עם הבוגרים',
        text: 'שתפו את הסקר בדיוור, ברשתות ובקבוצות הבוגרים, והקפידו על פנייה אישית ועל תזמון נכון כדי להעלות את שיעור המענה.',
        url: `${templateCanonicalUrl.value}#alumni-feedback-response-rate`,
      },
      {
        '@type': 'HowToStep',
        name: 'אוספים ומנתחים את התשובות',
        text: 'אספו את התשובות במקום אחד, פלחו לפי מחזור ותחום, זהו מגמות והצעות חוזרות, וסגרו מעגל מול הבוגרים על מה ייושם.',
        url: `${templateCanonicalUrl.value}#alumni-feedback-questions`,
      },
    ],
  }
})

const alumniFeedbackItemListJsonLd = computed(() => {
  if (!isAlumniFeedbackTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי המדריך לטופס משוב והצעות לבוגרים',
    numberOfItems: alumniFeedbackPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: alumniFeedbackPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
    })),
  }
})

const patientSatisfactionHowToJsonLd = computed(() => {
  if (!isPatientSatisfactionTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-patient-satisfaction`,
    name: 'איך יוצרים סקר שביעות רצון מטופלים בעברית',
    description: 'שלבים ליצירת סקר שביעות רצון מטופלים בעברית - התאמת השאלות והמיתוג, הפצת הקישור סמוך לביקור, ואיסוף וניתוח התשובות לשיפור השירות.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT5M',
    tool: [
      { '@type': 'HowToTool', name: 'דפדפן במחשב או בנייד' },
      { '@type': 'HowToTool', name: 'תבנית סקר שביעות רצון מטופלים של Formy' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'מטרות מדידה - שביעות רצון, ממדי HCAHPS ונכונות להמליץ' },
      { '@type': 'HowToSupply', name: 'ערוץ הפצה למטופלים - מייל, SMS או קישור בסיום הביקור' },
      { '@type': 'HowToSupply', name: 'שאלות פתוחות על מה שעבד היטב ועל מה שדורש שיפור' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'מעתיקים ומתאימים את התבנית',
        text: 'העתיקו את תבנית סקר שביעות הרצון, התאימו את השאלות, הניסוח והמיתוג למסגרת שלכם והוסיפו שאלת נכונות להמליץ (NPS).',
        url: `${templateCanonicalUrl.value}#patient-satisfaction-questions`,
      },
      {
        '@type': 'HowToStep',
        name: 'מפיצים את הסקר סמוך לביקור',
        text: 'שלחו קישור או הטמיעו את הסקר במייל, ב-SMS או בדף סיום הביקור, רצוי תוך 48 שעות, כשהחוויה עדיין טרייה.',
        url: `${templateCanonicalUrl.value}#patient-satisfaction-how-to`,
      },
      {
        '@type': 'HowToStep',
        name: 'אוספים, מנתחים וסוגרים את הלולאה',
        text: 'רכזו את התשובות במקום אחד, חשבו מדד המלצה ושביעות רצון, בחנו מגמות לאורך זמן ותרגמו תובנות לשיפורי שירות.',
        url: `${templateCanonicalUrl.value}#patient-satisfaction-why-formy`,
      },
    ],
  }
})

const patientSatisfactionItemListJsonLd = computed(() => {
  if (!isPatientSatisfactionTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי המדריך לסקר שביעות רצון מטופלים',
    numberOfItems: patientSatisfactionPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: patientSatisfactionPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
    })),
  }
})

const gamingTournamentHowToJsonLd = computed(() => {
  if (!isGamingTournamentTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-gaming-tournament`,
    name: 'איך יוצרים טופס הרשמה לטורניר גיימינג ואי-ספורט',
    description: 'שלבים ליצירת טופס הרשמה לטורניר גיימינג בעברית - התאמת התבנית והמיתוג, הוספת שדות גיימינג והפרדת סולו מקבוצה, הפעלת לוגיקה והתראות, ופרסום ושיתוף הקישור בדיסקורד וברשתות.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT5M',
    tool: [
      { '@type': 'HowToTool', name: 'דפדפן במחשב או בנייד' },
      { '@type': 'HowToTool', name: 'תבנית טופס הרשמה לטורניר גיימינג של Formy' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'רשימת שדות - שם במשחק, פלטפורמה, מזהה דיסקורד והרכב קבוצה' },
      { '@type': 'HowToSupply', name: 'פורמט הטורניר וגדלי הקבוצות הנדרשים' },
      { '@type': 'HowToSupply', name: 'תקנון וכללי הגינות ואישור הורה לקטינים' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'מעתיקים ומתאימים את התבנית',
        text: 'העתיקו את תבנית ההרשמה לטורניר, התאימו את השם, הלוגו וצבעי הטורניר, ונסחו הנחיות ברורות למשתתפים.',
        url: `${templateCanonicalUrl.value}#gaming-tournament-fields`,
      },
      {
        '@type': 'HowToStep',
        name: 'מוסיפים שדות גיימינג ומפרידים סולו מקבוצה',
        text: 'הוסיפו שם במשחק, פלטפורמה, מזהה דיסקורד ושדה הרכב קבוצה, והפכו שדות קריטיים לחובה כדי לקבל הרשמות מלאות.',
        url: `${templateCanonicalUrl.value}#gaming-tournament-fields`,
      },
      {
        '@type': 'HowToStep',
        name: 'מפעילים לוגיקה והתראות',
        text: 'הציגו את שדות הקבוצה רק בהרשמה קבוצתית בעזרת לוגיקה מותנית, והפעילו התראות אימייל על כל הרשמה חדשה.',
        url: `${templateCanonicalUrl.value}#gaming-tournament-steps`,
      },
      {
        '@type': 'HowToStep',
        name: 'מפרסמים ומשתפים בדיסקורד וברשתות',
        text: 'פרסמו את הטופס, שתפו את הקישור בערוצי הדיסקורד וברשתות או הטמיעו אותו בעמוד הטורניר כדי לאסוף נרשמים.',
        url: `${templateCanonicalUrl.value}#gaming-tournament-steps`,
      },
    ],
  }
})

const gamingTournamentItemListJsonLd = computed(() => {
  if (!isGamingTournamentTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי המדריך לטופס הרשמה לטורניר גיימינג ואי-ספורט',
    numberOfItems: gamingTournamentPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: gamingTournamentPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
    })),
  }
})

const politicalPetitionHowToJsonLd = computed(() => {
  if (!isPoliticalPetitionTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-political-petition`,
    name: 'איך יוצרים טופס עצומה פוליטית לאיסוף חתימות',
    description: 'שלבים ליצירת טופס עצומה פוליטית בעברית - העתקת התבנית והתאמת המיתוג, ניסוח הדרישה והכותרת, הפעלת לוגיקה והתראות, ופרסום ושיתוף הקישור ברשתות ובוואטסאפ.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT5M',
    tool: [
      { '@type': 'HowToTool', name: 'דפדפן במחשב או בנייד' },
      { '@type': 'HowToTool', name: 'תבנית טופס עצומה פוליטית של Formy' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'רשימת שדות - שם מלא, אימייל, טלפון, יישוב והנושא המרכזי' },
      { '@type': 'HowToSupply', name: 'נוסח הדרישה והכתובת - אל מי פונים' },
      { '@type': 'HowToSupply', name: 'נוסח הסכמה לעדכונים ומדיניות פרטיות' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'מעתיקים ומתאימים את התבנית',
        text: 'העתיקו את תבנית העצומה, התאימו את הלוגו, הצבעים ושם הקמפיין, ונסחו הנחיות ברורות לחותמים.',
        url: `${templateCanonicalUrl.value}#petition-fields`,
      },
      {
        '@type': 'HowToStep',
        name: 'מנסחים את הדרישה והכותרת',
        text: 'כתבו במדויק מה הדרישה ואל מי פונים, והוסיפו את השדות שאוספים שם, פרטי קשר, יישוב ונושא מרכזי.',
        url: `${templateCanonicalUrl.value}#petition-fields`,
      },
      {
        '@type': 'HowToStep',
        name: 'מפעילים לוגיקה והתראות',
        text: 'הוסיפו שדות מותנים בעזרת לוגיקה מותנית, בקשו הסכמה לעדכונים והפעילו התראות אימייל על כל חתימה חדשה.',
        url: `${templateCanonicalUrl.value}#petition-steps`,
      },
      {
        '@type': 'HowToStep',
        name: 'מפרסמים ומשתפים',
        text: 'פרסמו את הטופס, שתפו את הקישור ברשתות ובוואטסאפ או הטמיעו אותו בעמוד הקמפיין כדי לאסוף חתימות.',
        url: `${templateCanonicalUrl.value}#petition-steps`,
      },
    ],
  }
})

const politicalPetitionItemListJsonLd = computed(() => {
  if (!isPoliticalPetitionTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי המדריך לטופס עצומה פוליטית',
    numberOfItems: politicalPetitionPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: politicalPetitionPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
    })),
  }
})

const discSurveyHowToJsonLd = computed(() => {
  if (!isDiscSurveyTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-disc-survey`,
    name: 'איך יוצרים שאלון DISC דיגיטלי בעברית',
    description: 'שלבים ליצירת שאלון DISC בעברית, התאמת השאלות והמיתוג, שיתוף הקישור וניתוח התשובות לפי סגנון.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT5M',
    tool: [
      { '@type': 'HowToTool', name: 'דפדפן במחשב או בנייד' },
      { '@type': 'HowToTool', name: 'תבנית שאלון DISC של Formy' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'רשימת השאלות והמשתתפים' },
      { '@type': 'HowToSupply', name: 'מטרת השאלון - גיוס, צוות או סדנה' },
      { '@type': 'HowToSupply', name: 'הסבר שקוף על אופן השימוש בתוצאות' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'מעתיקים ומתאימים את התבנית',
        text: 'העתיקו את תבנית שאלון ה-DISC, התאימו את השאלות, הניסוח והמיתוג לארגון שלכם ולמטרת השאלון.',
        url: `${templateCanonicalUrl.value}#disc-how-to-create`,
      },
      {
        '@type': 'HowToStep',
        name: 'מפרסמים ושולחים את הקישור',
        text: 'פרסמו את השאלון ושלחו את הקישור למשתתפים או שבצו אותו בתהליך הגיוס או הסדנה כדי לאסוף תשובות מלאות.',
        url: `${templateCanonicalUrl.value}#disc-fields`,
      },
      {
        '@type': 'HowToStep',
        name: 'מנתחים ומשתמשים בתובנות',
        text: 'נתחו את התשובות לפי סגנון, שתפו את התובנות עם המשתתפים והשתמשו בהן לשיחה, למודעות עצמית ולשיפור שיתוף הפעולה.',
        url: `${templateCanonicalUrl.value}#disc-by-sector`,
      },
    ],
  }
})

const discSurveyItemListJsonLd = computed(() => {
  if (!isDiscSurveyTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי המדריך לשאלון DISC',
    numberOfItems: discSurveyPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: discSurveyPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
    })),
  }
})

const alumniCareerSurveyHowToJsonLd = computed(() => {
  if (!isAlumniCareerSurveyTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-alumni-career-survey`,
    name: 'איך יוצרים סקר פיתוח קריירה לבוגרים',
    description: 'שלבים ליצירת סקר בוגרים דיגיטלי בעברית: התאמת השאלות, שליחת הקישור לבוגרים, איסוף התשובות וקורות החיים (העלאת קבצים ממסלול לייט), וניתוח הנתונים.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT10M',
    tool: [
      { '@type': 'HowToTool', name: 'דפדפן במחשב או בנייד' },
      { '@type': 'HowToTool', name: 'תבנית סקר פיתוח קריירה לבוגרים של Formy' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'רשימת תפוצה של הבוגרים ופרטי קשר' },
      { '@type': 'HowToSupply', name: 'שאלות הסקר המותאמות לתחומי הלימוד והמחזורים' },
      { '@type': 'HowToSupply', name: 'הגדרת מדדים כמו שיעור היענות ושיעור ידיעה' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'מעתיקים ומתאימים את התבנית',
        text: 'העתיקו את תבנית סקר הקריירה, התאימו את השאלות, השפה והמיתוג לקהל הבוגרים, והוסיפו שדות לתפקיד, ענף וסטטוס תעסוקה.',
        url: `${templateCanonicalUrl.value}#alumni-career-questions`,
      },
      {
        '@type': 'HowToStep',
        name: 'שולחים לבוגרים ומעלים היענות',
        text: 'שתפו את קישור הסקר במייל וברשתות, שמרו עליו קצר ומותאם למובייל, והוסיפו תזכורות בשליחה מרוכזת (ממסלול לייט) ולוגיקה מותנית כדי להעלות את שיעור ההיענות.',
        url: `${templateCanonicalUrl.value}#alumni-career-response-rate`,
      },
      {
        '@type': 'HowToStep',
        name: 'אוספים, מנתחים ופועלים',
        text: 'אספו את התשובות וקורות החיים (העלאת קבצים ממסלול לייט) במקום אחד, פלחו לפי מחזור ותחום, חשבו שיעור השמה ושביעות רצון, והפכו את התובנות לפעולה.',
        url: `${templateCanonicalUrl.value}#alumni-career-analyze`,
      },
    ],
  }
})

const alumniCareerSurveyItemListJsonLd = computed(() => {
  if (!isAlumniCareerSurveyTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי המדריך לסקר פיתוח קריירה לבוגרים',
    numberOfItems: alumniCareerSurveyPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: alumniCareerSurveyPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
    })),
  }
})

const buildingCommitteeReceiptHowToJsonLd = computed(() => {
  if (!isBuildingCommitteeReceiptTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-building-committee-receipt`,
    name: 'איך מתעדים תשלום ועד בית - שלב אחר שלב',
    description: 'נציג הוועד מתעד תשלום שנבדק בנפרד, בטופס שפורסם בחשבון. המספור והשליחה ידניים, חתימה אינה חובה, וההדגמה בעמוד אינה נשמרת או מפיקה PDF.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    tool: [
      { '@type': 'HowToTool', name: 'תבנית קבלת ועד בית של Formy' },
      { '@type': 'HowToTool', name: 'טלפון נייד או מחשב עם דפדפן' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'פרטי הדייר ומספר הדירה' },
      { '@type': 'HowToSupply', name: 'סכום התשלום והתקופה שעבורה שולם' },
      { '@type': 'HowToSupply', name: 'בדיקה עצמאית שהכסף התקבל ומספר קבלה שנבדק מול הרישום הקיים' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'יוצרים עותק בחשבון ומפרסמים את הטופס',
        text: 'יוצרים עותק של התבנית בחשבון ומתאימים את השדות לבניין. מפרסמים כדי לשמור הגשות; מילוי ההדגמה בעמוד אינו שומר רשומה.',
        url: `${templateCanonicalUrl.value}#building-committee-receipt-how-it-works`,
      },
      {
        '@type': 'HowToStep',
        name: 'בודקים שהכסף התקבל וממלאים הגשה',
        text: 'נציג הוועד בודק בנפרד שהכסף התקבל, ואז ממלא בטופס שפורסם את הבניין, מספר הקבלה הידני, הדייר, הדירה, הסכום, התקופה ואמצעי התשלום.',
        url: `${templateCanonicalUrl.value}#building-committee-receipt-includes`,
      },
      {
        '@type': 'HowToStep',
        name: 'בודקים את הפרטים ואת נציג הוועד',
        text: 'בודקים את מספר הקבלה ואת שם נציג הוועד שנותן את האישור. ניתן להשאיר את שדה החתימה ריק כשאין צורך בחתימה; הדייר אינו חותם בשם הוועד.',
        url: `${templateCanonicalUrl.value}#building-committee-receipt-types`,
      },
      {
        '@type': 'HowToStep',
        name: 'מייצאים את ההגשה ושולחים עותק אישי',
        text: 'פותחים את ההגשה השמורה, מייצאים או מדפיסים ל-PDF, בודקים שהקובץ והנמען נכונים ושולחים לדייר עותק אישי באופן ידני. בתשלום הבא ממלאים הגשה חדשה ובודקים את הפרטים מחדש.',
        url: `${templateCanonicalUrl.value}#building-committee-receipt-print-vs-digital`,
      },
    ],
  }
})

const buildingCommitteeReceiptItemListJsonLd = computed(() => {
  if (!isBuildingCommitteeReceiptTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי המדריך לקבלות ועד בית',
    numberOfItems: buildingCommitteeReceiptPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: buildingCommitteeReceiptPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
      description: section.description,
    })),
  }
})

const committeeElectionHowToJsonLd = computed(() => {
  if (!isCommitteeElectionTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-committee-election`,
    name: 'איך כותבים פרוטוקול בחירת ועד בית - שלב אחר שלב',
    description: 'מדריך למילוי פרוטוקול בחירת ועד בית בעברית לפי התקנון המצוי: ההודעה וסדר היום, המניין או השעה החלופית, שיטת ההצבעה והקולות לכל מועמד, הנבחרים, וחתימות יושב ראש האסיפה ומזכיר/ת האסיפה.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT15M',
    tool: [
      { '@type': 'HowToTool', name: 'תבנית פרוטוקול בחירת ועד בית של Formy' },
      { '@type': 'HowToTool', name: 'טלפון נייד או מחשב עם דפדפן' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'ההודעה על האסיפה ותאריך מסירתה' },
      { '@type': 'HowToSupply', name: 'כתובת הבניין ומספר הדירות' },
      { '@type': 'HowToSupply', name: 'רשימת הנוכחים, כתבי המינוי של באי-הכוח ושמות המועמדים' },
      { '@type': 'HowToSupply', name: 'תוצאות ההצבעה ומספרי תעודת זהות של הנבחרים' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'ממלאים את פרטי ההודעה והאסיפה',
        text: 'ממלאים את כתובת הבניין ומספר הדירות, את תאריך מסירת ההודעה, את מועד האסיפה ומקומה ואת השעה החלופית אם נקבעה בהודעה, ומסמנים שבחירת הנציגות נכללה בסדר היום.',
        url: `${templateCanonicalUrl.value}#committee-election-notice`,
      },
      {
        '@type': 'HowToStep',
        name: 'רושמים את הנוכחים ואת המניין',
        text: 'רושמים כמה בעלי דירות נכחו, בעצמם או באמצעות בא-כוח, ומסמנים אם נכחו בעלי מחצית הדירות לפחות או שהאסיפה נפתחה בשעה החלופית שנקבעה בהודעה.',
        url: `${templateCanonicalUrl.value}#committee-election-quorum`,
      },
      {
        '@type': 'HowToStep',
        name: 'רושמים את שיטת ההצבעה ואת הקולות',
        text: 'לפי סעיף 13(א) לתקנון המצוי ההצבעה היא בהרמת ידיים, ותתקיים הצבעה בקלפי אם דרשו זאת לפחות רבע מבעלי הדירות הנוכחים. רושמים את המועמדים ואת מספר הקולות שקיבל כל אחד.',
        url: `${templateCanonicalUrl.value}#committee-election-voting`,
      },
      {
        '@type': 'HowToStep',
        name: 'מתעדים את הנבחרים',
        text: 'רושמים את חברי הנציגות שנבחרו עם שם, מספר תעודת זהות ומספר דירה, מי נבחר לגזבר, ואת הכהונה: עד בחירת נציגות חדשה באסיפה הכללית הרגילה הבאה.',
        url: `${templateCanonicalUrl.value}#committee-election-example`,
      },
      {
        '@type': 'HowToStep',
        name: 'חותמים ומורידים PDF',
        text: 'בסוף האסיפה חותמים יושב ראש האסיפה ומזכיר/ת האסיפה, כל אחד בשדה שלו. אחרי השליחה מורידים את הפרוטוקול כקובץ PDF מעמוד התודה, ורושמים את ההחלטה בספר ההחלטות.',
        url: `${templateCanonicalUrl.value}#committee-election-bank`,
      },
    ],
  }
})

const committeeElectionItemListJsonLd = computed(() => {
  if (!isCommitteeElectionTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי המדריך לפרוטוקול בחירת ועד בית',
    numberOfItems: committeeElectionPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: committeeElectionPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
      description: section.description,
    })),
  }
})

const committeeElectionDefinedTermSetJsonLd = computed(() => {
  if (!isCommitteeElectionTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  const baseId = `${templateCanonicalUrl.value}#committee-election-glossary`
  return {
    '@type': 'DefinedTermSet',
    '@id': baseId,
    name: 'מילון מונחים - בחירת ועד בית',
    inLanguage: 'he-IL',
    hasDefinedTerm: [
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-netzigut`,
        name: 'נציגות הבית המשותף',
        description: 'הגוף שמנהל את ענייני הבית המשותף, שבשפת יום-יום נקרא ועד הבית. לפי התקנון המצוי יש בה חבר אחד עד חמישה חברים (סעיף 15(א)).',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-takanon-matzui`,
        name: 'התקנון המצוי',
        description: 'התקנון שבתוספת לחוק המקרקעין. הוא חל על בית משותף שלא נרשם לו תקנון, ובעניין שהתקנון הרשום לא מסדיר (סעיף 64 לחוק).',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-minyan-chuki`,
        name: 'מניין חוקי',
        description: 'השתתפות של בעלי מחצית הדירות לפחות, בעצמם או באמצעות באי-כוח, באסיפה שההודעה עליה נמסרה כדין (סעיף 8(א) לתקנון המצוי).',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-shaa-chalufit`,
        name: 'שעה חלופית',
        description: 'שעה אחרת באותו יום שההודעה על האסיפה יכולה לקבוע, למקרה שבשעת הפתיחה אין מניין חוקי. אסיפה שנפתחת בה חוקית בכל מספר משתתפים (סעיף 8(ב) לתקנון המצוי).',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-hatzbaa-bekalpi`,
        name: 'הצבעה בקלפי',
        description: 'הצבעה בפתקים במקום הרמת ידיים. מתקיימת אם דרשו זאת לפחות רבע מבעלי הדירות הנוכחים (סעיף 13(א) לתקנון המצוי).',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-gizbar`,
        name: 'גזבר הנציגות',
        description: 'החבר שנבחר לגזבר בנציגות של יותר מחבר אחד. הוא מנהל פנקס הכנסות והוצאות ומפקיד את ההכנסות בחשבון בנק על שם הבית המשותף (סעיפים 15(א) ו-16 לתקנון המצוי).',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-ba-koach`,
        name: 'בא-כוח וכתב מינוי',
        description: 'מי שבעל דירה מינה להשתתף ולהצביע בשמו באסיפה. הוא מביא לנציגות, סמוך לפתיחת האסיפה, כתב מינוי חתום בידי בעל הדירה (סעיף 14 לתקנון המצוי).',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-sefer-hachlatot`,
        name: 'ספר ההחלטות',
        description: 'הספר שבו נרשמות החלטות בעלי הדירות. החלטה שהתקבלה לפי התקנון ונרשמה בו מחייבת כל בעל דירה, והוא פתוח לעיון כל בעל דירה בכל עת סבירה (סעיף 71(א) לחוק המקרקעין).',
        inDefinedTermSet: baseId,
      },
    ],
  }
})

const carSaleAgreementHowToJsonLd = computed(() => {
  if (!isCarSaleAgreementTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-car-sale-agreement`,
    name: 'איך ממלאים זיכרון דברים למכירת רכב - שלב אחר שלב',
    description: 'מדריך למילוי זיכרון דברים למכירת רכב בעברית: פרטי המוכר והקונה, פרטי הרכב, המחיר ואופן התשלום, מועדי המסירה והעברת הבעלות, וחתימה של שני הצדדים מאותו טלפון.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT10M',
    tool: [
      { '@type': 'HowToTool', name: 'תבנית זיכרון דברים למכירת רכב של Formy' },
      { '@type': 'HowToTool', name: 'טלפון נייד או מחשב עם דפדפן' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'רישיון הרכב ופרטי הרכב' },
      { '@type': 'HowToSupply', name: 'תעודות זהות של המוכר והקונה' },
      { '@type': 'HowToSupply', name: 'המחיר המוסכם ואופן התשלום' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'ממלאים את פרטי המוכר והקונה',
        text: 'מעתיקים את התבנית וממלאים את שמות המוכר והקונה, מספרי תעודת הזהות ופרטי הקשר של שני הצדדים לעסקה.',
        url: `${templateCanonicalUrl.value}#carsale-fields`,
      },
      {
        '@type': 'HowToStep',
        name: 'מזינים את פרטי הרכב המלאים',
        text: 'רושמים יצרן ודגם, מספר רישוי, שנת ייצור, קילומטראז׳, מספר שלדה ומספר בעלים, ובודקים אותם מול רישיון הרכב.',
        url: `${templateCanonicalUrl.value}#carsale-fields`,
      },
      {
        '@type': 'HowToStep',
        name: 'קובעים מחיר, תשלום ומועדי מסירה והעברת בעלות',
        text: 'מזינים את המחיר המוסכם, אופן התשלום, מקדמה ויתרה, מועד מסירת הרכב ומועד העברת הבעלות.',
        url: `${templateCanonicalUrl.value}#carsale-transfer`,
      },
      {
        '@type': 'HowToStep',
        name: 'שני הצדדים חותמים ומורידים את זיכרון הדברים כ-PDF',
        text: 'המוכר חותם באצבע, מעבירים את הטלפון והקונה חותם. זיכרון הדברים נשמר עם כל הפרטים ושתי החתימות, ואפשר להוריד אותו כקובץ PDF.',
        url: `${templateCanonicalUrl.value}#carsale-formy`,
      },
    ],
  }
})

const carSaleAgreementItemListJsonLd = computed(() => {
  if (!isCarSaleAgreementTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי המדריך לזיכרון דברים למכירת רכב',
    numberOfItems: carSaleAgreementPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: carSaleAgreementPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
      description: section.description,
    })),
  }
})

const carSaleAgreementDefinedTermSetJsonLd = computed(() => {
  if (!isCarSaleAgreementTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  const baseId = `${templateCanonicalUrl.value}#car-sale-agreement-glossary`
  return {
    '@type': 'DefinedTermSet',
    '@id': baseId,
    name: 'מילון מונחים - זיכרון דברים למכירת רכב',
    inLanguage: 'he-IL',
    hasDefinedTerm: [
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-zikaron-dvarim`,
        name: 'זיכרון דברים',
        description: 'הסכם קצר בין המוכר לקונה שמסכם את עיקרי עסקת מכירת הרכב. אם הוא מחייב כמו חוזה תלוי בכוונת הצדדים להתחייב ובכך שהוא כולל את הפרטים המהותיים של העסקה.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-haavarat-baalut`,
        name: 'העברת בעלות',
        description: 'רישום הרכב על שם הקונה ברשות הרישוי, בסניף דואר ישראל או באזור האישי ב-gov.il, שבו הקונה מאשר את הבקשה בתוך 60 דקות. עד הרישום, הבעלים הרשום נחשב אחראי לעבירות תנועה ברכב, אלא אם יוכיח מי נהג בו או למי מסר אותו.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-as-is`,
        name: 'מכירה במצב קיים (AS-IS)',
        description: 'מכירת הרכב במצבו הנוכחי לאחר שהקונה בדק אותו. לפי סעיף 16 לחוק המכר, תנאי כזה לא חל על ליקוי שהמוכר ידע עליו, או היה עליו לדעת עליו, ולא גילה לקונה.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-mispar-shelda`,
        name: 'מספר שלדה',
        description: 'מספר השלדה הייחודי של הרכב (VIN) המופיע ברישיון הרכב ומזהה אותו באופן חד-ערכי.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-kilometrage`,
        name: 'קילומטראז׳ (מד המרחק)',
        description: 'קריאת מד המרחק של הרכב, המעידה על היקף השימוש בו ומשפיעה על שוויו.',
        inDefinedTermSet: baseId,
      },
    ],
  }
})

const residentsMeetingHowToJsonLd = computed(() => {
  if (!isResidentsMeetingTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-residents-meeting`,
    name: 'איך כותבים פרוטוקול אסיפת דיירים - שלב אחר שלב',
    description: 'מדריך למילוי פרוטוקול אסיפת דיירים בעברית לפי התקנון המצוי: ההודעה וסדר היום, המניין או השעה החלופית, הנוכחים ובאי-הכוח, ההחלטות ותוצאות ההצבעה, וחתימות יושב ראש האסיפה ומזכיר/ת האסיפה.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT15M',
    tool: [
      { '@type': 'HowToTool', name: 'תבנית פרוטוקול אסיפת דיירים של Formy' },
      { '@type': 'HowToTool', name: 'טלפון נייד או מחשב עם דפדפן' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'כתובת הבניין ומספר הדירות' },
      { '@type': 'HowToSupply', name: 'רשימת בעלי הדירות' },
      { '@type': 'HowToSupply', name: 'ההודעה על האסיפה, תאריך מסירתה וסדר היום' },
      { '@type': 'HowToSupply', name: 'כתבי המינוי של באי-הכוח' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'ממלאים את פרטי ההודעה והאסיפה',
        text: 'ממלאים את כתובת הבניין, את מועד האסיפה, מקומה וסוגה, את תאריך מסירת ההודעה ואת השעה החלופית אם נקבעה בה, ומעתיקים את סדר היום כפי שפורט בהודעה.',
        url: `${templateCanonicalUrl.value}#residents-meeting-agenda`,
      },
      {
        '@type': 'HowToStep',
        name: 'בוחרים יושב ראש ומזכיר ורושמים את המניין',
        text: 'בפתיחה האסיפה בוחרת יושב ראש ומזכיר/ה (סעיף 10 לתקנון המצוי). רושמים את חברי הנציגות, את בעלי הדירות שנכחו בעצמם ואת באי-הכוח, ומסמנים אם היו מיוצגות מחצית הדירות לפחות או שהאסיפה נפתחה בשעה החלופית.',
        url: `${templateCanonicalUrl.value}#residents-meeting-quorum`,
      },
      {
        '@type': 'HowToStep',
        name: 'רושמים את ההחלטות ואת תוצאות ההצבעה',
        text: 'לכל נושא רושמים תמצית דיון, את ההחלטה בנוסח שיירשם בספר ההחלטות ואת הקולות: בעד, נגד ונמנעים. לכל דירה קול אחד, וההצבעה בהרמת ידיים, או בקלפי אם דרשו זאת לפחות רבע מבעלי הדירות הנוכחים (סעיף 13).',
        url: `${templateCanonicalUrl.value}#residents-meeting-voting`,
      },
      {
        '@type': 'HowToStep',
        name: 'חותמים ומורידים PDF',
        text: 'רושמים את המשימות, האחראים ומועד האסיפה הבאה. בסוף האסיפה חותמים יושב ראש האסיפה ומזכיר/ת האסיפה, כל אחד בשדה שלו. אחרי השליחה מורידים את הפרוטוקול כקובץ PDF מעמוד התודה, ורושמים את ההחלטות בספר ההחלטות.',
        url: `${templateCanonicalUrl.value}#residents-meeting-signatures`,
      },
    ],
  }
})

const residentsMeetingItemListJsonLd = computed(() => {
  if (!isResidentsMeetingTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי המדריך לפרוטוקול אסיפת דיירים',
    numberOfItems: residentsMeetingPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: residentsMeetingPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
      description: section.description,
    })),
  }
})

const priceQuoteHowToJsonLd = computed(() => {
  if (!isPriceQuoteTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-price-quote`,
    name: 'איך מכינים ושולחים הצעת מחיר - שלב אחר שלב',
    description: 'מדריך ליצירת הצעת מחיר מקצועית בעברית: מילוי פרטי העסק והלקוח, פירוט הפריטים עם כמות ומחיר ליחידה, חישוב מע״מ וסכום כולל, חתימה דיגיטלית ושליחה ב-PDF.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT10M',
    tool: [
      { '@type': 'HowToTool', name: 'תבנית הצעת מחיר של Formy' },
      { '@type': 'HowToTool', name: 'דפדפן בנייד או במחשב' },
    ],
    supply: [
      { '@type': 'HowToSupply', name: 'פרטי העסק: שם, עוסק מורשה או ח.פ. ופרטי קשר' },
      { '@type': 'HowToSupply', name: 'פרטי הלקוח שאליו נשלחת ההצעה' },
      { '@type': 'HowToSupply', name: 'פירוט המוצרים או השירותים, כמות ומחיר ליחידה' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'ממלאים פרטי עסק, לקוח ומספר הצעה',
        text: 'העתיקו את התבנית ומלאו את פרטי העסק, פרטי הלקוח, מספר הצעה ותאריך. פרטים מדויקים הופכים את ההצעה למקצועית וקלה לאיתור.',
        url: `${templateCanonicalUrl.value}#price-quote-includes`,
      },
      {
        '@type': 'HowToStep',
        name: 'מפרטים פריטים, כמות ומחיר ליחידה',
        text: 'רשמו את המוצרים או השירותים, הכמות והמחיר ליחידה. פירוט ברור עוזר ללקוח להבין בדיוק מה כלול בהצעה.',
        url: `${templateCanonicalUrl.value}#price-quote-includes`,
      },
      {
        '@type': 'HowToStep',
        name: 'מחשבים מע״מ וסכום כולל וקובעים תנאים',
        text: 'השלימו את סכום הביניים, הוסיפו מע״מ לפי השיעור העדכני וקבעו את הסכום הכולל, תנאי התשלום ותוקף ההצעה.',
        url: `${templateCanonicalUrl.value}#price-quote-vat`,
      },
      {
        '@type': 'HowToStep',
        name: 'חותמים, מפיקים PDF ושולחים ללקוח',
        text: 'הוסיפו חתימה וחותמת דיגיטלית, הפיקו PDF מסודר ושלחו את ההצעה ללקוח בקישור או במייל - מוכנה לאישור.',
        url: `${templateCanonicalUrl.value}#price-quote-how-it-works`,
      },
    ],
  }
})

const priceQuoteItemListJsonLd = computed(() => {
  if (!isPriceQuoteTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי המדריך להצעת מחיר',
    numberOfItems: priceQuotePageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: priceQuotePageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
      description: section.description,
    })),
  }
})

const residentsMeetingServiceJsonLd = computed(() => {
  if (!isResidentsMeetingTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'Service',
    '@id': `${templateCanonicalUrl.value}#service`,
    name: 'פרוטוקול אסיפת דיירים דיגיטלי - Formy',
    serviceType: 'מילוי פרוטוקול אסיפת דיירים מקוון בעברית לוועד בית',
    provider: {
      '@type': 'Organization',
      name: 'Formy',
      url: 'https://formy.co.il',
    },
    areaServed: { '@type': 'Country', name: 'ישראל' },
    availableLanguage: [{ '@type': 'Language', name: 'עברית', alternateName: 'he-IL' }],
    audience: [
      { '@type': 'Audience', audienceType: 'ועדי בתים, יושבי ראש ומזכירי ועד' },
      { '@type': 'Audience', audienceType: 'מנהלי בניינים וחברות ניהול ואחזקה' },
      { '@type': 'Audience', audienceType: 'בעלי דירות ודיירים בבית משותף' },
      { '@type': 'Audience', audienceType: 'ועדי שכונות ומתחמי מגורים' },
    ],
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'ILS',
      availability: 'https://schema.org/InStock',
      url: templateCanonicalUrl.value,
    },
    termsOfService: 'https://formy.co.il/terms-conditions',
    hoursAvailable: {
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
      opens: '00:00',
      closes: '23:59',
    },
  }
})

const residentsMeetingDefinedTermSetJsonLd = computed(() => {
  if (!isResidentsMeetingTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  const baseId = `${templateCanonicalUrl.value}#residents-meeting-glossary`
  return {
    '@type': 'DefinedTermSet',
    '@id': baseId,
    name: 'מילון מונחים - אסיפת דיירים וועד בית',
    inLanguage: 'he-IL',
    hasDefinedTerm: [
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-asefat-dayarim`,
        name: 'אסיפת דיירים',
        description: 'השם המקובל לאסיפה הכללית של בעלי הדירות בבית משותף. הקול בה שייך לבעלי הדירות, ולכל דירה קול אחד (סעיף 13(ב) לתקנון המצוי).',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-protokol`,
        name: 'פרוטוקול אסיפה',
        description: 'הרישום של מהלך האסיפה: ההודעה, הנוכחים והמניין, סדר היום, ההחלטות ותוצאות ההצבעה. ממנו רושמים את ההחלטות בספר ההחלטות.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-vaad-bait`,
        name: 'ועד בית',
        description: 'השם המקובל לנציגות הבית המשותף, שמנהלת את ענייניו. לפי התקנון המצוי יש בה חבר אחד עד חמישה, והאסיפה הכללית הרגילה בוחרת אותה (סעיף 15).',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-minyan-chuki`,
        name: 'מניין חוקי',
        description: 'השתתפות של בעלי מחצית הדירות לפחות, בעצמם או על ידי באי-כוח, באסיפה שההודעה עליה נמסרה כדין. אם ההודעה קבעה שעה חלופית, האסיפה שנפתחת בה חוקית בכל מספר משתתפים (סעיף 8 לתקנון המצוי).',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-takanon-matzui`,
        name: 'התקנון המצוי',
        description: 'התקנון שבתוספת לחוק המקרקעין. הוא חל על בית משותף שלא נרשם לו תקנון, ובעניין שהתקנון הרשום לא מסדיר (סעיף 64 לחוק).',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-ba-koach`,
        name: 'בא-כוח וכתב מינוי',
        description: 'מי שבעל דירה מינה להשתתף ולהצביע בשמו באסיפה. הוא מביא לנציגות, סמוך לפתיחת האסיפה, כתב מינוי חתום בידי בעל הדירה (סעיף 14 לתקנון המצוי).',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-sefer-hachlatot`,
        name: 'ספר ההחלטות',
        description: 'הספר שבו נרשמות החלטות בעלי הדירות. החלטה שהתקבלה לפי התקנון ונרשמה בו מחייבת כל בעל דירה, גם מי שנעשה בעל דירה אחריה, והוא פתוח לעיון בכל עת סבירה (סעיף 71(א) לחוק המקרקעין).',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-asefa-shelo-min-haminyan`,
        name: 'אסיפה כללית שלא מן המניין',
        description: 'כל אסיפה כללית שאינה האסיפה הרגילה השנתית. הנציגות רשאית לכנס אותה בכל עת, וחייבת לכנס אותה אם דרשו זאת בעלי שליש מהדירות לפחות (סעיף 6 לתקנון המצוי).',
        inDefinedTermSet: baseId,
      },
    ],
  }
})

const form101ServiceJsonLd = computed(() => {
  if (!isForm101Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'Service',
    '@id': `${templateCanonicalUrl.value}#service`,
    name: 'הכוונה והורדת טופס 101 הרשמי - Formy',
    serviceType: 'מידע וקישור חינמי ל-PDF הרשמי של רשות המסים',
    description: 'Formy אינה מערכת מאושרת לטופס 101 אלקטרוני. למילוי מקוון פונים למסלול של המעסיק; קליטה רגילה ללא חתימה היא תהליך נפרד.',
    provider: {
      '@type': 'Organization',
      name: 'Formy',
      url: 'https://formy.co.il',
    },
    areaServed: { '@type': 'Country', name: 'ישראל' },
    availableLanguage: [{ '@type': 'Language', name: 'עברית', alternateName: 'he-IL' }],
    audience: [
      { '@type': 'Audience', audienceType: 'עובדים שכירים' },
      { '@type': 'Audience', audienceType: 'עובדים חדשים בתחילת עבודה' },
      { '@type': 'Audience', audienceType: 'מקבלי קצבת פנסיה וגמלאים' },
      { '@type': 'Audience', audienceType: 'מעסיקים, חשבות שכר ומנהלי משאבי אנוש' },
    ],
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'ILS',
      availability: 'https://schema.org/InStock',
      url: templateCanonicalUrl.value,
    },
    termsOfService: 'https://formy.co.il/terms-conditions',
    hoursAvailable: {
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
      opens: '00:00',
      closes: '23:59',
    },
  }
})

const form101GovernmentServiceJsonLd = computed(() => {
  if (!isForm101Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'GovernmentService',
    '@id': `${templateCanonicalUrl.value}#gov-service`,
    name: 'כרטיס עובד ובקשה להקלה ולתיאום מס - טופס 101',
    serviceType: 'הצהרת עובד למעסיק לצורך חישוב ניכוי מס, נקודות זיכוי והקלות מס',
    inLanguage: 'he-IL',
    provider: {
      '@type': 'GovernmentOrganization',
      name: 'רשות המסים בישראל',
      url: 'https://www.gov.il/he/departments/israel_tax_authority',
    },
    areaServed: { '@type': 'Country', name: 'ישראל' },
    audience: [
      { '@type': 'Audience', audienceType: 'עובדים שכירים ומקבלי קצבת פנסיה תושבי ישראל' },
    ],
    availableChannel: [
      {
        '@type': 'ServiceChannel',
        name: 'דף השירות של טופס 101 באתר gov.il',
        serviceUrl: 'https://www.gov.il/he/service/itc101',
      },
    ],
    termsOfService: 'https://www.gov.il/he/departments/israel_tax_authority',
    isRelatedTo: [
      { '@type': 'GovernmentService', name: 'תיאום מס' },
      { '@type': 'GovernmentService', name: 'אישור תיאום מס' },
    ],
  }
})

const form101ItemListJsonLd = computed(() => {
  if (!isForm101Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי מדריך טופס 101',
    numberOfItems: form101PageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: form101PageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: templateCanonicalUrl.value,
      description: section.description,
    })),
  }
})

const form101ArticleJsonLd = computed(() => {
  if (!isForm101Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'Article',
    '@id': `${templateCanonicalUrl.value}#article`,
    headline: 'טופס 101 - הורדת PDF רשמי והכוונה לעובדים ולמעסיקים',
    description: 'מתי מגישים טופס 101, מה ממלאים בכל חלק ומה מצרפים, נקודות זיכוי ותיאום מס, והורדת ה-PDF הרשמי של רשות המסים.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    datePublished: '2026-05-09',
    dateModified: templateContentDateModified.value || '2026-05-29',
    author: templateGuideAuthorJsonLd.value,
    publisher: {
      '@type': 'Organization',
      name: 'Formy',
      url: 'https://formy.co.il',
      logo: {
        '@type': 'ImageObject',
        url: 'https://formy.co.il/img/logo-square-color.png',
      },
    },
    about: [
      { '@type': 'Thing', name: 'טופס 101' },
      { '@type': 'Thing', name: 'כרטיס עובד' },
      { '@type': 'Thing', name: 'תיאום מס' },
      { '@type': 'Thing', name: 'נקודות זיכוי' },
    ],
    keywords: 'טופס 101, PDF רשמי, כרטיס עובד, הורדה חינם, הכנה לשנת מס',
    image: templateArticleImage.value || undefined,
    isAccessibleForFree: true,
  }
})

const form5329HowToJsonLd = computed(() => {
  if (!isForm5329Template.value || !templateCanonicalUrl.value) {
    return null
  }

  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-fill-form-5329`,
    // Rendered visibly as the steps box, so it must say only what the sourced
    // copy says (the itc5329 service page, updated 10.03.2026, and the form,
    // edition 8.2017, both read 2026-11-06).
    name: 'מילוי טופס 5329 והגשתו, בחמישה שלבים',
    description: 'מהרגע שמקבלים את הדרישה או מחליטים לפתוח תיק, ועד ההגשה. השאלון ב-Formy רק אוסף את הפרטים מהלקוח: את הטופס הרשמי ממלאים, חותמים ומגישים לרשות המסים בנפרד.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    supply: [
      { '@type': 'HowToSupply', name: 'טופס 5329, ה-PDF מעמוד השירות של רשות המסים (מעודכן ל-8.2017)' },
      { '@type': 'HowToSupply', name: 'מכתב הדרישה של פקיד השומה, אם קיבלתם' },
      { '@type': 'HowToSupply', name: 'טופס 4435 בחתימת שני בני הזוג, לבחירת בן-הזוג הרשום' },
      { '@type': 'HowToSupply', name: 'טופס 4440, למי שמסמן פרוד/ה' },
      { '@type': 'HowToSupply', name: 'צילום דרכון עדכני, לתושב/ת חוץ' },
      { '@type': 'HowToSupply', name: 'טופסי 106 ו-857 לשתי שנות המס האחרונות, לשכירים' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'בודקים שצריך להגיש',
        text: 'מגישים כשפקיד השומה דרש את הדו"ח, או כשפותחים תיק כעצמאי, כמעסיק עובדים או כמשכיר נכס. מי שקיבל מכתב בודק בו את המועד.',
        url: `${templateCanonicalUrl.value}#form-5329-who-needs`,
      },
      {
        '@type': 'HowToStep',
        name: 'מורידים את הטופס הרשמי',
        text: 'מורידים את קובץ ה-PDF מעמוד השירות של רשות המסים ומדפיסים את שני העמודים.',
        url: `${templateCanonicalUrl.value}#form-5329-pdf-download`,
      },
      {
        '@type': 'HowToStep',
        name: 'ממלאים את הסעיפים שנוגעים לכם',
        text: 'מסמנים בריבוע המתאים. תמיד ממלאים את הפרטים המזהים, גם של בן או בת הזוג אם יש, ומהשאר רק את מה שרלוונטי: עסק, ניכויים, מניות, שכיר, נדל"ן ורכב.',
        url: `${templateCanonicalUrl.value}#form-5329-what-is`,
      },
      {
        '@type': 'HowToStep',
        name: 'מצרפים את המסמכים',
        text: 'מצרפים רק את מה שנוגע לכם: 4435, 4440, צילום דרכון, ו-106 ו-857 לשתי שנות המס האחרונות.',
        url: `${templateCanonicalUrl.value}#form-5329-attachments`,
      },
      {
        '@type': 'HowToStep',
        name: 'חותמים ומגישים',
        text: 'חותמים על אימות חשבון הבנק ועל ההצהרה בטופס הרשמי, ומגישים במערכת פניות הציבור, דרך מייצג או בסניף. ההמשך הרשמי נפרד מ-Formy.',
        url: `${templateCanonicalUrl.value}#form-5329-tax-rep`,
      },
    ],
  }
})

const form5329ServiceJsonLd = computed(() => {
  if (!isForm5329Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'Service',
    '@id': `${templateCanonicalUrl.value}#service`,
    name: 'שאלון הכנה לטופס 5329 של Formy',
    serviceType: 'איסוף פרטים ומסמכים מהלקוח (צירוף מסמכים ממסלול לייט) לפני מילוי טופס 5329, עם אישור בהקלדת שם בלבד, בלי חתימה ובלי הגשה לרשות המסים',
    provider: {
      '@type': 'Organization',
      name: 'Formy',
      url: 'https://formy.co.il',
    },
    areaServed: { '@type': 'Country', name: 'ישראל' },
    availableLanguage: [{ '@type': 'Language', name: 'עברית', alternateName: 'he-IL' }],
    audience: [
      { '@type': 'Audience', audienceType: 'מייצגים: רואי חשבון, עורכי דין ויועצי מס' },
      { '@type': 'Audience', audienceType: 'מי שפקיד השומה דרש מהם את טופס 5329' },
      { '@type': 'Audience', audienceType: 'פותחי תיק במס הכנסה: עצמאים, מעסיקי עובדים ומשכירי נכס' },
    ],
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'ILS',
      availability: 'https://schema.org/InStock',
      url: templateCanonicalUrl.value,
    },
    termsOfService: 'https://formy.co.il/terms-conditions',
    hoursAvailable: {
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
      opens: '00:00',
      closes: '23:59',
    },
  }
})

const form5329GovernmentServiceJsonLd = computed(() => {
  if (!isForm5329Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'GovernmentService',
    '@id': `${templateCanonicalUrl.value}#gov-service`,
    name: 'דו"ח פרטים אישיים והצהרה על מקורות הכנסה (טופס 5329)',
    serviceType: 'דו"ח פרטים אישיים ומקורות הכנסה לרשות המסים: למי שפקיד השומה דרש מהם, ולפתיחת תיק עצמאי או תיק ניכויים',
    inLanguage: 'he-IL',
    provider: {
      '@type': 'GovernmentOrganization',
      name: 'רשות המסים בישראל',
      url: 'https://www.gov.il/he/departments/israel_tax_authority',
    },
    areaServed: { '@type': 'Country', name: 'ישראל' },
    audience: [
      { '@type': 'Audience', audienceType: 'מי שפקיד השומה דרש מהם את הדו"ח' },
      { '@type': 'Audience', audienceType: 'אזרחים ותושבים שפותחים תיק כעצמאים, כמעסיקים או כמשכירי נכס' },
    ],
    availableChannel: [
      {
        '@type': 'ServiceChannel',
        name: 'דף השירות של טופס 5329 באתר gov.il',
        serviceUrl: 'https://www.gov.il/he/service/itc5329',
      },
    ],
    termsOfService: 'https://www.gov.il/he/departments/israel_tax_authority',
    isRelatedTo: [
      {
        '@type': 'GovernmentService',
        name: 'פרטים על הכנסות ונכסים מחוץ לארץ (טופס 5329ב)',
        url: 'https://www.gov.il/he/service/itc5329b',
      },
    ],
  }
})

const form5329ItemListJsonLd = computed(() => {
  if (!isForm5329Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי העמוד על טופס 5329',
    numberOfItems: form5329PageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: form5329PageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
      description: section.description,
    })),
  }
})

const form5329ArticleJsonLd = computed(() => {
  if (!isForm5329Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'Article',
    '@id': `${templateCanonicalUrl.value}#article`,
    headline: 'טופס 5329: דו"ח פרטים אישיים והצהרה על מקורות הכנסה, ושאלון הכנה',
    description: 'טופס 5329 של רשות המסים: מי מגיש, מה יש בכל סעיף, מה מצרפים, תוך כמה זמן מחזירים ומה קורה אם לא, איך מגישים, במה הוא שונה מטופס 5329ב, ושאלון ההכנה של Formy.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    datePublished: '2026-05-29',
    dateModified: templateContentDateModified.value || '2026-05-29',
    author: templateGuideAuthorJsonLd.value,
    publisher: {
      '@type': 'Organization',
      name: 'Formy',
      url: 'https://formy.co.il',
      logo: {
        '@type': 'ImageObject',
        url: 'https://formy.co.il/img/logo-square-color.png',
      },
    },
    about: [
      { '@type': 'Thing', name: 'טופס 5329' },
      { '@type': 'Thing', name: 'דוח פרטים אישיים' },
      { '@type': 'Thing', name: 'סעיף 135 לפקודת מס הכנסה' },
      { '@type': 'Thing', name: 'דיווח לרשות המסים' },
    ],
    keywords: form5329SeoKeywords.slice(0, 15).join(', '),
    image: templateArticleImage.value || undefined,
    isAccessibleForFree: true,
  }
})

const form250HowToJsonLd = computed(() => {
  if (!isForm250Template.value || !templateCanonicalUrl.value) {
    return null
  }

  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-fill-form-250`,
    // Rendered visibly as the steps box, so it must say only what the sourced
    // copy says: the T250 form, edition 07.2026, and its btl.gov.il page (read
    // again 2026-11-12), the T211 form, edition 11.2026, and section 3 of the
    // 1945 accidents ordinance (read 2026-11-06).
    name: 'מסירת טופס בל/250 לעובד שנפגע בעבודה, בארבעה שלבים',
    description: 'המעסיק ממלא את הטופס הרשמי, חותם עליו ומוסר אותו לעובד, שמציג אותו בקופת החולים. אחר כך המעסיק מודיע על התאונה כשהחוק מחייב, וממלא את החלק שלו בתביעה בטופס בל/211.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    supply: [
      { '@type': 'HowToSupply', name: 'טופס בל/250, ה-PDF של הביטוח הלאומי (מהדורת 07.2026)' },
      { '@type': 'HowToSupply', name: 'פרטי המעסיק' },
      { '@type': 'HowToSupply', name: 'פרטי העובד שנפגע' },
      { '@type': 'HowToSupply', name: 'פרטי התאונה' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'ממלאים את חלקים 1 עד 3',
        text: 'המעסיק או מי שהוא מינה ממלא את פרטי המעסיק, את פרטי העובד ואת פרטי התאונה, ומקפיד במיוחד על מספר הזהות, מספר תיק המעסיק, תאריך התאונה ושעתה ושם קופת החולים. העובד מאשר בחתימתו את פרטי התאונה.',
        url: `${templateCanonicalUrl.value}#form-250-how-to-fill`,
      },
      {
        '@type': 'HowToStep',
        name: 'חותמים על הצהרת המעסיק',
        text: 'המעסיק או בא כוחו המוסמך חותם בחלק 4, בחתימה וחותמת, עם שם החותם, תפקידו והתאריך. יש בו גם מקום להסתייגות של המעסיק בעניין הפגיעה.',
        url: `${templateCanonicalUrl.value}#form-250-who-fills`,
      },
      {
        '@type': 'HowToStep',
        name: 'מוסרים את הטופס לעובד',
        text: 'העובד מציג את הטופס בקופת החולים שבה הוא חבר. עזרה ראשונה הוא יכול לקבל גם במגן דוד אדום, בבית חולים או במרפאה לרפואה דחופה קרובים, אבל המשך הטיפול ניתן בקופה בלבד.',
        url: `${templateCanonicalUrl.value}#form-250-where-to-bring`,
      },
      {
        '@type': 'HowToStep',
        name: 'מודיעים על התאונה וממלאים את החלק של המעסיק בתביעה',
        text: 'כשהתאונה גרמה למותו של העובד או מנעה ממנו יותר משלושה ימים להשתכר שכר מלא, המעסיק שולח מיד הודעה בכתב למפקח העבודה האזורי. כשהעובד מגיש תביעה לדמי פגיעה בטופס בל/211, המעסיק ממלא בה את סעיפים 1 עד 5 וחותם.',
        url: `${templateCanonicalUrl.value}#form-250-employer-responsibility`,
      },
    ],
  }
})

const form250ServiceJsonLd = computed(() => {
  if (!isForm250Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'Service',
    '@id': `${templateCanonicalUrl.value}#service`,
    name: 'תבנית Formy לדוח אירוע פגיעה בעבודה',
    serviceType: 'דוח אירוע פנימי בעברית שהמעסיק ממלא לפני מילוי טופס בל/250 הרשמי',
    provider: {
      '@type': 'Organization',
      name: 'Formy',
      url: 'https://formy.co.il',
    },
    areaServed: { '@type': 'Country', name: 'ישראל' },
    availableLanguage: [{ '@type': 'Language', name: 'עברית', alternateName: 'he-IL' }],
    audience: [
      { '@type': 'Audience', audienceType: 'מעסיקים של עובדים שכירים שנפגעו בתאונת עבודה' },
      { '@type': 'Audience', audienceType: 'מנהלי משאבי אנוש, ממוני בטיחות וחשבות שכר' },
    ],
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'ILS',
      availability: 'https://schema.org/InStock',
      url: templateCanonicalUrl.value,
    },
    termsOfService: 'https://formy.co.il/terms-conditions',
    hoursAvailable: {
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
      opens: '00:00',
      closes: '23:59',
    },
  }
})

const form250GovernmentServiceJsonLd = computed(() => {
  if (!isForm250Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'GovernmentService',
    '@id': `${templateCanonicalUrl.value}#gov-service`,
    name: 'מתן טיפול רפואי לנפגע בעבודה (טופס בל/250)',
    serviceType: 'הפניית עובד שכיר שנפגע בתאונת עבודה לטיפול רפואי בקופת החולים',
    inLanguage: 'he-IL',
    provider: {
      '@type': 'GovernmentOrganization',
      name: 'הביטוח הלאומי',
      alternateName: 'המוסד לביטוח לאומי',
      url: 'https://www.gov.il/he/departments/national_insurance_institute_of_israel',
    },
    areaServed: { '@type': 'Country', name: 'ישראל' },
    audience: [
      { '@type': 'Audience', audienceType: 'עובדים שכירים שנפגעו בתאונת עבודה ומעסיקיהם' },
    ],
    availableChannel: [
      {
        '@type': 'ServiceChannel',
        name: 'דף הטופס בל/250 באתר הביטוח הלאומי',
        serviceUrl: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/Work_Disability_and_Dependants_forms/Pages/matanTipul.aspx',
      },
    ],
    termsOfService: 'https://www.gov.il/he/departments/national_insurance_institute_of_israel',
    isRelatedTo: [
      { '@type': 'GovernmentService', name: 'תביעה לתשלום דמי פגיעה והודעה על פגיעה בעבודה (טופס בל/211)' },
      { '@type': 'GovernmentService', name: 'בקשה למתן טיפול רפואי לנפגע עבודה, עצמאי (טופס בל/283)' },
    ],
  }
})

const form250ItemListJsonLd = computed(() => {
  if (!isForm250Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי העמוד על טופס בל/250',
    numberOfItems: form250PageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: form250PageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
      description: section.description,
    })),
  }
})

const form250ArticleJsonLd = computed(() => {
  if (!isForm250Template.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'Article',
    '@id': `${templateCanonicalUrl.value}#article`,
    headline: 'טופס 250 (בל/250): הפניה לטיפול רפואי לנפגע עבודה',
    description: 'טופס בל/250 של הביטוח הלאומי: מי ממלא וחותם, מה יש בארבעת חלקיו, איפה העובד מציג אותו, מה זה טופס 284, באיזה טופס משתמש עצמאי (283), מה עוד המעסיק חייב לעשות ומה זה עולה לו, ומה התבנית ב-Formy אוספת לפני המילוי.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    datePublished: '2026-05-29',
    dateModified: templateContentDateModified.value || '2026-05-29',
    author: templateGuideAuthorJsonLd.value,
    publisher: {
      '@type': 'Organization',
      name: 'Formy',
      url: 'https://formy.co.il',
      logo: {
        '@type': 'ImageObject',
        url: 'https://formy.co.il/img/logo-square-color.png',
      },
    },
    about: [
      { '@type': 'Thing', name: 'טופס בל/250' },
      { '@type': 'Thing', name: 'תאונת עבודה' },
      { '@type': 'Thing', name: 'הביטוח הלאומי', alternateName: 'המוסד לביטוח לאומי' },
      { '@type': 'Thing', name: 'טיפול רפואי לנפגע בעבודה' },
    ],
    keywords: form250SeoKeywords.slice(0, 15).join(', '),
    image: templateArticleImage.value || undefined,
    isAccessibleForFree: true,
  }
})

const employmentAgreementHowToJsonLd = computed(() => {
  if (!isEmploymentAgreementTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-create-employment-agreement`,
    name: 'איך מכינים הסכם עבודה אישי ומחתימים עליו את העובד ואת המעסיק',
    description: 'בודקים מה חוק הודעה לעובד דורש לפרט ועד מתי, ממלאים את השדות בתבנית, העובד חותם בטופס ומוריד PDF, והמעסיק חותם בסבב חתימות.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT10M',
    supply: [
      { '@type': 'HowToSupply', name: 'פרטי המעסיק והעובד: שם, מספר ח.פ. או תעודת זהות, וכתובת' },
      { '@type': 'HowToSupply', name: 'התפקיד, מועד תחילת העבודה, תקופת ההעסקה והממונה הישיר' },
      { '@type': 'HowToSupply', name: 'השכר ומועד התשלום, שעות העבודה, יום המנוחה, וההפרשות לפנסיה עם הגופים שמקבלים אותן' },
      { '@type': 'HowToSupply', name: 'כתובת המייל של מי שחותם בשם המעסיק' },
    ],
    tool: [
      { '@type': 'HowToTool', name: 'תבנית הסכם עבודה אישי דיגיטלית בעברית של Formy' },
      { '@type': 'HowToTool', name: 'חתימה אלקטרונית בטופס, וסבב חתימות לחתימת המעסיק' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'בודקים את המועדים',
        text: 'הודעה בכתב על תנאי העבודה נמסרת לעובד עד 30 ימים מהיום שהתחיל לעבוד, ולנער עד 7 ימים. הסכם עבודה בכתב שכולל את כל העניינים שסעיף 2 לחוק הודעה לעובד מונה, ונמסר במועדים האלה, ממלא את החובה.',
        url: `${templateCanonicalUrl.value}#employment-agreement-when-to-use`,
      },
      {
        '@type': 'HowToStep',
        name: 'ממלאים את מה שהחוק דורש לפרט',
        text: 'ממלאים את השדות לכל עניין שסעיף 2(א) לחוק מונה: זהות המעסיק והעובד, תאריך תחילת העבודה ותקופת ההעסקה, עיקרי התפקיד, הממונה הישיר, השכר ומועדי תשלומו, אורך יום או שבוע העבודה הרגיל, יום המנוחה השבועי, והתשלומים לתנאים סוציאליים עם הגופים שמקבלים אותם. כשחל הסכם קיבוצי, או כשמעסיקים דרך קבלן, מפרטים עניינים נוספים.',
        url: `${templateCanonicalUrl.value}#employment-agreement-mandatory-clauses`,
      },
      {
        '@type': 'HowToStep',
        name: 'העובד חותם',
        text: 'שולחים לעובד קישור לטופס, אפשר עם התנאים ממולאים מראש. העובד ממלא את פרטיו, חותם בעמוד האחרון ולוחץ "שמירת ההסכם", ומוריד את ההסכם החתום כקובץ PDF מעמוד התודה.',
        url: `${templateCanonicalUrl.value}#employment-agreement-signing`,
      },
      {
        '@type': 'HowToStep',
        name: 'המעסיק חותם',
        text: 'בעותק של התבנית מפעילים סבב חתימות עם שלב "חתימה" לכתובת המייל של מי שחותם בשם המעסיק. אחרי שהעובד שולח, Formy שולחת לחותם קישור אישי שתקף 14 ימים. שלב "עותק בלבד" לשדה "אימייל" שולח לעובד, אחרי חתימת המעסיק, קישור לצפייה במסמך.',
        url: `${templateCanonicalUrl.value}#employment-agreement-signing`,
      },
    ],
  }
})

const employmentAgreementServiceJsonLd = computed(() => {
  if (!isEmploymentAgreementTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'Service',
    '@id': `${templateCanonicalUrl.value}#service`,
    name: 'הסכם עבודה אישי דיגיטלי - Formy',
    serviceType: 'יצירת הסכם עבודה אישי מקוון בעברית עם חתימה דיגיטלית',
    provider: {
      '@type': 'Organization',
      name: 'Formy',
      url: 'https://formy.co.il',
    },
    areaServed: { '@type': 'Country', name: 'ישראל' },
    availableLanguage: [{ '@type': 'Language', name: 'עברית', alternateName: 'he-IL' }],
    audience: [
      { '@type': 'Audience', audienceType: 'מעסיקים ובעלי עסקים' },
      { '@type': 'Audience', audienceType: 'מנהלי משאבי אנוש' },
    ],
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'ILS',
      availability: 'https://schema.org/InStock',
      url: templateCanonicalUrl.value,
    },
    termsOfService: 'https://formy.co.il/terms-conditions',
    hoursAvailable: {
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
      opens: '00:00',
      closes: '23:59',
    },
  }
})

const employmentAgreementItemListJsonLd = computed(() => {
  if (!isEmploymentAgreementTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי מדריך הסכם עבודה אישי',
    numberOfItems: employmentAgreementPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: employmentAgreementPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
      description: section.description,
    })),
  }
})

const employmentAgreementDefinedTermSetJsonLd = computed(() => {
  if (!isEmploymentAgreementTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  const baseId = `${templateCanonicalUrl.value}#employment-agreement-glossary`
  return {
    '@type': 'DefinedTermSet',
    '@id': baseId,
    name: 'מילון מונחים - הסכם עבודה אישי',
    inLanguage: 'he-IL',
    hasDefinedTerm: [
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-personal-agreement`,
        name: 'הסכם עבודה אישי',
        description: 'הסכם בין מעסיק לעובד אחד על תנאי העבודה שלו, שנקרא גם חוזה עבודה או חוזה העסקה. המילה "אישי" מבדילה אותו מהסכם קיבוצי, שארגון עובדים הוא צד לו.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-employee-notice-law`,
        name: 'חוק הודעה לעובד',
        description: 'חוק הודעה לעובד ולמועמד לעבודה (תנאי עבודה והליכי מיון וקבלה לעבודה), התשס"ב-2002. מחייב את המעסיק למסור לעובד הודעה בכתב על תנאי העבודה עד 30 ימים מהיום שהתחיל לעבוד, ולנער עד 7 ימים (סעיף 1), ולפרט בה את העניינים שבסעיף 2.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-change-notice`,
        name: 'הודעה על שינוי בתנאי העבודה',
        description: 'כשתנאי שפורט בהודעה לעובד משתנה, המעסיק מודיע לעובד בתוך 30 ימים מהיום שנודע לו על השינוי, ולנער בתוך 7 ימים. אין צורך בהודעה על שינוי שנובע משינוי בדין, על עדכון של תשלומי השכר מכוח דין או הסכם, ועל שינוי שמופיע בתלוש השכר (סעיף 3 לחוק הודעה לעובד).',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-extension-order`,
        name: 'צו הרחבה',
        description: 'צו שמחיל הוראות של הסכם קיבוצי גם על עובדים ומעסיקים שלא היו צד לו. צו ההרחבה בדבר הגדלת ההפרשות לביטוח פנסיוני במשק, משנת 2016, למשל, מחיל את שיעורי ההפרשות לפנסיה על כל העובדים והמעסיקים בישראל.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-collective-agreement`,
        name: 'הסכם קיבוצי',
        description: 'הסכם שארגון עובדים צד לו ושמסדיר תנאי עבודה. כשהמעסיק, או ארגון מעסיקים שהוא חבר בו, צד להסכם קיבוצי שמסדיר את תנאי העבודה של העובד, ההודעה לעובד מפרטת את שם ארגון העובדים ואת המען לפנייה אליו (סעיף 2(א)(9) לחוק הודעה לעובד).',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-social-conditions`,
        name: 'תנאים סוציאליים',
        description: 'תשלומים של המעסיק ושל העובד מעבר לשכר, כמו הפרשות לפנסיה ולקרן השתלמות. ההודעה לעובד מפרטת את סוגי התשלומים ואת הגופים שהמעסיק מעביר אליהם אותם בפועל (סעיף 2(א)(8) לחוק הודעה לעובד).',
        inDefinedTermSet: baseId,
      },
    ],
  }
})

const employmentAgreementArticleJsonLd = computed(() => {
  if (!isEmploymentAgreementTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'Article',
    '@id': `${templateCanonicalUrl.value}#article`,
    headline: 'הסכם עבודה אישי: מה החוק דורש לפרט, ואיך העובד והמעסיק חותמים',
    description: 'מה חוק הודעה לעובד דורש לפרט ועד מתי, איפה כל עניין נמצא בתבנית, שכר, שעות נוספות ופנסיה עם קישור למקורות, ואיך העובד חותם בטופס והמעסיק בסבב חתימות.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    datePublished: '2026-06-03',
    dateModified: templateContentDateModified.value || '2026-06-03',
    author: templateGuideAuthorJsonLd.value,
    publisher: {
      '@type': 'Organization',
      name: 'Formy',
      url: 'https://formy.co.il',
      logo: {
        '@type': 'ImageObject',
        url: 'https://formy.co.il/img/logo-square-color.png',
      },
    },
    about: [
      { '@type': 'Thing', name: 'הסכם עבודה אישי' },
      { '@type': 'Thing', name: 'חוזה העסקה' },
      { '@type': 'Thing', name: 'חוק הודעה לעובד ולמועמד לעבודה' },
      { '@type': 'Thing', name: 'תנאי העסקה וזכויות עובד' },
    ],
    keywords: employmentAgreementSeoKeywords.slice(0, 15).join(', '),
    image: templateArticleImage.value || undefined,
    isAccessibleForFree: true,
  }
})

const terminationLetterHowToJsonLd = computed(() => {
  if (!isTerminationLetterTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-write-termination-letter`,
    name: 'איך לכתוב מכתב סיום העסקה',
    description: 'ארבעה שלבים למעסיק: בדיקת תקופה מוגנת והודעה מוקדמת; מילוי הפרטים, המועדים וסוג הסיום; גמר חשבון; וחתימה ומסירה של המכתב כקובץ PDF.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    supply: [
      { '@type': 'HowToSupply', name: 'פרטי המעסיק והעובד: שם מלא, מספר תעודת זהות ותפקיד' },
      { '@type': 'HowToSupply', name: 'תאריך תחילת העבודה, תאריך מתן ההודעה ותאריך סיום העבודה' },
      { '@type': 'HowToSupply', name: 'סוג הסיום: פיטורים, סיום בהסכמה או אי-חידוש חוזה' },
      { '@type': 'HowToSupply', name: 'ימי ההודעה המוקדמת, ואם התקיים שימוע' },
    ],
    tool: [
      { '@type': 'HowToTool', name: 'תבנית מכתב סיום העסקה של Formy' },
      { '@type': 'HowToTool', name: 'חתימה על המסך' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'בדיקת תקופה מוגנת והודעה מוקדמת',
        text: 'בודקים אם העובד או העובדת נמצאים בתקופה שבה אסור לפטר או מותר לפטר רק בהיתר, וכמה ימי הודעה מוקדמת מגיעים לפי הוותק וסוג השכר.',
        url: `${templateCanonicalUrl.value}#termination-letter-protected-periods`,
      },
      {
        '@type': 'HowToStep',
        name: 'מילוי פרטים, מועדים וסוג הסיום',
        text: 'ממלאים את פרטי הצדדים, התפקיד ותאריך תחילת העבודה, את סוג הסיום, את היום שבו ההודעה ניתנת ואת היום שבו הפיטורים נכנסים לתוקף.',
        url: `${templateCanonicalUrl.value}#termination-letter-what-to-include`,
      },
      {
        '@type': 'HowToStep',
        name: 'הודעה מוקדמת וגמר חשבון',
        text: 'מציינים אם העובד ממשיך לעבוד בתקופת ההודעה או שהמעסיק מוותר על עבודתו ומשלם במקומה, ובודקים את רכיבי גמר החשבון ואת מועדי התשלום.',
        url: `${templateCanonicalUrl.value}#termination-letter-final-settlement`,
      },
      {
        '@type': 'HowToStep',
        name: 'חתימה, מסירה ושמירה',
        text: 'מורשה החתימה חותם על המסך, המכתב החתום יורד כקובץ PDF, ומוסרים עותק לעובד ושומרים עותק בתיק העובד.',
        url: `${templateCanonicalUrl.value}#termination-letter-why-formy`,
      },
    ],
  }
})

const terminationLetterServiceJsonLd = computed(() => {
  if (!isTerminationLetterTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'Service',
    '@id': `${templateCanonicalUrl.value}#service`,
    name: 'מכתב סיום העסקה דיגיטלי - Formy',
    serviceType: 'יצירת מכתב סיום העסקה מקוון בעברית עם חתימה אלקטרונית',
    provider: {
      '@type': 'Organization',
      name: 'Formy',
      url: 'https://formy.co.il',
    },
    areaServed: { '@type': 'Country', name: 'ישראל' },
    availableLanguage: [{ '@type': 'Language', name: 'עברית', alternateName: 'he-IL' }],
    audience: [
      { '@type': 'Audience', audienceType: 'מעסיקים, בעלי עסקים קטנים ומנהלי משאבי אנוש' },
      { '@type': 'Audience', audienceType: 'חשבות שכר ומשרדי רואי חשבון ועורכי דין' },
    ],
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'ILS',
      availability: 'https://schema.org/InStock',
      url: templateCanonicalUrl.value,
    },
    termsOfService: 'https://formy.co.il/terms-conditions',
    hoursAvailable: {
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
      opens: '00:00',
      closes: '23:59',
    },
  }
})

const terminationLetterItemListJsonLd = computed(() => {
  if (!isTerminationLetterTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי מדריך מכתב סיום העסקה',
    numberOfItems: terminationLetterPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: terminationLetterPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
      description: section.description,
    })),
  }
})

const terminationLetterDefinedTermSetJsonLd = computed(() => {
  if (!isTerminationLetterTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  const baseId = `${templateCanonicalUrl.value}#termination-letter-glossary`
  return {
    '@type': 'DefinedTermSet',
    '@id': baseId,
    name: 'מילון מונחים - מכתב סיום העסקה',
    inLanguage: 'he-IL',
    hasDefinedTerm: [
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-termination-letter`,
        name: 'מכתב סיום העסקה',
        description: 'הודעה בכתב מהמעסיק על סיום יחסי העבודה. בהודעת פיטורים מציינים את היום שבו היא ניתנת ואת היום שבו הפיטורים נכנסים לתוקף (סעיף 2(ג) לחוק הודעה מוקדמת לפיטורים ולהתפטרות).',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-prior-notice`,
        name: 'הודעה מוקדמת',
        description: 'הזמן שבין מסירת הודעת הפיטורים לבין כניסתם לתוקף. משכו נקבע בסעיפים 3 ו-4 לחוק הודעה מוקדמת לפיטורים ולהתפטרות, לפי הוותק ולפי סוג השכר.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-pay-in-lieu`,
        name: 'חלף הודעה מוקדמת',
        description: 'כשהמעסיק מודיע בהודעה המוקדמת שהוא מוותר על נוכחות העובד ועל עבודתו בפועל בתקופת ההודעה, כולה או מקצתה, הוא משלם לעובד פיצוי בסכום השווה לשכרו הרגיל בעד התקופה שעליה ויתר (סעיף 6(א) לחוק הודעה מוקדמת).',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-hearing`,
        name: 'שימוע לפני פיטורים',
        description: 'שיחה שבה העובד או העובדת משמיעים את עמדתם לפני ההחלטה על פיטורים. בתבנית מציינים אם התקיים שימוע.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-protected-period`,
        name: 'תקופה מוגנת',
        description: 'תקופה שבה החוק אוסר לפטר או מתיר לפטר רק בהיתר, למשל בהריון ובתקופת לידה והורות (סעיף 9 לחוק עבודת נשים) או בשירות מילואים (סעיף 41א לחוק החיילים המשוחררים (החזרה לעבודה)).',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-severance`,
        name: 'פיצויי פיטורים',
        description: 'תשלום למי שעבד שנה אחת ברציפות אצל מעסיק אחד או במקום עבודה אחד ופוטר (סעיף 1(א) לחוק פיצויי פיטורים). לעובד במשכורת: שכר חודש לכל שנת עבודה (סעיף 12(א)); לעובד בשכר: שכר חודש לכל שנת עבודה מ-1 באוגוסט 1983 ואילך (תקנות פיצויי פיטורים (שיעורי פיצויי פיטורים לעובד בשכר)). חלק של שנה שלאחר שנת עבודה מזכה בפיצויים יחסיים.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-form-161`,
        name: 'טופס 161',
        description: 'הודעה על פרישה מעבודה: טופס של רשות המסים שהמעסיק מנפיק בסיום העסקה, ושקשור למס על פיצויי הפיטורים. הסבר במדריך של Formy על טופס 161.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-final-settlement`,
        name: 'גמר חשבון',
        description: 'התשלום האחרון לעובד בסיום העבודה. מה שנכלל בו תלוי בעובד, בחוזה ובהסכמים שחלים עליו.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-employment-period-confirmation`,
        name: 'אישור על תקופת העבודה',
        description: 'אישור בכתב על תחילת יחסי העבודה ועל סיומם, שהמעסיק חייב לתת בסיום העבודה (סעיף 8 לחוק הודעה מוקדמת). נקרא גם אישור עזיבת עבודה.',
        inDefinedTermSet: baseId,
      },
    ],
  }
})

const terminationLetterArticleJsonLd = computed(() => {
  if (!isTerminationLetterTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'Article',
    '@id': `${templateCanonicalUrl.value}#article`,
    headline: 'מכתב סיום העסקה: נוסח לדוגמה, הודעה מוקדמת ותבנית בעברית',
    description: 'מה כותבים במכתב סיום העסקה, נוסח לדוגמה, הודעה מוקדמת לפי החוק, תקופות שבהן אסור לפטר, פיצויי פיטורים, גמר חשבון ואישור על תקופת העבודה, עם קישורים לסעיפי החוק.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    datePublished: '2026-06-10',
    dateModified: templateContentDateModified.value || '2026-06-29',
    author: templateGuideAuthorJsonLd.value,
    publisher: {
      '@type': 'Organization',
      name: 'Formy',
      url: 'https://formy.co.il',
      logo: {
        '@type': 'ImageObject',
        url: 'https://formy.co.il/img/logo-square-color.png',
      },
    },
    about: [
      { '@type': 'Thing', name: 'מכתב סיום העסקה' },
      { '@type': 'Thing', name: 'מכתב פיטורים' },
      { '@type': 'Thing', name: 'הודעה מוקדמת לפיטורים' },
      { '@type': 'Thing', name: 'פיצויי פיטורים וגמר חשבון' },
    ],
    keywords: 'מכתב סיום העסקה, מכתב פיטורים, נוסח מכתב פיטורים, מכתב פיטורים לדוגמה, הודעה על סיום העסקה, גמר חשבון, פיצויי פיטורים, טופס 161, הודעה מוקדמת, שימוע לפני פיטורים',
    image: templateArticleImage.value || undefined,
    isAccessibleForFree: true,
  }
})

const employeeOnboardingHowToJsonLd = computed(() => {
  if (!isEmployeeOnboardingTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-create-employee-onboarding-form`,
    name: 'איך לבנות טופס קליטת עובד חדש מקוון',
    description: 'מדריך למעסיקים להכנת טופס קליטה ללא חתימה: בחירת פרטים נחוצים, קביעת גישה ושמירה, הפרדת מסמכים ובדיקת הגשות נפרדות לשני עובדים.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    supply: [
      { '@type': 'HowToSupply', name: 'מטרה מוגדרת ורשימת פרטי קשר ותפקיד נחוצים בלבד' },
      { '@type': 'HowToSupply', name: 'מדיניות גישה, שמירה ומחיקה שאושרה בארגון' },
      { '@type': 'HowToSupply', name: 'פרטים פיקטיביים של שני עובדים לבדיקת הגשות נפרדות' },
    ],
    tool: [
      { '@type': 'HowToTool', name: 'תבנית טופס קליטת עובד דיגיטלית בעברית של Formy' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'בחירת השדות לטופס הקליטה',
        text: 'העתיקו את התבנית לחשבון והשאירו רק שדות נחוצים למטרה שהוגדרה, למשל שם, דרך ליצירת קשר, תפקיד ותאריך התחלה. השאירו את איסוף הפרטים ללא חתימה.',
        url: `${templateCanonicalUrl.value}#onboarding-fields`,
      },
      {
        '@type': 'HowToStep',
        name: 'קביעת גישה ומדיניות שמירה',
        text: 'הסבירו לעובד את מטרת האיסוף, מי יקבל גישה ומה מדיניות השמירה והמחיקה. בדקו גם חברות בסביבת העבודה, נמעני התראות וייצוא קבצים.',
        url: `${templateCanonicalUrl.value}#onboarding-checklist`,
      },
      {
        '@type': 'HowToStep',
        name: 'הכנת מסמכים נפרדים לפי הצורך',
        text: 'הכינו אישור מדיניות או הסכם שנבדק מקצועית בנפרד ורק אם נדרש. Formy אינה מערכת 101 מאושרת; השתמשו ב-PDF הרשמי החינמי או במסלול שמספק המעסיק.',
        url: `${templateCanonicalUrl.value}#onboarding-bundle`,
      },
      {
        '@type': 'HowToStep',
        name: 'פרסום ובדיקת שני עובדים נפרדים',
        text: 'פרסמו את הטופס ובדקו מילוי חדש לכל עובד פיקטיבי, לא קישור עריכה של הגשה קודמת. ודאו שההגשות וכל PDF מכילים רק את פרטי העובד המתאים.',
        url: `${templateCanonicalUrl.value}#onboarding-checklist`,
      },
    ],
  }
})

const employeeOnboardingItemListJsonLd = computed(() => {
  if (!isEmployeeOnboardingTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי מדריך טופס קליטת עובד חדש',
    numberOfItems: employeeOnboardingPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: employeeOnboardingPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
      description: section.description,
    })),
  }
})

const rentalAgreementHowToJsonLd = computed(() => {
  if (!isRentalAgreementTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'HowTo',
    '@id': `${templateCanonicalUrl.value}#how-to-create-rental-agreement`,
    name: 'איך ליצור חוזה שכירות דיגיטלי בעברית',
    description: 'מדריך ליצירת חוזה שכירות מסודר: מילוי פרטי הצדדים והנכס, קביעת התקופה ודמי השכירות, הגדרת פיקדון ובטוחות, וחתימה דיגיטלית של שני הצדדים.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    totalTime: 'PT10M',
    supply: [
      { '@type': 'HowToSupply', name: 'פרטי המשכיר והשוכר (שם מלא, מספר זהות, כתובת וטלפון)' },
      { '@type': 'HowToSupply', name: 'תיאור הנכס וכתובתו המדויקת' },
      { '@type': 'HowToSupply', name: 'תקופת השכירות, דמי השכירות ומועד התשלום' },
      { '@type': 'HowToSupply', name: 'פרטי הפיקדון, הבטוחות והתשלומים הנלווים' },
    ],
    tool: [
      { '@type': 'HowToTool', name: 'תבנית חוזה שכירות דיגיטלית בעברית של Formy' },
      { '@type': 'HowToTool', name: 'חתימה אלקטרונית של המשכיר והשוכר' },
    ],
    step: [
      {
        '@type': 'HowToStep',
        name: 'מילוי פרטי הצדדים והנכס',
        text: 'מלאו את זהות המשכיר והשוכר, את כתובת הנכס ותיאורו, ואת מטרת השכירות - מגורים או מסחר. עברו על צ׳ק-ליסט הסעיפים כדי לוודא שלא נשמט פרט מהותי.',
        url: `${templateCanonicalUrl.value}#rental-agreement-checklist`,
      },
      {
        '@type': 'HowToStep',
        name: 'הגדרת תקופה, דמי שכירות, פיקדון ובטוחות',
        text: 'קבעו את תקופת השכירות ומועדי התשלום, את גובה דמי השכירות, ואת הפיקדון והבטוחות (שטר חוב, ערבות בנקאית, ערב או פיקדון כספי) ותנאי המימוש וההחזרה.',
        url: `${templateCanonicalUrl.value}#rental-agreement-deposit`,
      },
      {
        '@type': 'HowToStep',
        name: 'התאמה לסוג השכירות ולהארכה',
        text: 'התאימו את התנאים לשכירות למגורים או מסחרית, וכתבו בתנאים המיוחדים אם יש אופציית הארכה ובאילו תנאים. אופציית הארכה של המשכיר תקפה רק אם תנאי ההארכה נקבעו בחוזה מראש. להארכת חוזה קיים יש תבנית נפרדת של נספח הארכה.',
        url: `${templateCanonicalUrl.value}#rental-agreement-commercial`,
      },
      {
        '@type': 'HowToStep',
        name: 'בדיקה, חתימה והורדת PDF',
        text: 'בדקו שכל הסעיפים תואמים את ההסכמות, ושני הצדדים חותמים בטופס. אחרי השליחה מורידים את החוזה החתום כקובץ PDF, וכל צד שומר עותק.',
        url: `${templateCanonicalUrl.value}#rental-agreement-signature`,
      },
    ],
  }
})

const rentalAgreementServiceJsonLd = computed(() => {
  if (!isRentalAgreementTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'Service',
    '@id': `${templateCanonicalUrl.value}#service`,
    name: 'חוזה שכירות דיגיטלי - Formy',
    serviceType: 'יצירת חוזה שכירות מקוון בעברית עם חתימה דיגיטלית',
    provider: {
      '@type': 'Organization',
      name: 'Formy',
      url: 'https://formy.co.il',
    },
    areaServed: { '@type': 'Country', name: 'ישראל' },
    availableLanguage: [{ '@type': 'Language', name: 'עברית', alternateName: 'he-IL' }],
    audience: [
      { '@type': 'Audience', audienceType: 'בעלי דירות, משקיעי נדל"ן ומנהלי נכסים' },
      { '@type': 'Audience', audienceType: 'מתווכים, בעלי עסקים ושוכרים' },
    ],
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'ILS',
      description: 'מסלול Free: עד 5 מסמכים חתומים בחודש קלנדרי',
      availability: 'https://schema.org/InStock',
      url: templateCanonicalUrl.value,
    },
    termsOfService: 'https://formy.co.il/terms-conditions',
    hoursAvailable: {
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
      opens: '00:00',
      closes: '23:59',
    },
  }
})

const rentalAgreementItemListJsonLd = computed(() => {
  if (!isRentalAgreementTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'ItemList',
    '@id': `${templateCanonicalUrl.value}#sections`,
    name: 'נושאי מדריך חוזה שכירות',
    numberOfItems: rentalAgreementPageSections.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: rentalAgreementPageSections.map((section, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: section.name,
      url: `${templateCanonicalUrl.value}${section.id}`,
      description: section.description,
    })),
  }
})

const rentalAgreementDefinedTermSetJsonLd = computed(() => {
  if (!isRentalAgreementTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  const baseId = `${templateCanonicalUrl.value}#rental-agreement-glossary`
  return {
    '@type': 'DefinedTermSet',
    '@id': baseId,
    name: 'מילון מונחים - חוזה שכירות',
    inLanguage: 'he-IL',
    hasDefinedTerm: [
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-rent`,
        name: 'דמי שכירות',
        description: 'התשלום התקופתי שמשלם השוכר למשכיר עבור השימוש בנכס. החוזה קובע את הסכום, מועד התשלום החודשי ואופן התשלום, ולעיתים גם הצמדה למדד.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-deposit`,
        name: 'פיקדון',
        description: 'סכום כסף שהשוכר מפקיד בידי המשכיר כערובה לקיום התחייבויותיו. בשכירות דירה למגורים מותר לממש אותו רק במקרים שבסעיף 25י לחוק השכירות והשאילה: דמי שכירות או תשלומים שוטפים שלא שולמו, ליקוי שהשוכר אחראי לו ולא תיקן, או אי-פינוי. את היתרה מחזירים תוך 60 ימים מהשבת הדירה, או עד שנפרעו חובות השוכר, לפי המאוחר.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-securities`,
        name: 'בטוחות',
        description: 'אמצעים שמבטיחים למשכיר את קיום החוזה: שטר חוב, ערבות בנקאית, ערב, פיקדון כספי או המחאת ביטחון. בשכירות למגורים, ערובות שכרוכות בהוצאה כספית לשוכר מוגבלות יחד לנמוך מבין דמי השכירות לשליש מתקופת השכירות ודמי שכירות לשלושה חודשים.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-bank-guarantee`,
        name: 'ערבות בנקאית',
        description: 'התחייבות של בנק לשלם למשכיר סכום מוגדר אם השוכר לא יעמוד בהתחייבויותיו. בטוחה נפוצה במיוחד בשכירות מסחרית. בשכירות למגורים היא נכללת בתקרת הערובות שבסעיף 25י.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-extension-addendum`,
        name: 'נספח הארכה',
        description: 'מסמך קצר שמצורף לחוזה שכירות קיים ומאריך את תקופתו, תוך עדכון התנאים שהשתנו (תקופה, מחיר) והותרת שאר הסעיפים בתוקף.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-fair-rental`,
        name: 'שכירות הוגנת',
        description: 'הכינוי הנפוץ לסעיפים 25א עד 25טו בחוק השכירות והשאילה, שנוספו בתיקון תשע״ז (2017) וחלים על שכירות דירה למגורים: חוזה בכתב, דירה ראויה למגורים, חובת תיקונים, תקרת ערובות וחלוקת התשלומים בין הצדדים.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-arnona`,
        name: 'תשלומים נלווים',
        description: 'בשכירות דירה למגורים, סעיף 25ט קובע שהשוכר נושא בארנונה, בצריכת מים, חשמל, גז וחימום ובאחזקה השוטפת של הבית המשותף. הוא לא נושא ברכישה או בהשבחה של מערכות קבועות, בביטוח המבנה או בדמי תיווך למתווך שפעל מטעם המשכיר. כדאי לפרט בחוזה את התשלומים ואת גובהם.',
        inDefinedTermSet: baseId,
      },
      {
        '@type': 'DefinedTerm',
        '@id': `${baseId}-fair-wear`,
        name: 'בלאי סביר',
        description: 'שחיקה טבעית של הנכס משימוש רגיל לאורך זמן, שאינה נחשבת נזק. תיעוד מצב הנכס במסירה מסייע להבחין בין בלאי סביר לנזק שדורש תיקון.',
        inDefinedTermSet: baseId,
      },
    ],
  }
})

const rentalAgreementArticleJsonLd = computed(() => {
  if (!isRentalAgreementTemplate.value || !templateCanonicalUrl.value) {
    return null
  }
  return {
    '@type': 'Article',
    '@id': `${templateCanonicalUrl.value}#article`,
    headline: 'חוזה שכירות — מדריך מלא ותבנית הסכם שכירות דיגיטלי בעברית',
    description: 'מדריך מקיף לחוזה שכירות: הסעיפים שחייבים להופיע, ההבדל בין שכירות למגורים למסחרית, פיקדון ובטוחות, נספח הארכה, חוזה להדפסה ולהורדה, טעויות נפוצות, ויצירת חוזה דיגיטלי עם חתימה אלקטרונית.',
    inLanguage: 'he-IL',
    mainEntityOfPage: { '@id': `${templateCanonicalUrl.value}#webpage` },
    datePublished: '2026-06-03',
    dateModified: templateContentDateModified.value || '2026-06-10',
    author: templateGuideAuthorJsonLd.value,
    publisher: {
      '@type': 'Organization',
      name: 'Formy',
      url: 'https://formy.co.il',
      logo: {
        '@type': 'ImageObject',
        url: 'https://formy.co.il/img/logo-square-color.png',
      },
    },
    about: [
      { '@type': 'Thing', name: 'הסכם שכירות' },
      { '@type': 'Thing', name: 'חוזה שכירות' },
      { '@type': 'Thing', name: 'שכירות למגורים ומסחרית' },
      { '@type': 'Thing', name: 'פיקדון ובטוחות בשכירות' },
    ],
    keywords: rentalAgreementJsonLdKeywords.value.slice(0, 15).join(', '),
    image: templateArticleImage.value || undefined,
    isAccessibleForFree: true,
  }
})

const templateFaqJsonLd = computed(() => {
  if (!localizedTemplate.value?.questions?.length || !templateCanonicalUrl.value) {
    return null
  }

  const mainEntity = localizedTemplate.value.questions
    .filter(item => item?.question && item?.answer)
    .map(item => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.answer,
      },
    }))

  if (!mainEntity.length) {
    return null
  }

  return {
    '@type': 'FAQPage',
    '@id': `${templateCanonicalUrl.value}#faq`,
    inLanguage: 'he-IL',
    ...(seoOrigin.value ? { isPartOf: { '@id': `${seoOrigin.value}/#website` } } : {}),
    mainEntity,
  }
})

const baseActiveHowTo = computed(() => resolveTemplateSectionSchema([
  form101HowToJsonLd, form116HowToJsonLd, form119HowToJsonLd, form250HowToJsonLd,
  form1345HowToJsonLd, form1346HowToJsonLd, form5329HowToJsonLd,
  workLogHowToJsonLd, jointAccountHowToJsonLd, firearmsHealthHowToJsonLd,
  customerFeedbackHowToJsonLd, productFeedbackHowToJsonLd, patientRegistrationHowToJsonLd,
  prescriptionRefillHowToJsonLd, workCompletionHowToJsonLd, charitableSurveyHowToJsonLd,
  parentTeacherHowToJsonLd, fieldTripHowToJsonLd, garbageCollectionHowToJsonLd,
  productReturnHowToJsonLd, gamingPreferencesHowToJsonLd, gameBetaTesterHowToJsonLd,
  gameMerchHowToJsonLd, ndaHowToJsonLd, productReviewHowToJsonLd, alumniFeedbackHowToJsonLd,
  patientSatisfactionHowToJsonLd,
  gamingTournamentHowToJsonLd, politicalPetitionHowToJsonLd,
  discSurveyHowToJsonLd, alumniCareerSurveyHowToJsonLd,
  buildingCommitteeReceiptHowToJsonLd, committeeElectionHowToJsonLd, residentsMeetingHowToJsonLd,
  carSaleAgreementHowToJsonLd,
  priceQuoteHowToJsonLd, employmentAgreementHowToJsonLd,
  terminationLetterHowToJsonLd,
  employeeOnboardingHowToJsonLd, rentalAgreementHowToJsonLd,
].map((howToRef) => howToRef.value).find((node) => node && Array.isArray(node.step) && node.step.length > 0) || null,
safeTemplateDescription.value, templateCanonicalUrl.value))

// What an owned template's page blocks are built from.
const ownedBlockContext = computed(() => ({
  canonicalUrl: templateCanonicalUrl.value,
  name: ownedBlockName.value,
}))

// The steps the page shows, with the page override's howto in them. An owned
// template's are the override's alone.
const activeHowTo = computed(() => {
  if (!templatePageRuntime || !templatePageOverride.value?.howto) return baseActiveHowTo.value
  const howTo = isOwnedTemplate.value
    ? templatePageRuntime.ownedHowTo(templatePageOverride.value, ownedBlockContext.value)
    : templatePageRuntime.applyHowToOverride(baseActiveHowTo.value, templatePageOverride.value, templateCanonicalUrl.value)
  return resolveTemplateSectionSchema(howTo, safeTemplateDescription.value, templateCanonicalUrl.value)
})

const activeHowToTotalTimeLabel = computed(() => {
  const iso = activeHowTo.value?.totalTime
  const parsed = typeof iso === 'string' ? iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?$/) : null
  if (!parsed) {
    return ''
  }
  const hours = Number(parsed[1] || 0)
  const minutes = Number(parsed[2] || 0)
  if (!hours && !minutes) {
    return ''
  }
  const segments = []
  if (hours) {
    segments.push(hours === 1 ? 'שעה' : `${hours} שעות`)
  }
  if (minutes) {
    segments.push(`${minutes} דקות`)
  }
  return `זמן משוער: ${segments.join(' ו-')}`
})

// What the template's own files add to its CreativeWork: the answer-first
// intro, keywords, the sources a reader sees, the official source and the
// video.
const withTemplatePageExtras = (node) => {
  if (!templatePageRuntime) {
    return node
  }
  const override = templatePageOverride.value
  const citation = templatePageRuntime.mergeCitations(
    templatePageRuntime.templateSourceCitations(override?.sources),
    node.citation,
  )
  const isBasedOn = override?.official_source
    ? templatePageRuntime.officialSourceIsBasedOn(templateOfficialSource.value)
    : null
  return {
    ...node,
    ...(override?.intro ? { abstract: override.intro } : {}),
    ...(override?.keywords?.length ? { keywords: override.keywords.join(', ') } : {}),
    ...(citation.length ? { citation } : {}),
    ...(isBasedOn ? { isBasedOn } : {}),
    ...(templateVideoJsonLd.value ? { video: { '@id': templateVideoJsonLd.value['@id'] } } : {}),
  }
}
// Registry URLs a page override replaces (its official page and its file),
// rewritten wherever the page's structured data states them.
const templateJsonLdUrlRemap = computed(() => (templatePageRuntime
  ? templatePageRuntime.officialSourceUrlRemap(
      getGovFormSource(legacyRouteSlug.value),
      templatePageOverride.value,
    )
  : null))

useHead(computed(() => {
  const scripts = []

  if (templateWebPageJsonLd.value) {
    scripts.push({
      key: 'template-webpage-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...templateWebPageJsonLd.value,
      }),
    })
  }

  if (templateCreativeWorkJsonLd.value) {
    scripts.push({
      key: 'template-creative-work-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...withTemplatePageExtras(templateCreativeWorkJsonLd.value),
      }),
    })
  }

  if (templateVideoJsonLd.value) {
    scripts.push({
      key: 'template-video-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...templateVideoJsonLd.value,
      }),
    })
  }

  if (templateFaqJsonLd.value) {
    scripts.push({
      key: 'template-faq-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...templateFaqJsonLd.value,
      }),
    })
  }

  if (ndaHowToJsonLd.value) {
    scripts.push({
      key: 'template-nda-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...ndaHowToJsonLd.value,
      }),
    })
  }

  if (ndaItemListJsonLd.value) {
    scripts.push({
      key: 'template-nda-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...ndaItemListJsonLd.value,
      }),
    })
  }

  if (form101HowToJsonLd.value) {
    scripts.push({
      key: 'template-form-101-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form101HowToJsonLd.value,
      }),
    })
  }

  if (workLogHowToJsonLd.value) {
    scripts.push({
      key: 'template-work-log-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...workLogHowToJsonLd.value,
      }),
    })
  }

  if (workLogItemListJsonLd.value) {
    scripts.push({
      key: 'template-work-log-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...workLogItemListJsonLd.value,
      }),
    })
  }

  if (customerFeedbackHowToJsonLd.value) {
    scripts.push({
      key: 'template-customer-feedback-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...customerFeedbackHowToJsonLd.value,
      }),
    })
  }

  if (customerFeedbackItemListJsonLd.value) {
    scripts.push({
      key: 'template-customer-feedback-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...customerFeedbackItemListJsonLd.value,
      }),
    })
  }

  if (productFeedbackHowToJsonLd.value) {
    scripts.push({
      key: 'template-product-feedback-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...productFeedbackHowToJsonLd.value,
      }),
    })
  }

  if (productFeedbackItemListJsonLd.value) {
    scripts.push({
      key: 'template-product-feedback-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...productFeedbackItemListJsonLd.value,
      }),
    })
  }

  if (patientRegistrationHowToJsonLd.value) {
    scripts.push({
      key: 'template-patient-registration-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...patientRegistrationHowToJsonLd.value,
      }),
    })
  }

  if (patientRegistrationItemListJsonLd.value) {
    scripts.push({
      key: 'template-patient-registration-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...patientRegistrationItemListJsonLd.value,
      }),
    })
  }

  if (prescriptionRefillHowToJsonLd.value) {
    scripts.push({
      key: 'template-prescription-refill-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...prescriptionRefillHowToJsonLd.value,
      }),
    })
  }

  if (prescriptionRefillItemListJsonLd.value) {
    scripts.push({
      key: 'template-prescription-refill-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...prescriptionRefillItemListJsonLd.value,
      }),
    })
  }

  if (workCompletionHowToJsonLd.value) {
    scripts.push({
      key: 'template-work-completion-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...workCompletionHowToJsonLd.value,
      }),
    })
  }

  if (workCompletionItemListJsonLd.value) {
    scripts.push({
      key: 'template-work-completion-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...workCompletionItemListJsonLd.value,
      }),
    })
  }

  if (alumniFeedbackHowToJsonLd.value) {
    scripts.push({
      key: 'template-alumni-feedback-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...alumniFeedbackHowToJsonLd.value,
      }),
    })
  }

  if (alumniFeedbackItemListJsonLd.value) {
    scripts.push({
      key: 'template-alumni-feedback-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...alumniFeedbackItemListJsonLd.value,
      }),
    })
  }

  if (patientSatisfactionHowToJsonLd.value) {
    scripts.push({
      key: 'template-patient-satisfaction-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...patientSatisfactionHowToJsonLd.value,
      }),
    })
  }

  if (patientSatisfactionItemListJsonLd.value) {
    scripts.push({
      key: 'template-patient-satisfaction-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...patientSatisfactionItemListJsonLd.value,
      }),
    })
  }

  if (gamingTournamentHowToJsonLd.value) {
    scripts.push({
      key: 'template-gaming-tournament-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...gamingTournamentHowToJsonLd.value,
      }),
    })
  }

  if (gamingTournamentItemListJsonLd.value) {
    scripts.push({
      key: 'template-gaming-tournament-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...gamingTournamentItemListJsonLd.value,
      }),
    })
  }

  if (politicalPetitionHowToJsonLd.value) {
    scripts.push({
      key: 'template-political-petition-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...politicalPetitionHowToJsonLd.value,
      }),
    })
  }

  if (politicalPetitionItemListJsonLd.value) {
    scripts.push({
      key: 'template-political-petition-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...politicalPetitionItemListJsonLd.value,
      }),
    })
  }

  if (charitableSurveyHowToJsonLd.value) {
    scripts.push({
      key: 'template-charitable-survey-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...charitableSurveyHowToJsonLd.value,
      }),
    })
  }

  if (charitableSurveyItemListJsonLd.value) {
    scripts.push({
      key: 'template-charitable-survey-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...charitableSurveyItemListJsonLd.value,
      }),
    })
  }

  if (parentTeacherHowToJsonLd.value) {
    scripts.push({
      key: 'template-parent-teacher-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...parentTeacherHowToJsonLd.value,
      }),
    })
  }

  if (parentTeacherItemListJsonLd.value) {
    scripts.push({
      key: 'template-parent-teacher-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...parentTeacherItemListJsonLd.value,
      }),
    })
  }

  if (fieldTripHowToJsonLd.value) {
    scripts.push({
      key: 'template-field-trip-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...fieldTripHowToJsonLd.value,
      }),
    })
  }

  if (fieldTripItemListJsonLd.value) {
    scripts.push({
      key: 'template-field-trip-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...fieldTripItemListJsonLd.value,
      }),
    })
  }

  if (garbageCollectionHowToJsonLd.value) {
    scripts.push({
      key: 'template-garbage-collection-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...garbageCollectionHowToJsonLd.value,
      }),
    })
  }

  if (garbageCollectionItemListJsonLd.value) {
    scripts.push({
      key: 'template-garbage-collection-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...garbageCollectionItemListJsonLd.value,
      }),
    })
  }

  if (productReturnHowToJsonLd.value) {
    scripts.push({
      key: 'template-product-return-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...productReturnHowToJsonLd.value,
      }),
    })
  }

  if (productReturnItemListJsonLd.value) {
    scripts.push({
      key: 'template-product-return-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...productReturnItemListJsonLd.value,
      }),
    })
  }

  if (gamingPreferencesHowToJsonLd.value) {
    scripts.push({
      key: 'template-gaming-prefs-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...gamingPreferencesHowToJsonLd.value,
      }),
    })
  }

  if (gamingPreferencesItemListJsonLd.value) {
    scripts.push({
      key: 'template-gaming-prefs-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...gamingPreferencesItemListJsonLd.value,
      }),
    })
  }

  if (gameBetaTesterHowToJsonLd.value) {
    scripts.push({
      key: 'template-game-beta-tester-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...gameBetaTesterHowToJsonLd.value,
      }),
    })
  }

  if (gameBetaTesterItemListJsonLd.value) {
    scripts.push({
      key: 'template-game-beta-tester-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...gameBetaTesterItemListJsonLd.value,
      }),
    })
  }

  if (gameMerchHowToJsonLd.value) {
    scripts.push({
      key: 'template-game-merch-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...gameMerchHowToJsonLd.value,
      }),
    })
  }

  if (gameMerchItemListJsonLd.value) {
    scripts.push({
      key: 'template-game-merch-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...gameMerchItemListJsonLd.value,
      }),
    })
  }

  if (productReviewHowToJsonLd.value) {
    scripts.push({
      key: 'template-product-review-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...productReviewHowToJsonLd.value,
      }),
    })
  }

  if (productReviewItemListJsonLd.value) {
    scripts.push({
      key: 'template-product-review-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...productReviewItemListJsonLd.value,
      }),
    })
  }

  if (discSurveyHowToJsonLd.value) {
    scripts.push({
      key: 'template-disc-survey-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...discSurveyHowToJsonLd.value,
      }),
    })
  }

  if (discSurveyItemListJsonLd.value) {
    scripts.push({
      key: 'template-disc-survey-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...discSurveyItemListJsonLd.value,
      }),
    })
  }

  if (alumniCareerSurveyHowToJsonLd.value) {
    scripts.push({
      key: 'template-alumni-career-survey-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...alumniCareerSurveyHowToJsonLd.value,
      }),
    })
  }

  if (alumniCareerSurveyItemListJsonLd.value) {
    scripts.push({
      key: 'template-alumni-career-survey-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...alumniCareerSurveyItemListJsonLd.value,
      }),
    })
  }

  if (residentsMeetingHowToJsonLd.value) {
    scripts.push({
      key: 'template-residents-meeting-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...residentsMeetingHowToJsonLd.value,
      }),
    })
  }

  if (residentsMeetingItemListJsonLd.value) {
    scripts.push({
      key: 'template-residents-meeting-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...residentsMeetingItemListJsonLd.value,
      }),
    })
  }

  if (residentsMeetingServiceJsonLd.value) {
    scripts.push({
      key: 'template-residents-meeting-service-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...residentsMeetingServiceJsonLd.value,
      }),
    })
  }

  if (residentsMeetingDefinedTermSetJsonLd.value) {
    scripts.push({
      key: 'template-residents-meeting-glossary-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...residentsMeetingDefinedTermSetJsonLd.value,
      }),
    })
  }

  if (buildingCommitteeReceiptHowToJsonLd.value) {
    scripts.push({
      key: 'template-building-committee-receipt-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...buildingCommitteeReceiptHowToJsonLd.value,
      }),
    })
  }

  if (buildingCommitteeReceiptItemListJsonLd.value) {
    scripts.push({
      key: 'template-building-committee-receipt-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...buildingCommitteeReceiptItemListJsonLd.value,
      }),
    })
  }

  if (committeeElectionHowToJsonLd.value) {
    scripts.push({
      key: 'template-committee-election-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...committeeElectionHowToJsonLd.value,
      }),
    })
  }

  if (committeeElectionItemListJsonLd.value) {
    scripts.push({
      key: 'template-committee-election-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...committeeElectionItemListJsonLd.value,
      }),
    })
  }

  if (committeeElectionDefinedTermSetJsonLd.value) {
    scripts.push({
      key: 'template-committee-election-glossary-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...committeeElectionDefinedTermSetJsonLd.value,
      }),
    })
  }

  if (carSaleAgreementHowToJsonLd.value) {
    scripts.push({
      key: 'template-car-sale-agreement-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...carSaleAgreementHowToJsonLd.value,
      }),
    })
  }

  if (carSaleAgreementItemListJsonLd.value) {
    scripts.push({
      key: 'template-car-sale-agreement-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...carSaleAgreementItemListJsonLd.value,
      }),
    })
  }

  if (carSaleAgreementDefinedTermSetJsonLd.value) {
    scripts.push({
      key: 'template-car-sale-agreement-glossary-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...carSaleAgreementDefinedTermSetJsonLd.value,
      }),
    })
  }

  if (jointAccountHowToJsonLd.value) {
    scripts.push({
      key: 'template-joint-account-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...jointAccountHowToJsonLd.value,
      }),
    })
  }

  if (priceQuoteHowToJsonLd.value) {
    scripts.push({
      key: 'template-price-quote-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...priceQuoteHowToJsonLd.value,
      }),
    })
  }

  if (priceQuoteItemListJsonLd.value) {
    scripts.push({
      key: 'template-price-quote-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...priceQuoteItemListJsonLd.value,
      }),
    })
  }

  if (firearmsHealthHowToJsonLd.value) {
    scripts.push({
      key: 'template-firearms-health-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...firearmsHealthHowToJsonLd.value,
      }),
    })
  }

  if (firearmsHealthItemListJsonLd.value) {
    scripts.push({
      key: 'template-firearms-health-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...firearmsHealthItemListJsonLd.value,
      }),
    })
  }

  if (form101ServiceJsonLd.value) {
    scripts.push({
      key: 'template-form-101-service-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form101ServiceJsonLd.value,
      }),
    })
  }

  if (form101GovernmentServiceJsonLd.value) {
    scripts.push({
      key: 'template-form-101-gov-service-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form101GovernmentServiceJsonLd.value,
      }),
    })
  }

  if (form101ItemListJsonLd.value) {
    scripts.push({
      key: 'template-form-101-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form101ItemListJsonLd.value,
      }),
    })
  }

  if (form101ArticleJsonLd.value) {
    scripts.push({
      key: 'template-form-101-article-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form101ArticleJsonLd.value,
      }),
    })
  }

  if (form119HowToJsonLd.value) {
    scripts.push({
      key: 'template-form-119-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form119HowToJsonLd.value,
      }),
    })
  }

  if (form116HowToJsonLd.value) {
    scripts.push({
      key: 'template-form-116-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form116HowToJsonLd.value,
      }),
    })
  }

  if (form116ServiceJsonLd.value) {
    scripts.push({
      key: 'template-form-116-service-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form116ServiceJsonLd.value,
      }),
    })
  }

  if (form116GovernmentServiceJsonLd.value) {
    scripts.push({
      key: 'template-form-116-gov-service-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form116GovernmentServiceJsonLd.value,
      }),
    })
  }

  if (form116ItemListJsonLd.value) {
    scripts.push({
      key: 'template-form-116-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form116ItemListJsonLd.value,
      }),
    })
  }

  if (form116DefinedTermSetJsonLd.value) {
    scripts.push({
      key: 'template-form-116-glossary-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form116DefinedTermSetJsonLd.value,
      }),
    })
  }

  if (form116DatasetJsonLd.value) {
    scripts.push({
      key: 'template-form-116-dataset-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form116DatasetJsonLd.value,
      }),
    })
  }

  if (form116ArticleJsonLd.value) {
    scripts.push({
      key: 'template-form-116-article-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form116ArticleJsonLd.value,
      }),
    })
  }

  if (form119ServiceJsonLd.value) {
    scripts.push({
      key: 'template-form-119-service-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form119ServiceJsonLd.value,
      }),
    })
  }

  if (form119ItemListJsonLd.value) {
    scripts.push({
      key: 'template-form-119-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form119ItemListJsonLd.value,
      }),
    })
  }

  if (form119DefinedTermSetJsonLd.value) {
    scripts.push({
      key: 'template-form-119-glossary-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form119DefinedTermSetJsonLd.value,
      }),
    })
  }

  if (form119ArticleJsonLd.value) {
    scripts.push({
      key: 'template-form-119-article-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form119ArticleJsonLd.value,
      }),
    })
  }

  if (form1345HowToJsonLd.value) {
    scripts.push({
      key: 'template-form-1345-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form1345HowToJsonLd.value,
      }),
    })
  }

  if (form1345ServiceJsonLd.value) {
    scripts.push({
      key: 'template-form-1345-service-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form1345ServiceJsonLd.value,
      }),
    })
  }

  if (form1345GovernmentServiceJsonLd.value) {
    scripts.push({
      key: 'template-form-1345-gov-service-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form1345GovernmentServiceJsonLd.value,
      }),
    })
  }

  if (form1345ItemListJsonLd.value) {
    scripts.push({
      key: 'template-form-1345-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form1345ItemListJsonLd.value,
      }),
    })
  }

  if (form1345ArticleJsonLd.value) {
    scripts.push({
      key: 'template-form-1345-article-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form1345ArticleJsonLd.value,
      }),
    })
  }

  if (form1346HowToJsonLd.value) {
    scripts.push({
      key: 'template-form-1346-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form1346HowToJsonLd.value,
      }),
    })
  }

  if (form1346ServiceJsonLd.value) {
    scripts.push({
      key: 'template-form-1346-service-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form1346ServiceJsonLd.value,
      }),
    })
  }

  if (form1346GovernmentServiceJsonLd.value) {
    scripts.push({
      key: 'template-form-1346-gov-service-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form1346GovernmentServiceJsonLd.value,
      }),
    })
  }

  if (form1346ItemListJsonLd.value) {
    scripts.push({
      key: 'template-form-1346-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form1346ItemListJsonLd.value,
      }),
    })
  }

  if (form1346ArticleJsonLd.value) {
    scripts.push({
      key: 'template-form-1346-article-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form1346ArticleJsonLd.value,
      }),
    })
  }

  if (form5329HowToJsonLd.value) {
    scripts.push({
      key: 'template-form-5329-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form5329HowToJsonLd.value,
      }),
    })
  }

  if (form5329ServiceJsonLd.value) {
    scripts.push({
      key: 'template-form-5329-service-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form5329ServiceJsonLd.value,
      }),
    })
  }

  if (form5329GovernmentServiceJsonLd.value) {
    scripts.push({
      key: 'template-form-5329-gov-service-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form5329GovernmentServiceJsonLd.value,
      }),
    })
  }

  if (form5329ItemListJsonLd.value) {
    scripts.push({
      key: 'template-form-5329-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form5329ItemListJsonLd.value,
      }),
    })
  }

  if (form5329ArticleJsonLd.value) {
    scripts.push({
      key: 'template-form-5329-article-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form5329ArticleJsonLd.value,
      }),
    })
  }

  if (form250HowToJsonLd.value) {
    scripts.push({
      key: 'template-form-250-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form250HowToJsonLd.value,
      }),
    })
  }

  if (form250ServiceJsonLd.value) {
    scripts.push({
      key: 'template-form-250-service-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form250ServiceJsonLd.value,
      }),
    })
  }

  if (form250GovernmentServiceJsonLd.value) {
    scripts.push({
      key: 'template-form-250-gov-service-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form250GovernmentServiceJsonLd.value,
      }),
    })
  }

  if (form250ItemListJsonLd.value) {
    scripts.push({
      key: 'template-form-250-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form250ItemListJsonLd.value,
      }),
    })
  }

  if (form250ArticleJsonLd.value) {
    scripts.push({
      key: 'template-form-250-article-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...form250ArticleJsonLd.value,
      }),
    })
  }

  if (employmentConfirmationItemListJsonLd.value) {
    scripts.push({
      key: 'template-employment-confirmation-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...employmentConfirmationItemListJsonLd.value,
      }),
    })
  }

  if (employmentConfirmationDefinedTermSetJsonLd.value) {
    scripts.push({
      key: 'template-employment-confirmation-glossary-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...employmentConfirmationDefinedTermSetJsonLd.value,
      }),
    })
  }

  if (employmentAgreementHowToJsonLd.value) {
    scripts.push({
      key: 'template-employment-agreement-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...employmentAgreementHowToJsonLd.value,
      }),
    })
  }

  if (employmentAgreementServiceJsonLd.value) {
    scripts.push({
      key: 'template-employment-agreement-service-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...employmentAgreementServiceJsonLd.value,
      }),
    })
  }

  if (employmentAgreementItemListJsonLd.value) {
    scripts.push({
      key: 'template-employment-agreement-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...employmentAgreementItemListJsonLd.value,
      }),
    })
  }

  if (employmentAgreementDefinedTermSetJsonLd.value) {
    scripts.push({
      key: 'template-employment-agreement-glossary-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...employmentAgreementDefinedTermSetJsonLd.value,
      }),
    })
  }

  if (employmentAgreementArticleJsonLd.value) {
    scripts.push({
      key: 'template-employment-agreement-article-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...employmentAgreementArticleJsonLd.value,
      }),
    })
  }

  if (terminationLetterHowToJsonLd.value) {
    scripts.push({
      key: 'template-termination-letter-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...terminationLetterHowToJsonLd.value,
      }),
    })
  }

  if (terminationLetterServiceJsonLd.value) {
    scripts.push({
      key: 'template-termination-letter-service-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...terminationLetterServiceJsonLd.value,
      }),
    })
  }

  if (terminationLetterItemListJsonLd.value) {
    scripts.push({
      key: 'template-termination-letter-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...terminationLetterItemListJsonLd.value,
      }),
    })
  }

  if (terminationLetterDefinedTermSetJsonLd.value) {
    scripts.push({
      key: 'template-termination-letter-glossary-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...terminationLetterDefinedTermSetJsonLd.value,
      }),
    })
  }

  if (terminationLetterArticleJsonLd.value) {
    scripts.push({
      key: 'template-termination-letter-article-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...terminationLetterArticleJsonLd.value,
      }),
    })
  }

  if (employeeOnboardingHowToJsonLd.value) {
    scripts.push({
      key: 'template-employee-onboarding-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...employeeOnboardingHowToJsonLd.value,
      }),
    })
  }

  if (employeeOnboardingItemListJsonLd.value) {
    scripts.push({
      key: 'template-employee-onboarding-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...employeeOnboardingItemListJsonLd.value,
      }),
    })
  }

  if (rentalAgreementHowToJsonLd.value) {
    scripts.push({
      key: 'template-rental-agreement-howto-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...rentalAgreementHowToJsonLd.value,
      }),
    })
  }

  if (rentalAgreementServiceJsonLd.value) {
    scripts.push({
      key: 'template-rental-agreement-service-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...rentalAgreementServiceJsonLd.value,
      }),
    })
  }

  if (rentalAgreementItemListJsonLd.value) {
    scripts.push({
      key: 'template-rental-agreement-itemlist-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...rentalAgreementItemListJsonLd.value,
      }),
    })
  }

  if (rentalAgreementDefinedTermSetJsonLd.value) {
    scripts.push({
      key: 'template-rental-agreement-glossary-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...rentalAgreementDefinedTermSetJsonLd.value,
      }),
    })
  }

  if (rentalAgreementArticleJsonLd.value) {
    scripts.push({
      key: 'template-rental-agreement-article-jsonld',
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        ...rentalAgreementArticleJsonLd.value,
      }),
    })
  }

  // An owned template's HowTo, sections and glossary come from its page
  // override alone, and only for the fields the file has.
  if (templatePageRuntime && isOwnedTemplate.value && templatePageOverride.value) {
    const ownedNodes = [
      ['template-howto-jsonld', activeHowTo.value],
      ['template-sections-jsonld', templatePageRuntime.ownedSectionsItemList(templatePageOverride.value, ownedBlockContext.value)],
      ['template-glossary-jsonld', templatePageRuntime.ownedDefinedTermSet(templatePageOverride.value, ownedBlockContext.value)],
    ]
    for (const [key, node] of ownedNodes) {
      if (!node) continue
      scripts.push({
        key,
        type: 'application/ld+json',
        innerHTML: JSON.stringify({ '@context': 'https://schema.org', ...node }),
      })
    }
  }

  if (!scripts.length) {
    return {}
  }

  const urlRemap = templateJsonLdUrlRemap.value
  // The page override's page_sections, howto and glossary, in the nodes the
  // template already has (template-page-override.js).
  const applyPageBlocks = templatePageRuntime && templatePageOverride.value
    ? (schema) => templatePageRuntime.applyStructuredDataOverride(schema, templatePageOverride.value, {
        canonicalUrl: templateCanonicalUrl.value,
        howToId: baseActiveHowTo.value?.['@id'],
      })
    : (schema) => schema
  return {
    script: scripts.map((script) => {
      const schema = resolveTemplateSectionSchema(
        applyPageBlocks(JSON.parse(script.innerHTML)),
        safeTemplateDescription.value,
        templateCanonicalUrl.value,
      )
      if (!schema) {
        return null
      }
      return { ...script, innerHTML: JSON.stringify(urlRemap ? templatePageRuntime.remapJsonLdStrings(schema, urlRemap) : schema) }
    }).filter(Boolean),
  }
}))

</script>
<style>
@reference '~/css/app.css';

/* The template's own description, and nothing else. The form preview's text
 * blocks are .nf-text too (BlockRenderer), and this sheet stays in the
 * document after the visit, so a rule on .nf-text restyled every form's
 * headings as this grey label. */
.template-description {
  @apply space-y-4;

  h2 {
    @apply text-sm font-normal tracking-widest text-neutral-500 uppercase;
  }

  /* Hebrew is never letter-spaced. The base layer says so for every h2, but
   * an unlayered rule like the one above beats any layer. */
  h2:lang(he) {
    letter-spacing: 0;
  }

  p {
    @apply font-normal leading-7 text-neutral-900;
  }

  ol {
    @apply list-decimal list-inside;
  }

  ul {
    @apply list-disc list-inside;
  }

  table {
    @apply w-full border-collapse text-start text-sm;
  }

  th,
  td {
    @apply border border-neutral-200 px-3 py-2 text-start align-top leading-6 text-neutral-900;
  }

  th {
    @apply bg-neutral-50 font-semibold text-neutral-700;
  }
}

.aspect-video {
  aspect-ratio: 16/9;
}
</style>
