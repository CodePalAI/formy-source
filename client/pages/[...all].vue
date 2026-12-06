<template>
  <div>
    <div class="flex mt-6">
      <div class="w-full md:w-2/3 md:mx-auto md:max-w-md">
        <img
          alt="איור עציץ ידידותי לדף שגיאה"
          src="/img/icons/plant.png"
          class="w-56 mb-5"
        >

        <h1 class="mb-6 font-semibold text-3xl text-neutral-900">
          הדף לא נמצא (404)
        </h1>

        <div class="links">
          <UButton
            :to="{ name: 'index' }"
            class="hover:underline"
          >
            חזרה לדף הבית
          </UButton>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
definePageMeta({
  middleware: ['root-redirect']
})

useOpnSeoMeta({
  // Hebrew-first product preference + matches the visible H1 so search
  // engines surface a coherent title/description even on stray 404s.
  title: 'הדף לא נמצא (404)',
  description: 'העמוד שביקשתם לא קיים או הוסר. חזרו לדף הבית או נסו לחפש במאגר התבניות.',
  robots: 'noindex, nofollow',
})

if (import.meta.server) {
  const event = useRequestEvent()
  useResponseHeader('X-Robots-Tag').value = 'noindex, nofollow'
  setResponseStatus(event, 404, 'Not Found')
}
</script>
