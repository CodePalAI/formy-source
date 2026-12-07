/**
 * /developers/prefill: prefill parameters and field IDs, for developers.
 *
 * Sources (checked 2026-10-17): client/lib/forms/composables/useFormInitialization.js
 * (the order: an edit link, then a saved draft on the device, then URL
 * parameters, then field defaults; `key[]` arrays; values starting with `{`
 * parsed as JSON; checkbox and select normalisation), client/components/open/forms/OpenCompleteForm.vue
 * (`invite` removed; `auto_submit=true` submits on open, not on a PDF-based
 * form), client/components/pages/forms/show/FormAutomationReference.vue and
 * FieldOptions.vue (where IDs are shown; the sample values the product itself
 * uses for each type), client/components/pages/forms/show/AdvancedFormUrlSettingsPopover.vue,
 * api/app/Service/Forms/SubmissionAttribution.php, and the facts
 * /features/prefilled-links verified on 2026-10-16 (data/seo/prefilled-links.js:
 * unknown IDs are ignored and not saved, the lock is in the form and not in
 * the link, hidden fields keep the URL value). The capability page owns the
 * how-to for people; this page is the reference for code.
 * Brief and claims ledger: docs/seo/briefs/developers/_batch-2026-10-17.md.
 */

import { ATTRIBUTION } from '../facts.js'

const example = 'https://formy.co.il/forms/service-agreement?3f6c2a1e-8b4d-4c2f-9a71-1d2e3f4a5b6c=Dana+Cohen&8a1d4e2b-5c3f-4a6e-b7d8-9e0f1a2b3c4d=Package+2&c4b3a2d1-6e5f-4d7c-8b9a-0f1e2d3c4b5a=13000&5e6f7a8b-9c0d-4e1f-a2b3-c4d5e6f7a8b9=C-1042'

const build = `const url = new URL('https://formy.co.il/forms/service-agreement')
url.searchParams.set('3f6c2a1e-8b4d-4c2f-9a71-1d2e3f4a5b6c', 'דנה כהן')   // text
url.searchParams.set('c4b3a2d1-6e5f-4d7c-8b9a-0f1e2d3c4b5a', '13000')     // number
url.searchParams.append('9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a[]', 'Email') // multi-select
url.searchParams.append('9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a[]', 'SMS')
console.log(url.toString())`

