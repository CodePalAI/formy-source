import { PieceAuth, Property } from '@activepieces/pieces-framework';
import { HttpMethod } from '@activepieces/pieces-common';
import { formyRequest, getAuthProps } from './common/http.js';
import { formatFormyError } from './common/errors.js';

export const formyAuth = PieceAuth.CustomAuth({
  displayName: 'Formy API Token',
  required: true,
  description:
    'Create a token in Formy under Settings › API: https://formy.co.il/developers/api#tokens. Enable workspaces-read, forms-read, forms-write, and manage-integrations for all features.',
  props: {
    token: PieceAuth.SecretText({
      displayName: 'API Token',
      required: true,
    }),
    baseUrl: Property.ShortText({
      displayName: 'Base URL',
      required: false,
      defaultValue: 'https://formy.co.il/api',
      description: 'Keep the default for formy.co.il.',
    }),
  },
  validate: async ({ auth }) => {
    try {
      await formyRequest({ auth, method: HttpMethod.GET, path: '/external/validate' });
      return { valid: true };
    } catch (error) {
      const props = getAuthProps(auth);
      if (!props.token) {
        return { valid: false, error: 'Formy did not accept the API token (401). Check the token in the credential, or create a new one in Formy under Settings › API.' };
      }
      return { valid: false, error: error instanceof Error ? error.message : formatFormyError().message };
    }
  },
});

export type FormyAuth = typeof formyAuth;
