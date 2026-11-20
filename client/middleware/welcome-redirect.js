/**
 * Compatibility redirect for the retired onboarding launchpad.
 *
 * `/welcome` used to collect a first-form description and hand it to
 * `/forms/create?base=ai`, which asked for the same thing again in a better
 * editor. Two screens, two loading states and a handoff to reach a page that
 * could have been the destination in the first place — so the wizard absorbed
 * it, and this route survives only for the links that outlived it: bookmarked
 * signup redirects, emails, and tabs left open across the deploy.
 *
 * Written as middleware rather than a redirecting page so the decision happens
 * before anything renders — on the server it is a real 301, on the client a
 * router replacement, and in neither case does an empty component flash first.
 *
 * Auth is deliberately not checked here. `/forms/create` guards itself, and
 * letting it do so means a signed-out visitor stores *that* as their intended
 * URL, rather than being sent back through this redirect a second time.
 */
import { normalizeTemplateSlug, normalizeTemplateRef } from '~/lib/auth/template-intent'

export default defineNuxtRouteMiddleware((to) => {
  const template = normalizeTemplateSlug(to.query.template)
  const templateRef = normalizeTemplateRef(to.query.ref)

  // `ref=welcome` was this page naming itself as the referrer. With the page
  // gone the attribution describes nothing, so it is not forwarded. Everything
  // else the old launchpad put in the URL went with it: no other parameter
  // there named a destination. In particular there is no `prompt` to carry —
  // the launchpad handed its draft to the composer through module scope, never
  // through the query string, so no prompt-bearing `/welcome` link was ever
  // issued and none can be stranded here.
  const query = {
    ...(template ? { template } : {}),
    ...(template && templateRef && templateRef !== 'welcome' ? { ref: templateRef } : {}),
  }

  return navigateTo(
    { name: 'forms-create', ...(Object.keys(query).length ? { query } : {}) },
    { replace: true, redirectCode: 301 },
  )
})
