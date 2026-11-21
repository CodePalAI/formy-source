/**
 * /developers/embed: embedding a Formy form and controlling it with the
 * JavaScript SDK, plus the partner-only editor embed.
 *
 * Sources (checked 2026-10-17): client/components/pages/forms/show/EmbedCode.vue
 * (the snippet the share tab hands out; the SDK when upstream_v2.sdk_bridge is
 * on, which the live feature flags report as true), client/public/widgets/formy-sdk.js
 * (discovery, handshake, events, methods, timeouts, init options, the legacy
 * `form-submitted` relay), client/lib/sdk/useSdkBridge.js and
 * sdkBridgeMessaging.js (the iframe side: what each event carries, origin
 * locking, the token check), client/components/open/forms/OpenCompleteForm.vue
 * (submitStart, submit, submitError, reset), client/lib/forms/composables/useFormManager.js
 * (the legacy message every embedded submission also posts), client/server/plugins/embeddable.js
 * (only /forms/<slug> may be framed by any site; other pages only by Formy and
 * allowlisted partners), docs/embedding/editor-embed.mdx. A scratch run of the
 * SDK in JSDOM on 2026-10-17 confirmed that one submission emits `submit`
 * twice (the legacy relay and the bridge event).
 * Size: formy-sdk.min.js served from formy.co.il, 10,682 bytes compressed.
 * Brief and claims ledger: docs/seo/briefs/developers/_batch-2026-10-17.md.
 */

import { ATTRIBUTION, LEGACY_EMBED_URL, SDK, SDK_URL } from '../facts.js'
import { DEVELOPER_FIGURES } from '../figures.js'

const snippet = `<iframe style="border:none;width:100%;" id="service-agreement" src="https://formy.co.il/forms/service-agreement"></iframe><script src="${SDK_URL}"></script>`

const listen = `<script>
  // Every embedded form on the page:
  formy.on('ready', ({ form, currentPage }) => {
    console.log('ready', form.slug, 'page', currentPage.index + 1, 'of', currentPage.total)
  })

  // One form, by its iframe id or slug:
  const form = formy.get('service-agreement')
  form.on('submitError', ({ errors }) => console.warn(errors))

  let sent = false
  form.on('submit', ({ data }) => {
    if (sent) return // see "submit fires twice" below
    sent = true
    window.dataLayer?.push({ event: 'formy_submit', form: 'service-agreement' })
  })
</script>`

const commands = `const form = formy.get('service-agreement')

await form.setField('3f6c2a1e-8b4d-4c2f-9a71-1d2e3f4a5b6c', 'Dana Cohen')
await form.setFields({
  '7b1e9c40-2d3a-4f5b-8c6d-0e1f2a3b4c5d': 'dana@example.com',
  '8a1d4e2b-5c3f-4a6e-b7d8-9e0f1a2b3c4d': 'Package 2',
})

form.getData()            // the answers as last reported by the form
await form.nextPage()
await form.submit()`

