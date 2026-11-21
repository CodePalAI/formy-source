// Formy: lock the app shell to light/white mode regardless of OS or third-party
// scripts that may try to apply `dark` to <html>. Per-form respondent dark mode
// (handleDarkMode in lib/forms/public-page.js) applies its `dark` class to
// <body> instead, which this plugin never touches — it observes only <html>'s
// own attributes. Keep it that way: pointing respondent theming back at <html>
// silently disables the form editor's dark-mode setting for every respondent.
export default defineNuxtPlugin(() => {
  if (!import.meta.client) return

  const root = document.documentElement
  const enforce = () => {
    if (root.classList.contains('dark')) root.classList.remove('dark')
    root.dataset.theme = 'light'
    root.style.colorScheme = 'light'
  }

  enforce()

  // Defensive: if any library tries to put the app shell back into dark mode,
  // strip it on the next tick. Mutations on descendants (form previews) are
  // ignored, so respondent dark mode is unaffected.
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.target === root && record.attributeName === 'class') {
        if (root.classList.contains('dark')) enforce()
      }
    }
  })
  observer.observe(root, { attributes: true, attributeFilter: ['class'] })
})