export default {
  answer: [
    'A prefill link opens a Formy form with answers already in it: add each field\'s ID and value to the form\'s address as query parameters, `?<field ID>=<value>&<field ID>=<value>`. It works on every plan, Free included, needs no token, and the same IDs key the answers in webhooks, the automation endpoints and the SDK.',
    'For the people who send these links, and for locking or hiding a prefilled value without code, see [prefilled links](/features/prefilled-links). This page is the reference for building them in code.',
  ],
  facts: [
    { term: 'Format', detail: '`?<field ID>=<value>`, joined with `&`' },
    { term: 'Field IDs', detail: 'Usually UUIDs, one per field, stable for the field\'s life' },
    { term: 'Arrays', detail: '`<field ID>[]=a&<field ID>[]=b`' },
    { term: 'Unknown IDs', detail: 'Ignored, and not saved' },
    { term: 'Token', detail: 'None' },
    { term: 'Plans', detail: 'Every plan, Free included' },
  ],
  sections: [
    {
      id: 'field-ids',
      heading: 'Find a field\'s ID',
      blocks: [
        { p: 'Every field has an ID that does not change when you rename the field or move it. It is usually a UUID such as `3f6c2a1e-8b4d-4c2f-9a71-1d2e3f4a5b6c`. Four places show it:' },
        { list: [
          'The form\'s [[forms.show.nav.integrations]] tab, under [[forms.automation.title]]: every field that holds an answer, with its [[forms.automation.column_id]], a ready [[forms.automation.prefill_title]] built from your own fields, and a ready signing request.',
          'In the editor, a field\'s settings: [[editor.field_panel.field_identifier_integrations]], with [[editor.field_panel.copy_field_id]].',
          'The [[forms.show.nav.share]] tab\'s [[forms.share.url_prefill.cta]], which builds a link from values you type.',
          'By API: `GET /external/forms/{form}/fields` lists each field\'s `id`, `name` and `type`. See [Automation endpoints](/developers/automation#workspaces).',
        ] },
        { p: 'Layout blocks such as headings, text and page breaks have IDs too, but they hold no answer and cannot be prefilled.' },
      ],
    },
    {
      id: 'format',
      heading: 'The link format',
      blocks: [
        { code: example, lang: 'text' },
        { p: 'Encode values as any URL query does: build the link with your language\'s URL library rather than by hand, so spaces, Hebrew and `&` survive.' },
        { code: build, lang: 'javascript' },
        { list: [
          'A field that is not in the link keeps the value the form gives it: empty, or its default.',
          'An ID that names no field on the form changes nothing, and Formy does not save it with the response.',
          'The respondent can change any prefilled value unless the field is locked. See [locked and hidden fields](#locked).',
        ] },
      ],
    },
    {
      id: 'values',
      heading: 'Values for each field type',
      blocks: [
        { table: {
          caption: 'Prefill value formats',
          headers: ['Field type', 'Value', 'Example'],
          rows: [
            ['Text, email, URL, number', 'The value itself. Numbers without a thousands separator.', '`13000`'],
            ['Phone', 'The country\'s two-letter code, then the number in international format. Write `+` as `%2B`: a bare `+` in a query string reads as a space.', '`IL%2B972501234567`'],
            ['Single choice', 'The option\'s exact text. The option\'s ID also works.', '`Package+2`'],
            ['Multiple choice', 'The field ID with `[]`, once for each option.', '`ID[]=SEO&ID[]=PPC`'],
            ['Checkbox, toggle', '`true` or `false` (`1` and `0` work too).', '`true`'],
            ['Date', 'Year-month-day.', '`2026-11-01`'],
            ['Date and time', 'ISO 8601 with the offset from UTC, `+` written as `%2B`.', '`2026-09-01T09:30:00%2B03:00`'],
            ['Date range', 'Two dates, each with `[]` after the ID.', '`ID[]=2026-11-01&ID[]=2026-11-05`'],
            ['Time only', 'Hours and minutes.', '`09:30`'],
            ['Rating, scale, slider', 'A number within the field\'s range and steps.', '`4`'],
          ],
        } },
        { p: 'The share tab\'s link builder and the AI assistant do not put signatures, files, repeating groups, calculated fields or matrices in a link. A calculated field is always worked out from the answers, so a link cannot set it.' },
        { p: 'A select value that matches no option stays in the field, and the form does not submit until the respondent fixes it, so a mapping error shows up in front of the respondent rather than in a signed contract.' },
      ],
    },
    {
      id: 'locked',
      heading: 'Locked and hidden fields',
      blocks: [
        { table: {
          caption: 'Field states that matter for prefill',
          headers: ['Field state', 'The respondent', 'Saved with the response'],
          rows: [
            ['Normal', 'Sees the value and can change it.', 'Their final value'],
            ['[[editor.field_state.disabled]]', 'Sees the value and cannot change it in the form.', 'The value from the link'],
            ['[[editor.field_state.hidden]]', 'Does not see the field.', 'The value from the link'],
          ],
        } },
        { p: 'Both states are on every plan. Neither keeps a value secret or proves it came from you: it is in the link, where whoever holds it can read and edit it before opening the form. For a price or terms that must not change, send a [signing request](/developers/signing-requests), which stores the values on the document before anyone opens it.' },
      ],
    },
    {
      id: 'order',
      heading: 'Which value wins',
      blocks: [
        { p: 'When a form opens, Formy fills it from the first of these that applies, in order:' },
        { steps: [
          'An edit link for an existing response: the response\'s saved answers.',
          'A draft saved on this device, when the form saves unfinished answers in the browser and the respondent has one. The link\'s values are then not applied at all.',
          'The link\'s parameters.',
          'Each field\'s own default value, set in the editor, for fields that are still empty.',
        ] },
        { p: 'So a respondent who opened the form before and left a draft sees their draft, not your new values. Test your links in a private browser window.' },
      ],
    },
    {
      id: 'reserved',
      heading: 'Parameters that are not fields',
      blocks: [
        { table: {
          caption: 'Query parameters with their own meaning',
          headers: ['Parameter', 'What it does'],
          rows: [
            ['`auto_submit=true`', 'Submits the form as soon as it opens, with the values in the link, as the [[forms.show.nav.share]] tab\'s advanced setting does. Validation still applies. It does nothing on a form built on a PDF document.'],
            ['`utm_source`, `gclid` and the other campaign parameters', `Recorded as the response's campaign attribution, never as answers. Formy records ${ATTRIBUTION.parameters.length} of them; see [the attribution field](/developers/webhooks#attribution).`],
            ['`invite`', 'Identifies an invitation from bulk send. Leave it as Formy wrote it.'],
          ],
        } },
      ],
    },
    {
      id: 'embedded',
      heading: 'Prefill an embedded form',
      blocks: [
        { p: 'Put the parameters in the iframe\'s `src`. To fill fields after the page loads, for example from what the visitor typed elsewhere on your page, wait for the SDK\'s `ready` event and call `setField` or `setFields` with the same IDs and values. See the [embed SDK](/developers/embed#methods).' },
        { code: '<iframe id="service-agreement" style="border:none;width:100%;"\n  src="https://formy.co.il/forms/service-agreement?5e6f7a8b-9c0d-4e1f-a2b3-c4d5e6f7a8b9=C-1042"></iframe>\n<script src="https://formy.co.il/widgets/formy-sdk.min.js"></script>', lang: 'html' },
      ],
    },
  ],
  faq: [
    {
      question: 'What is the prefill URL format for a Formy form?',
      answer: 'The form\'s address, then ? and pairs of field ID and value joined with &: https://formy.co.il/forms/<slug>?<field ID>=<value>&<field ID>=<value>. Multiple-choice fields take one <field ID>[]=<option> pair per option.',
    },
    {
      question: 'Do field IDs change when I edit the form?',
      answer: 'No. A field keeps its ID when you rename it, move it or change its settings. A field you delete and add again gets a new ID, so update your links and mappings after replacing a field.',
    },
    {
      question: 'Can a prefilled value be kept from the respondent?',
      answer: 'A hidden field is not shown, but its value is in the link, which the respondent holds and can read. Use prefill only for values the respondent may see; keep secrets out of links.',
    },
    {
      question: 'Is there a limit to how many fields a link can prefill?',
      answer: 'Formy sets none; the practical limit is the length of a URL that browsers, email clients and messaging apps pass along intact. For many values, or values that must not change, a signing request carries up to 200 of them in a request body instead.',
    },
  ],
  related: [
    { to: '/features/prefilled-links', label: 'Prefilled links', text: 'Personal links for each client, locked and hidden values, without code.' },
    { to: '/developers/signing-requests', label: 'Signing requests', text: 'Values that must not change, stored on the document.' },
    { to: '/developers/embed', label: 'Embed SDK', text: 'setField and setFields on an embedded form.' },
  ],
}
