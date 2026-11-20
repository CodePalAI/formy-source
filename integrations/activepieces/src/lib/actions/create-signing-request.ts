import { Property, createAction } from '@activepieces/pieces-framework';
import { HttpMethod } from '@activepieces/pieces-common';
import { formyAuth } from '../auth.js';
import { formDropdown, workspaceDropdown } from '../common/dropdowns.js';
import { formyRequest, type FormyAuthValue } from '../common/http.js';
import { dropAndCoerceAnswers, fieldsToDynamicProperties, type FormyField } from '../common/fields.js';

type OpenFormResponse = { definition_revision?: number };

export const createSigningRequest = createAction({
  auth: formyAuth,
  name: 'create_signing_request',
  displayName: 'Create Signing Request',
  description: 'Send a form to someone for signature, with answers already filled in.',
  props: {
    workspace: workspaceDropdown,
    form: formDropdown,
    signerEmail: Property.ShortText({
      displayName: 'Signer Email',
      required: true,
    }),
    answers: Property.DynamicProperties({
      displayName: 'Prefilled Answers',
      required: false,
      refreshers: ['form'],
      auth: formyAuth,
      props: async ({ auth, form }) => {
        if (!auth?.props?.token || !form) {
          return {};
        }
        const fields = await formyRequest<FormyField[]>({ auth: auth as FormyAuthValue, method: HttpMethod.GET, path: `/external/forms/${form}/fields` });
        return fieldsToDynamicProperties(fields);
      },
    }),
  },
  run: async (context) => {
    const form = context.propsValue.form;
    const email = context.propsValue.signerEmail.trim();
    if (!email) {
      throw new Error("'Signer Email' is empty. Enter the email address the document should be sent to.");
    }
    const openForm = await formyRequest<OpenFormResponse>({ auth: context.auth, method: HttpMethod.GET, path: `/open/forms/${form}` });
    const fields = await formyRequest<FormyField[]>({ auth: context.auth, method: HttpMethod.GET, path: `/external/forms/${form}/fields` });
    return formyRequest({
      auth: context.auth,
      method: HttpMethod.POST,
      path: `/external/forms/${form}/signing-requests`,
      body: {
        expected_form_revision: openForm.definition_revision,
        email,
        data: dropAndCoerceAnswers(context.propsValue.answers as Record<string, unknown> | undefined, fields),
      },
    });
  },
});