export default {
  answer: [
    `To embed a Formy form, paste two lines: an \`<iframe>\` with the form, and the script \`${SDK_URL}\`. The script resizes the frame to its content and gives your page \`window.formy\`, an SDK to listen to the form's events (\`ready\`, \`submit\`, \`submitError\` and seven more) and to fill, navigate and submit it from your own code.`,
    'Embedding works on every plan and needs no token: the SDK talks to the form inside the frame, never to the API. For what embedding means for the people filling the form, see [embedded forms](/features/embed-forms).',
  ],
  facts: [
    { term: 'Script', detail: `\`${SDK_URL}\`` },
    { term: 'Global', detail: '`window.formy` (also `window.opnform`)' },
    { term: 'Size', detail: 'About 11 KB compressed, no dependencies' },
    { term: 'Events', detail: SDK.events.map((e) => `\`${e}\``).join(', ') },
    { term: 'Auth', detail: 'None: it talks to the iframe only' },
    { term: 'Plans', detail: 'Every plan, Free included' },
  ],
  sections: [
    {
      id: 'snippet',
      heading: 'The embed code',
      blocks: [
        { p: 'In the form\'s [[forms.show.nav.share]] tab, [[ui:embed_section]] gives you the code to copy. For a form at `formy.co.il/forms/service-agreement` it is:' },
        { figure: DEVELOPER_FIGURES.embedSection },
        { code: snippet, lang: 'html' },
        { list: [
          'The iframe\'s `id` is the form\'s slug. The SDK finds every iframe on the page whose address contains `/forms/`, so a second form needs only its own iframe.',
          'A form in the [[editor.presentation.focused_label]] style, one question at a time, gets a fixed height of 700 pixels, at most 90% of the window, instead of growing with its content.',
          'Add [prefill parameters](/developers/prefill) to the iframe\'s `src` to open it with answers filled in.',
          `Self-hosted installs with the SDK switched off hand out the older \`${LEGACY_EMBED_URL}\` with \`initEmbed()\` instead; \`initEmbed\` still works with the SDK.`,
          'The popup embed ("as a popup" in the same section) is a different snippet with its own script and is not covered by this page.',
        ] },
      ],
    },
    {
      id: 'events',
      heading: 'Events',
      blocks: [
        { p: 'Listen to every form on the page with `formy.on(event, handler)`, or to one with `formy.get(idOrSlug).on(...)`. `once` listens a single time, `off` removes a handler, and `on` also takes an array of event names. Every payload carries `form: { slug, id }` as well as the fields below.' },
        { code: listen, lang: 'html' },
        { table: {
          caption: 'Events an embedded Formy form emits',
          headers: ['Event', 'When', 'Payload'],
          rows: [
            ['`ready`', 'The form has loaded.', '`slug`, `id`, `data`, `currentPage: { index, total }`, `darkMode`'],
            ['`dataChange`', 'An answer changed.', '`data`, `changedField`, `previousValue`, `newValue`'],
            ['`pageChange`', 'The respondent moved between pages.', '`fromPage`, `toPage`, `currentPage`, `totalPages` (pages count from 0)'],
            ['`nextPage`, `previousPage`', 'The same move, by direction.', '`currentPage`, `totalPages`'],
            ['`error`', 'The form shows validation errors.', '`errors`, keyed by field ID'],
            ['`submitStart`', 'The respondent pressed submit.', 'nothing more'],
            ['`submit`', 'Formy accepted the response.', '`data`, and `completionTime` (seconds) or `submissionId` when known: see below'],
            ['`submitError`', 'Formy refused the response.', '`errors`, keyed by field ID, or `{ general }`'],
            ['`reset`', 'The form was cleared to start again.', 'nothing more'],
          ],
        } },
        { h3: 'submit fires twice' },
        { p: 'On formy.co.il one submission currently emits `submit` twice. The first relays the message every embedded form posts to its parent page: its `form.id` is the form\'s number, and it carries `completionTime`, the seconds the respondent spent. The second comes through the SDK channel: its `form.id` is the iframe\'s id, and it carries `submissionId` when the form returns one. Guard your handler, as the example above does, so a conversion is counted once.' },
        { p: '`submissionId` is the response\'s public ID, and it is present only when the form saves a response before answering (forms that let respondents edit their response, for example). Do not build on it as a key; for a record of every response, use a [webhook](/developers/webhooks).' },
      ],
    },
    {
      id: 'methods',
      heading: 'Methods',
      blocks: [
        { code: commands, lang: 'javascript' },
        { table: {
          caption: 'SDK methods on a form instance (formy.get(...))',
          headers: ['Method', 'What it does'],
          rows: [
            ['`setField(id, value)`, `setFields({ id: value })`', 'Fill answers, by field ID. Values follow the [prefill formats](/developers/prefill#values).'],
            ['`clearField(id)`, `clearAll()`', 'Empty one answer, or all of them.'],
            ['`getData()`, `getField(id)`', 'The answers as the form last reported them (synchronous).'],
            ['`getErrors()`, `getError(id)`, `hasError(id)`', 'The validation errors last reported.'],
            ['`isFieldVisible(id)`', 'Resolves to `{ visible }`, after conditional logic.'],
            ['`nextPage()`, `previousPage()`, `goToPage(index)`', 'Move between pages.'],
            ['`getCurrentPage()`, `canGoNext()`, `canGoPrevious()`', 'Where the respondent is (synchronous).'],
            ['`submit()`, `reset()`, `focusFirstError()`', 'Submit, start again, or scroll to the first error.'],
            ['`setDarkMode(true | false | \'auto\')`, `toggleDarkMode()`, `isDarkMode()`', 'Switch the form\'s colour scheme.'],
            ['`isReady()`', 'Whether `ready` has arrived.'],
          ],
        } },
        { p: `Commands return promises. A command waits for the handshake (up to ${SDK.handshakeTimeoutMs / 1000} seconds after the frame loads) and then for the form to answer (up to ${SDK.commandTimeoutMs / 1000} seconds), and rejects with an error after either. \`setTheme\` exists but is not implemented, and its promise rejects.` },
        { p: 'Call `formy.init({ autoResize, preventRedirect, onReady })` to change the defaults: `autoResize: false` stops the frame from growing with its content, `preventRedirect: true` stops the SDK from sending the whole page to the form\'s after-submission address, and `onReady(forms)` runs once every form on the page is ready.' },
      ],
    },
    {
      id: 'security',
      heading: 'Security: the handshake and the origin lock',
      blocks: [
        { list: [
          'For each iframe it finds, the SDK sends a handshake with a random token. The form answers only that token, and only to the page that framed it, and it locks onto that page\'s origin from then on.',
          'The SDK accepts events only from its own iframe\'s window and origin, so another frame on the page cannot fake a `submit`.',
          'Commands such as `setField` carry the token. The form refuses a command without it.',
          'After a submission, the SDK follows the form\'s after-submission address only if it is an `http` or `https` URL, so a form owner cannot run script on your page.',
          'Only the public form page, `formy.co.il/forms/<slug>`, can be framed by any site. The dashboard and the editor send `frame-ancestors` that allow only Formy itself and approved partners.',
        ] },
      ],
    },
    {
      id: 'attribution',
      heading: 'Campaign parameters from your page',
      blocks: [
        { p: `During the handshake the SDK passes the campaign parameters of your page's own URL to the form: the ${ATTRIBUTION.parameters.length} UTM and click-ID parameters Formy records (\`utm_source\`, \`gclid\`, \`fbclid\` and the rest). So a visitor who reached your landing page from an ad is attributed to that ad, although the form is in a frame, and the [webhook payload](/developers/webhooks#attribution) carries them as \`attribution\`.` },
      ],
    },
    {
      id: 'limits',
      heading: 'What an embedded form cannot do',
      blocks: [
        { list: [
          'Use the camera. The embed code has no `allow="camera"`, so the [barcode scanner field](/features/barcode-scanner-field) does not work in an embed. Link to the form instead.',
          'Load your GA4, Meta Pixel or GTM. [Conversion tracking](/features/conversion-tracking) never runs inside an embed; measure from your own page with the SDK\'s events.',
          'Create the iframe for you on another site. `formy.create()` builds the frame with a relative address, so it only works on Formy\'s own pages. Paste the iframe yourself.',
          'Reach the API. The SDK never sees your token and cannot read other responses.',
        ] },
      ],
    },
    {
      id: 'editor',
      heading: 'Embedding the form editor',
      blocks: [
        { p: 'The editor itself can be embedded in a partner\'s product, such as a CMS, only for partners Formy has approved: other sites are refused by the editor\'s `frame-ancestors`. An approved embed posts `formSaved`, `formDeleted` and `navigateBack` events to the parent page, in messages of type `opnform:editor:event`, and the iframe address can pin them to the parent with `_sdkParentOrigin`. To ask about partner access, write to [support@formy.co.il](mailto:support@formy.co.il).' },
      ],
    },
  ],
  faq: [
    {
      question: 'How do I know when someone submitted an embedded Formy form?',
      answer: 'Listen for the submit event: formy.on(\'submit\', handler). It fires when Formy accepts the response, with the answers in data. It currently fires twice for one submission, so guard the handler. For a server-side record of every response, add a webhook as well.',
    },
    {
      question: 'Can I prefill an embedded form from my page?',
      answer: 'Yes, in two ways: put prefill parameters in the iframe\'s src, or call setField or setFields after the ready event. Both take field IDs, which the form\'s integrations tab lists under "אוטומציה ו-API".',
    },
    {
      question: 'Does the SDK need jQuery or a build step?',
      answer: 'No. It is one script of about 11 KB compressed, served from formy.co.il, with no dependencies. Load it after the iframe; it finds the form by itself.',
    },
    {
      question: 'Can I embed a Formy form in WordPress, Wix or another site builder?',
      answer: 'Yes, wherever you can paste HTML: an HTML or embed block takes the iframe and the script. Some builders strip script tags; the iframe alone still shows the form, without auto-resizing or the SDK.',
    },
  ],
  related: [
    { to: '/developers/prefill', label: 'Prefill and field IDs', text: 'Open the embed with answers filled in.' },
    { to: '/developers/webhooks', label: 'Webhooks', text: 'A server-side record of every response.' },
    { to: '/features/embed-forms', label: 'Embedded forms', text: 'The embed from the respondent\'s side, without code.' },
  ],
}
