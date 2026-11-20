/**
 * @fileoverview The capabilities the form assistant answers from by retrieval,
 * one module per part of the product. Each entry follows the format described
 * at the top of `client/data/capabilities.js`; `capabilities` appends these to
 * the entries that live there.
 */
import { accountCapabilities } from './account.js'
import { designCapabilities } from './design.js'
import { integrationsCapabilities } from './integrations.js'
import { lifecycleCapabilities } from './lifecycle.js'
import { privacyCapabilities } from './privacy.js'
import { responsesCapabilities } from './responses.js'
import { sharingCapabilities } from './sharing.js'
import { signingCapabilities } from './signing.js'

export const knowledgeCapabilities = [
  ...signingCapabilities,
  ...sharingCapabilities,
  ...designCapabilities,
  ...responsesCapabilities,
  ...integrationsCapabilities,
  ...lifecycleCapabilities,
  ...accountCapabilities,
  ...privacyCapabilities,
]

export default knowledgeCapabilities
