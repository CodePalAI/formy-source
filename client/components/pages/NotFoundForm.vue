<template>
  <div
    lang="he"
    dir="rtl"
    class="flex justify-center items-center px-16 w-full max-md:px-5 max-md:max-w-full"
  >
    <section class="flex flex-col mb-4 w-full max-w-[1080px] max-md:mt-10 max-md:max-w-full">
      <div class="text-center mx-auto">
        <img
          src="/img/icons/404.png"
          alt="שגיאת 404"
          class="w-full max-w-[250px] mb-5 mx-auto"
        >
        <h1 class="text-dark text-2xl md:text-4xl leading-none font-medium text-center pt-4 md:pt-0 mx-auto md:max-w-full">
          מצטערים! הטופס הזה כבר לא כאן
        </h1>
        <p class="text-neutral-500 mt-3 max-w-xl mx-auto">
          ייתכן שהוא נמחק, הושבת, או שכתובת הטופס שונתה או עודכנה על ידי הבעלים. אל דאגה — יש לכם המון אפשרויות אחרות!
        </p>
        
        <h2 class="my-8 text-dark text-xl font-semibold text-center md:pt-0 mx-auto md:max-w-full">
          מה אפשר לעשות?
        </h2>
        <ul
          class="mt-8 grid grid-cols-2 gap-4"
          :class="actions.length === 5 ? 'md:grid-cols-5' : 'md:grid-cols-4'"
          role="list"
        >
          <li
            v-for="(action, index) in actions"
            :key="index"
          >
            <component
              :is="action.onClick ? 'button' : NuxtLink"
              :to="action.onClick ? undefined : action.to"
              :type="action.onClick ? 'button' : undefined"
              class="bg-brand-50 rounded-lg px-4 py-6 text-center text-neutral-700 hover:bg-brand-100 flex flex-col items-center hover:no-underline h-full w-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
              @click="action.onClick"
            >
              <Icon
                :name="action.icon"
                class="w-8 h-8 mb-2 text-brand-600"
                aria-hidden="true"
              />
              <span class="font-medium">
                {{ action.text }}
              </span>
            </component>
          </li>
        </ul>
        
        <div class="mt-10 text-neutral-700">
          <h2 class="mt-8 text-dark text-xl font-semibold text-center md:pt-0 mx-auto md:max-w-full">
            עדיין לא בטוחים מה לעשות? הנה דרכים נוספות להתחיל!
          </h2>
          <p class="mt-4 text-neutral-500">
            אין מה לדאוג! הנה כמה אפשרויות נוספות עבורכם:
          </p>
          <ul class="mt-4 space-y-2 text-sm">
            <li>
              רוצים לדעת למה משתמשים בוחרים ב-<bdi>Formy</bdi>?
              <NuxtLink
                class="text-brand-600 hover:text-brand-700"
                to="/features/ai-form-builder"
              >
                קראו עוד כאן!
              </NuxtLink>
            </li>
            <li>
              עיון בתבניות
              <NuxtLink
                class="text-brand-600 hover:text-brand-700"
                :to="{ name: 'templates' }"
              >
                קבלו השראה מתבניות טפסים מוכנות לשימוש!
              </NuxtLink>
            </li>
          </ul>
        </div>
      </div>

      <div class="mt-20 border-t">
        <SiteFooter compact />
      </div>
    </section>
  </div>
</template>

<script setup>
import { NuxtLink } from '#components'

const crisp = useCrisp()

// The helpdesk only exists when a Crisp workspace is configured; without one
// this card used to open nothing at all, so it is left out entirely (there is
// no Hebrew documentation site to send visitors to instead).
const docsAction = {
  icon: 'i-heroicons-book-open',
  text: 'תיעוד',
  onClick: () => crisp.openHelpdesk()
}

const actions = [
  {
    to: { name: 'forms-create-guest' },
    icon: 'i-heroicons-rocket-launch',
    text: 'יצירת טופס'
  },
  {
    to: { name: 'login' },
    icon: 'i-heroicons-list-bullet',
    text: 'מציאת הטפסים שלכם'
  },
  ...(crisp.isEnabled ? [docsAction] : []),
  {
    to: { name: 'index' },
    icon: 'i-heroicons-document-magnifying-glass',
    text: 'גלו את Formy'
  },
  {
    // Falls back to a mailto: when Crisp is off, so it is always actionable.
    icon: 'i-heroicons-chat-bubble-left-right',
    text: 'צריכים עזרה?',
    onClick: () => crisp.openChat()
  }
]
</script>
