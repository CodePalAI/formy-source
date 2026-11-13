'use strict';

/**
 * English messages for Formy's refusals.
 *
 * Formy's API answers in Hebrew only, and Zapier requires every message its
 * users see to be in English. So the app never passes Formy's message through:
 * it decides what to say from the HTTP status, and from the `type` and `code`
 * Formy adds to the refusals an automation can act on.
 */

const TOKEN_DOCS = 'https://formy.co.il/developers/api#tokens';

const ABILITIES = 'workspaces-read, forms-read, forms-write and manage-integrations';

// `code`s Formy returns: CreateSigningRequestController::refuse() and
// FormRevisionException.
const CODE_MESSAGES = {
  no_recipient_step:
    "This form has no signing round, so there is nobody to send the document to. In Formy, turn on the form's signing round and add a step that takes its recipient from an email field.",
  routes_nowhere:
    "Formy could not tell who should sign: a step in the form's signing round has no address to send to. Check every step of the signing round in Formy.",
  protected_entry_point_inactive:
    'This form collects protected signing evidence, which cannot be started from an automation. Send it from Formy instead.',
  form_revision_conflict:
    'The document changed in Formy while it was being sent, so nothing was sent. Run this step again.',
  form_revision_required:
    'Formy did not receive the version of the document to send, so nothing was sent. Please report this to support@formy.co.il.',
  form_revision_invalid:
    'Formy did not recognise the version of the document to send, so nothing was sent. Run this step again.',
};

// The first segment of each key in a Laravel validation error.
const VALIDATION_MESSAGES = {
  email: 'The signer email is not a valid email address.',
  data: 'Some prefilled answers could not be used: a value was mapped to a field that is no longer on the form, or a value does not fit its field. Check the answer fields of this step against the form in Formy.',
  signing_document_type:
    'Formy does not send this type of document for electronic signature. Documents the law requires to be signed in a particular way, such as wills, have to be signed another way.',
  form_id: 'Formy could not find that form. Choose the form again.',
  workspace_id: 'Formy could not find that workspace. Choose the workspace again.',
  hookUrl: 'Formy did not accept the address Zapier gave this Zap. Turn the Zap off and on again.',
};

const bodyOf = (response) => {
  if (response.data && typeof response.data === 'object') {
    return response.data;
  }

  try {
    const parsed = JSON.parse(response.content);

    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (error) {
    return {};
  }
};

const retryAfterSeconds = (response, fallback) => {
  const header =
    response.headers && typeof response.headers.get === 'function'
      ? response.headers.get('retry-after')
      : null;
  const seconds = Number.parseInt(header, 10);

  return Number.isFinite(seconds) && seconds > 0 ? seconds : fallback;
};

/**
 * The error to throw for a Formy response with a 4xx or 5xx status.
 */
const describeFailure = (response, z) => {
  const { status } = response;
  const body = bodyOf(response);
  const code = typeof body.code === 'string' ? body.code : null;

  if (status === 401) {
    // Pauses the user's Zaps and asks them to reconnect, which is the only
    // fix for a deleted or replaced token.
    return new z.errors.ExpiredAuthError(
      `Formy no longer accepts this API token: it was deleted or replaced. Reconnect Formy with a new token ([how to create one](${TOKEN_DOCS})).`,
    );
  }

  if (status === 429) {
    if (code === 'invite_cap_reached') {
      return new z.errors.ThrottledError(
        'This Formy workspace reached its hourly limit of signing invitations, so nothing was sent yet. Zapier will run this step again when the limit resets.',
        retryAfterSeconds(response, 3600),
      );
    }

    return new z.errors.ThrottledError(
      'Formy limits each account to 60 requests a minute through this app. Zapier will run this step again shortly.',
      retryAfterSeconds(response, 60),
    );
  }

  if (code && CODE_MESSAGES[code]) {
    return new z.errors.Error(CODE_MESSAGES[code], code, status);
  }

  if (status === 403) {
    if (body.type === 'plan_limit') {
      return new z.errors.Error(
        body.code === 'signed_submissions'
          ? "This Formy workspace has used its signed-document allowance for this period, so nothing was sent. Upgrade the workspace's plan in Formy, or wait for the allowance to renew."
          : "This Formy workspace's plan does not include this. Upgrade the plan in Formy to use it.",
        'PlanLimit',
        status,
      );
    }

    return new z.errors.Error(
      `Formy refused this request. Either the API token is missing an ability this step needs (a token for this app needs ${ABILITIES}), or your role in the workspace does not allow it: read-only members cannot change forms or their integrations.`,
      'Forbidden',
      status,
    );
  }

  if (status === 404) {
    if (body.type === 'integration_unavailable') {
      return new z.errors.Error(
        "Formy's Zapier app is not available for this Formy account yet. To join the early access, write to support@formy.co.il.",
        'IntegrationUnavailable',
        status,
      );
    }

    return new z.errors.Error(
      'Formy could not find that form for this API token. Either it was deleted, or the token belongs to an account that cannot see it.',
      'NotFound',
      status,
    );
  }

  if (status === 422) {
    const keys = body.errors && typeof body.errors === 'object' ? Object.keys(body.errors) : [];
    const messages = [
      ...new Set(keys.map((key) => VALIDATION_MESSAGES[key.split('.')[0]]).filter(Boolean)),
    ];

    return new z.errors.Error(
      messages.length > 0
        ? messages.join(' ')
        : 'Formy did not accept the values sent. Check the fields of this step.',
      'InvalidData',
      status,
    );
  }

  if (status >= 500) {
    return new z.errors.Error(
      'Formy could not complete the request because of a problem on its side. Try again in a few minutes.',
      'ServerError',
      status,
    );
  }

  return new z.errors.Error(`Formy refused the request (HTTP ${status}).`, 'Refused', status);
};

module.exports = {
  ABILITIES,
  CODE_MESSAGES,
  TOKEN_DOCS,
  VALIDATION_MESSAGES,
  describeFailure,
};
