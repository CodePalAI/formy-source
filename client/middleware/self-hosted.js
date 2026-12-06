export default defineNuxtRouteMiddleware((to) => {
    if (useFeatureFlag('self_hosted')) {
        // Formy: explicit override that opens public registration on a
        // self-hosted instance without flipping `app.self_hosted`.
        if (to.name === 'register' && useFeatureFlag('allow_public_registration')) {
            return
        }
        if (to.name === 'register' && to.query?.email && to.query?.invite_token) {
            return
        }
        if (['ai-form-builder', 'features-ai-form-builder'].includes(to.name) && useFeatureFlag('ai_features')) {
            return
        }
        // Formy: when the self-hosted instance opts into public registration
        // (`FORMY_ALLOW_PUBLIC_REGISTRATION=true`), it is acting as a public
        // SaaS host, so its marketing surfaces (integrations, ai-form-builder,
        // guest-create, report-abuse) must remain reachable and indexable
        // instead of being 30x'd to `/`. Without this guard, every page that
        // opts into the `self-hosted` middleware silently 302s to `/`, which
        // (a) burns crawl budget, (b) drops the page out of Google's index,
        // and (c) breaks the canonical declared in our sitemap.
        if (useFeatureFlag('allow_public_registration')) {
            return
        }
        return navigateTo({ name: "index" })
    }
})
