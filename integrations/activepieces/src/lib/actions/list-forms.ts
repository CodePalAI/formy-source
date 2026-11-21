import { createAction } from '@activepieces/pieces-framework';
import { HttpMethod } from '@activepieces/pieces-common';
import { formyAuth } from '../auth.js';
import { workspaceDropdown } from '../common/dropdowns.js';
import { formyRequest } from '../common/http.js';

export const listForms = createAction({
  auth: formyAuth,
  name: 'list_forms',
  displayName: 'List Forms',
  description: 'List Formy forms in a workspace.',
  props: {
    workspace: workspaceDropdown,
  },
  run: async (context) => formyRequest({
    auth: context.auth,
    method: HttpMethod.GET,
    path: '/external/forms',
    queryParams: { workspace_id: context.propsValue.workspace },
  }),
});
