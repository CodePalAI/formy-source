'use strict';

/**
 * Where Formy's API lives.
 *
 * The one place the host appears. This app is the public Formy app on Zapier
 * and talks to formy.co.il only: a self-hosted Formy connects to Zapier through
 * its Webhook integration instead (see README.md).
 *
 * Nginx strips the `/api` prefix before Laravel sees a request, which is why
 * `api/routes/api-external.php` reads `external/...` while this file reads
 * `/api/external/...`.
 */
const FORMY_API = 'https://formy.co.il/api';

const external = (path) => `${FORMY_API}/external${path}`;

const openForm = (formId) => `${FORMY_API}/open/forms/${encodeURIComponent(formId)}`;

const formFieldsUrl = (formId) => external(`/forms/${encodeURIComponent(formId)}/fields`);

const isFormyUrl = (url) => typeof url === 'string' && url.startsWith(`${FORMY_API}/`);

module.exports = { FORMY_API, external, openForm, formFieldsUrl, isFormyUrl };
