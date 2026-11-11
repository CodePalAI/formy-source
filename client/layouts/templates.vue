<script setup>
/**
 * Formy: the shell of the /templates family (the gallery, each template, and
 * the type and industry hubs). Same as `default`, minus the <main> wrapper
 * and the shared footer.
 *
 * Every page in the family ends with TemplatePageFooter: the custom-build
 * contact form, the templates call to action, quick links and the site
 * footer. Inside the layout's <main>, all of that read as the main content of
 * 342 pages, and the site <footer> lost its contentinfo role. These pages own
 * their <main> and render TemplatePageFooter after it, so the main landmark
 * holds only what the page itself says.
 *
 * Enforced by test/unit/single-main-landmark-guard.test.ts.
 */
</script>

<template>
  <div class="main-layout min-h-screen flex flex-col">
    <Navbar />
    <slot />
  </div>
</template>
