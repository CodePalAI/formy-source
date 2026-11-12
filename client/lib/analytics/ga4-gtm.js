import { GA4_CONTRACT, GA4_DATA_LAYER_EVENT, GA4_EVENT_NAMES, GA4_MEASUREMENT_ID } from './ga4.js'

const prefix = 'Formy GA4 - '
const field = (key) => `{{${prefix}${key}}}`
const parameter = (key, value, type = 'template') => ({ type, key, value })
const settings = (values) => Object.entries(values).map(([key, value]) => ({
  type: 'map',
  map: [parameter('parameter', key), parameter('parameterValue', value)],
}))
const condition = (left, right, type = 'equals') => ({
  type,
  parameter: [parameter('arg0', left), parameter('arg1', right)],
})
const consentSettings = {
  consentStatus: 'needed',
  consentType: { type: 'list', list: [{ type: 'template', value: 'analytics_storage' }] },
}

// Native GTM resource definitions only. Installation uses an isolated workspace;
// this module deliberately contains no credentials or publishing side effects.
export function ga4GtmResources() {
  const keys = [
    'contract', 'epoch', 'measurement_id', 'event_name', 'page_location',
    'page_title', 'page_referrer', 'content_group', 'method', 'fields_count',
    'campaign_source', 'campaign_medium', 'campaign_name',
    'journey_version', 'tool_id', 'workflow_id', 'placement', 'output_format',
    'blocked_reason', 'source_family',
  ]
  const variables = keys.map(key => ({
    name: `${prefix}${key}`,
    type: 'v',
    parameter: [
      parameter('name', `formy_analytics_${key}`),
      parameter('dataLayerVersion', '2', 'integer'),
      parameter('setDefaultValue', 'false', 'boolean'),
    ],
  }))
  for (const [key, name] of [['live_allowed', 'formyAnalyticsAllowed'], ['live_epoch', 'formyAnalyticsEpoch']]) {
    variables.push({ name: `${prefix}${key}`, type: 'j', parameter: [parameter('name', name)] })
  }
  variables.push({
    name: `${prefix}current epoch`,
    type: 'jsm',
    parameter: [parameter('javascript', `function() { return ${field('epoch')} === ${field('live_epoch')}; }`)],
  })
  variables.push({
    name: `${prefix}safe event settings`,
    type: 'gtes',
    parameter: [{
      type: 'list',
      key: 'eventSettingsTable',
      list: settings({
        page_location: field('page_location'),
        page_title: field('page_title'),
        page_referrer: field('page_referrer'),
        content_group: field('content_group'),
        method: field('method'),
        fields_count: field('fields_count'),
        campaign_source: field('campaign_source'),
        campaign_medium: field('campaign_medium'),
        campaign_name: field('campaign_name'),
        measurement_version: GA4_CONTRACT,
        journey_version: field('journey_version'),
        tool_id: field('tool_id'),
        workflow_id: field('workflow_id'),
        placement: field('placement'),
        output_format: field('output_format'),
        blocked_reason: field('blocked_reason'),
        source_family: field('source_family'),
      }),
    }],
  })

  return {
    variables,
    trigger: {
      name: `${prefix}consented application events`,
      type: 'customEvent',
      customEventFilter: [condition('{{_event}}', GA4_DATA_LAYER_EVENT)],
      filter: [
        condition(field('contract'), GA4_CONTRACT),
        condition(field('measurement_id'), GA4_MEASUREMENT_ID),
        condition(field('event_name'), `^(${GA4_EVENT_NAMES.join('|')})$`, 'matchRegex'),
        condition(field('live_allowed'), 'true'),
        condition(field('current epoch'), 'true'),
      ],
    },
    googleTag(triggerId) {
      return {
        name: `${prefix}Google tag`,
        type: 'googtag',
        tagFiringOption: 'oncePerEvent',
        consentSettings,
        firingTriggerId: [triggerId],
        priority: { type: 'integer', value: '10' },
        parameter: [
          parameter('tagId', GA4_MEASUREMENT_ID),
          {
            type: 'list', key: 'configSettingsTable',
            list: settings({
              send_page_view: 'false',
              page_location: field('page_location'),
              page_title: field('page_title'),
              page_referrer: field('page_referrer'),
              allow_google_signals: 'false',
              allow_ad_personalization_signals: 'false',
              cookie_domain: 'formy.co.il',
              cookie_flags: 'SameSite=Lax;Secure',
            }),
          },
        ],
      }
    },
    eventTag(triggerId) {
      return {
        name: `${prefix}measured outcomes`,
        type: 'gaawe',
        tagFiringOption: 'oncePerEvent',
        consentSettings,
        firingTriggerId: [triggerId],
        // Async setup-tag sequencing would read the next event's data-layer
        // values. Priority queues config first without deferring this snapshot.
        parameter: [
          parameter('measurementIdOverride', GA4_MEASUREMENT_ID),
          parameter('eventName', field('event_name')),
          parameter('eventSettingsVariable', field('safe event settings')),
          parameter('sendEcommerceData', 'false', 'boolean'),
        ],
      }
    },
  }
}
