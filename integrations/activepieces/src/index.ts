import { createPiece } from '@activepieces/pieces-framework';
import { createCustomApiCallAction } from '@activepieces/pieces-common';
import { PieceCategory } from '@activepieces/shared';
import { formyAuth } from './lib/auth.js';
import { defaultBaseUrl, getAuthProps } from './lib/common/http.js';
import { createSigningRequest } from './lib/actions/create-signing-request.js';
import { getFormFields } from './lib/actions/get-form-fields.js';
import { listForms } from './lib/actions/list-forms.js';
import { listWorkspaces } from './lib/actions/list-workspaces.js';
import { newSubmission } from './lib/triggers/new-submission.js';

export const formy = createPiece({
  displayName: 'Formy',
  description: 'Hebrew-first online forms for Israeli businesses, with electronic signatures and documents sent for signature.',
  auth: formyAuth,
  minimumSupportedRelease: '0.82.0',
  logoUrl: 'https://formy.co.il/icon-512.png',
  categories: [PieceCategory.FORMS_AND_SURVEYS],
  authors: ['CodePal'],
  actions: [
    listWorkspaces,
    listForms,
    getFormFields,
    createSigningRequest,
    createCustomApiCallAction({
      auth: formyAuth,
      baseUrl: (auth) => (auth ? getAuthProps(auth).baseUrl : defaultBaseUrl),
      authMapping: async (auth) => ({ Authorization: `Bearer ${getAuthProps(auth).token}` }),
    }),
  ],
  triggers: [newSubmission],
});
