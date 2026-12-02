import { createAction } from '@activepieces/pieces-framework';
import { HttpMethod } from '@activepieces/pieces-common';
import { formyAuth } from '../auth.js';
import { formDropdown, workspaceDropdown } from '../common/dropdowns.js';
import { formyRequest } from '../common/http.js';

export const getFormFields = createAction({
  auth: formyAuth,
  name: 'get_form_fields',
  displayName: 'Get Form Fields',
  description: 'List the fields in a Formy form.',
  props: {
    workspace: workspaceDropdown,
    form: formDropdown,
  },
  run: async (context) => formyRequest({ auth: context.auth, method: HttpMethod.GET, path: `/external/forms/${context.propsValue.form}/fields` }),
});
