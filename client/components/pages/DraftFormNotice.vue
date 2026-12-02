<template>
  <div
    lang="he"
    dir="rtl"
    class="flex justify-center items-center px-16 w-full max-md:px-5 max-md:max-w-full"
    data-testid="draft-form-notice"
  >
    <section class="flex flex-col mb-4 w-full max-w-[1080px] max-md:mt-10 max-md:max-w-full">
      <div class="text-center mx-auto max-w-xl">
        <div
          class="mx-auto mt-10 mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-50 text-brand-600"
          aria-hidden="true"
        >
          <Icon
            :name="canEdit ? 'i-heroicons-pencil-square' : 'i-heroicons-clock'"
            class="h-8 w-8"
          />
        </div>

        <template v-if="canEdit">
          <h1 class="text-dark text-2xl md:text-4xl leading-tight font-medium">
            הטופס עדיין בטיוטה
          </h1>
          <p class="text-neutral-500 mt-3">
            רק אתם רואים את ההודעה הזו. מי שיקבל את הקישור לא יוכל למלא את הטופס עד שתפרסמו אותו — עכשיו הוא יראה הודעה שהטופס עוד לא פתוח.
          </p>
          <div class="mt-8 flex flex-wrap items-center justify-center gap-3">
            <UButton
              size="lg"
              icon="i-heroicons-rocket-launch"
              data-testid="draft-form-publish"
              :to="{ name: 'forms-slug-show-share', params: { slug } }"
            >
              לפרסום הטופס
            </UButton>
            <UButton
              size="lg"
              color="neutral"
              variant="outline"
              icon="i-heroicons-pencil"
              :to="{ name: 'forms-slug-edit', params: { slug } }"
            >
              חזרה לעריכה
            </UButton>
          </div>
        </template>

        <template v-else>
          <h1 class="text-dark text-2xl md:text-4xl leading-tight font-medium">
            הטופס הזה עוד לא פתוח למילוי
          </h1>
          <p class="text-neutral-500 mt-3">
            מי שיצר את הטופס עדיין לא פרסם אותו. נסו שוב מאוחר יותר, או פנו למי ששלח לכם את הקישור.
          </p>
        </template>
      </div>

      <div class="mt-20 border-t">
        <SiteFooter compact />
      </div>
    </section>
  </div>
</template>

<script setup>
// Deliberately shows nothing from the form itself: a respondent gets no title,
// no fields, only the fact that it is not open yet.
const props = defineProps({
  canEdit: { type: Boolean, default: false },
  slug: { type: String, default: null },
})

const canEdit = computed(() => props.canEdit && !!props.slug)
</script>
