export type FormyErrorBody = {
  type?: unknown;
  code?: unknown;
  errors?: Record<string, unknown>;
};

export type MappedFormyError = {
  message: string;
  hint?: string;
};

const hasErrorKey = (body: FormyErrorBody | undefined, key: string): boolean => Boolean(body?.errors && Object.prototype.hasOwnProperty.call(body.errors, key));

export function mapFormyError(status?: number, body?: unknown, headers: Record<string, string | string[] | undefined> = {}): MappedFormyError {
  if (status === undefined) {
    return {
      message: 'Could not reach Formy',
      hint: 'Check the Base URL in the credential and that the server is reachable.',
    };
  }

  const response = body && typeof body === 'object' ? (body as FormyErrorBody) : undefined;
  const code = typeof response?.code === 'string' ? response.code : undefined;
  const type = typeof response?.type === 'string' ? response.type : undefined;

  if (status === 401) {
    return {
      message: 'Formy did not accept the API token',
      hint: 'Check the token in the credential, or create a new one in Formy under Settings › API.',
    };
  }
  if (status === 403 && type === 'plan_limit') {
    return {
      message: 'This Formy workspace has used up its signed-document allowance',
      hint: 'Upgrade the plan or wait for the allowance to renew, then run the step again.',
    };
  }
  if (status === 403) {
    return {
      message: 'The API token is not allowed to do this',
      hint: 'Give the token the abilities this step needs (workspaces-read, forms-read, forms-write, manage-integrations). A read-only member of the workspace cannot change forms.',
    };
  }
  if (status === 404) {
    return {
      message: 'Formy could not find this form, or the token cannot see it',
      hint: "Check the form, and that the token belongs to a member of the form's workspace.",
    };
  }
  if (status === 412) {
    return {
      message: 'The form changed in Formy while the document was being sent, so nothing was sent',
      hint: 'Run the step again to send the current version.',
    };
  }
  if (status === 428) {
    return {
      message: "Formy needs the form's current version before it sends a document",
      hint: 'Run the step again.',
    };
  }
  if (status === 422) {
    if (code === 'no_recipient_step') {
      return {
        message: 'This form has no signing round, so there is nobody to send the document to',
        hint: 'In Formy, add a signing step whose recipient comes from an email field of the form.',
      };
    }
    if (code === 'routes_nowhere') {
      return {
        message: "A step of the form's signing round has no address to send to",
        hint: 'In Formy, give every signing step a recipient.',
      };
    }
    if (code === 'protected_entry_point_inactive') {
      return {
        message: 'This form collects protected signing evidence, which Formy does not start from an automation',
        hint: 'Send this document from Formy itself.',
      };
    }
    if (code === 'form_not_public') {
      return { message: 'The form is not published', hint: 'Publish the form in Formy, then run the step again.' };
    }
    if (code === 'form_closed') {
      return { message: 'The form is closed', hint: 'Reopen the form in Formy, then run the step again.' };
    }
    if (code === 'form_revision_invalid') {
      return { message: 'Formy did not accept the form version', hint: 'Run the step again.' };
    }
    if (hasErrorKey(response, 'hookUrl')) {
      return {
        message: 'Formy only sends submissions to a public HTTPS address',
        hint: "The automation platform's webhook URL must be public and use HTTPS (for self-hosted Activepieces, set AP_FRONTEND_URL to its public HTTPS address).",
      };
    }
    if (hasErrorKey(response, 'email')) {
      return { message: 'The signer email is not a valid email address', hint: "Check the value mapped to 'Signer Email'." };
    }
    if (hasErrorKey(response, 'data')) {
      return {
        message: 'A prefilled answer names a field that is not on this form, or holds a value the document cannot show',
        hint: 'Remove that answer or change its value. Values must be text, numbers, true/false or a list.',
      };
    }
    if (hasErrorKey(response, 'signing_document_type')) {
      return {
        message: 'Formy does not sign this kind of document electronically',
        hint: 'Collect it without signatures, or use a different form.',
      };
    }
    return { message: 'Formy refused the request', hint: 'Check the values in this step.' };
  }
  if (status === 429 && code === 'invite_cap_reached') {
    const retryAfter = headers['retry-after'] ?? headers['Retry-After'];
    const retryText = Array.isArray(retryAfter) ? retryAfter[0] : retryAfter;
    return {
      message: 'The workspace reached its hourly limit of signing invitations',
      hint: retryText ? `Try again after ${retryText} seconds, or at the next hour.` : 'Try again at the next hour.',
    };
  }
  if (status === 429) {
    return { message: 'Too many requests to Formy', hint: 'Formy accepts 60 automation requests a minute per user. Wait a minute and try again.' };
  }
  if (status >= 500 && status <= 599) {
    return {
      message: 'Formy is not responding as expected',
      hint: 'Try again in a few minutes. If it keeps happening, contact support@formy.co.il.',
    };
  }
  return { message: `Formy answered with an unexpected status (${status})` };
}

export function formatFormyError(status?: number, body?: unknown, headers?: Record<string, string | string[] | undefined>): Error {
  const mapped = mapFormyError(status, body, headers);
  const suffix = status === undefined || mapped.message.includes(`(${status})`) ? '' : ` (${status})`;
  return new Error(`${mapped.message}${suffix}${mapped.hint ? `. ${mapped.hint}` : ''}`);
}
