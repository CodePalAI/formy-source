import { Property } from '@activepieces/pieces-framework';
import { HttpMethod } from '@activepieces/pieces-common';
import { formyAuth } from '../auth.js';
import { formyRequest, type FormyAuthValue } from './http.js';

export type FormyListItem = {
  id?: string | number;
  value?: string | number;
  name?: string;
  label?: string;
};

const disabled = (placeholder: string) => ({ disabled: true, placeholder, options: [] });
const itemValue = (item: FormyListItem): string | number => item.id ?? item.value ?? '';
const itemLabel = (item: FormyListItem): string => item.name ?? item.label ?? String(itemValue(item));

export const workspaceDropdown = Property.Dropdown<string | number, true, typeof formyAuth>({
  displayName: 'Workspace',
  required: true,
  refreshers: [],
  auth: formyAuth,
  options: async ({ auth }) => {
    if (!auth?.props?.token) {
      return disabled('Connect Formy first.');
    }
    const workspaces = await formyRequest<FormyListItem[]>({ auth: auth as FormyAuthValue, method: HttpMethod.GET, path: '/external/workspaces' });
    return { options: workspaces.map((workspace) => ({ label: itemLabel(workspace), value: itemValue(workspace) })) };
  },
});

export const formDropdown = Property.Dropdown<string | number, true, typeof formyAuth>({
  displayName: 'Form',
  required: true,
  refreshers: ['workspace'],
  auth: formyAuth,
  options: async ({ auth, workspace }) => {
    if (!auth?.props?.token) {
      return disabled('Connect Formy first.');
    }
    if (!workspace) {
      return disabled('Choose a workspace first.');
    }
    const forms = await formyRequest<FormyListItem[]>({
      auth: auth as FormyAuthValue,
      method: HttpMethod.GET,
      path: '/external/forms',
      queryParams: { workspace_id: workspace as string | number },
    });
    return { options: forms.map((form) => ({ label: itemLabel(form), value: itemValue(form) })) };
  },
});
