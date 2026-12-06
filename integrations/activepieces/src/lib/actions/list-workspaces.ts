import { createAction } from '@activepieces/pieces-framework';
import { HttpMethod } from '@activepieces/pieces-common';
import { formyAuth } from '../auth.js';
import { formyRequest } from '../common/http.js';

export const listWorkspaces = createAction({
  auth: formyAuth,
  name: 'list_workspaces',
  displayName: 'List Workspaces',
  description: 'List Formy workspaces visible to the API token.',
  props: {},
  run: async (context) => formyRequest({ auth: context.auth, method: HttpMethod.GET, path: '/external/workspaces' }),
});
