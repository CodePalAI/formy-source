import integrationsList from '~/data/forms/integrations.json'
import { isolate } from '~/lib/bidi.js'

/**
 * Resolve an integration's record component from the *unfiltered* registry.
 *
 * `availableIntegrations` drops any entry whose `integrations.<key>` feature
 * flag is off, which is how the Morning kill switch removes the settings UI.
 * A record component must not disappear with it: it shows what the integration
 * already did, and for Morning that means tax documents that cannot be edited
 * or deleted, plus the only reconcile and link controls in the product — the
 * sole exit from an `uncertain` row. The incident that makes an operator flip
 * the switch is exactly the incident that creates those rows, so the recovery
 * screen has to outlive the switch. The matching API endpoints are outside the
 * availability gate for the same reason.
 *
 * @param {string} integrationId
 * @returns {string|null}
 */
export function integrationRecordComponent (integrationId) {
  if (!integrationId) return null

  return integrationsList?.[integrationId]?.record_component ?? null
}

/**
 * One integration's display name, from the *unfiltered* registry.
 *
 * Reads past the availability gate for the same reason as the record component
 * above: a screen that reports what an integration did has to be able to name
 * one whose feature flag is off. Falls back to the id so an unknown integration
 * stays identifiable rather than blank.
 *
 * @param {string} integrationId
 * @returns {string}
 */
export function integrationName (integrationId) {
  if (!integrationId) return ''

  return integrationsList?.[integrationId]?.name ?? integrationId
}

/**
 * A display-ready list of integration names, for messages *about* integrations
 * rather than for the integration list itself.
 *
 * Each name is bidi-isolated because the registry mixes scripts — `Zapier` and
 * `מורנינג (חשבונית ירוקה)` in one comma-separated list, inside an RTL
 * sentence, otherwise reach the screen in an order nobody wrote.
 *
 * @param {string[]} integrationIds
 * @returns {string} comma-separated names, or '' when there are none
 */
export function integrationNameList (integrationIds) {
  if (!Array.isArray(integrationIds)) return ''

  return integrationIds
    .map((id) => isolate(integrationName(id)))
    .join(', ')
}
