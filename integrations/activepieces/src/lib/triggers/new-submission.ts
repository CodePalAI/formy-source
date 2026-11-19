import { createTrigger, TriggerStrategy } from '@activepieces/pieces-framework';
import { HttpMethod } from '@activepieces/pieces-common';
import { formyAuth } from '../auth.js';
import { formDropdown, workspaceDropdown } from '../common/dropdowns.js';
import { formyRequest } from '../common/http.js';
import { withAnswers } from '../common/answers.js';

const storeKey = 'formy_new_submission_webhook';

type WebhookStore = { formId: number; hookUrl: string };

function workflowUrl(context: Record<string, any>): string | undefined {
  const publicUrl = context.server?.publicUrl;
  const projectId = context.project?.id;
  const flowId = context.flows?.current?.id;
  if (!publicUrl || !projectId || !flowId) {
    return undefined;
  }
  try {
    return `${new URL(publicUrl).origin}/projects/${projectId}/flows/${flowId}`;
  } catch {
    return undefined;
  }
}

export const newSubmission = createTrigger({
  auth: formyAuth,
  name: 'new_submission',
  displayName: 'New Submission',
  description: 'Triggers when a Formy form receives a new submission.',
  props: {
    workspace: workspaceDropdown,
    form: formDropdown,
  },
  type: TriggerStrategy.WEBHOOK,
  sampleData: {
    form_id: 12,
    form_title: 'Service agreement',
    form_slug: 'service-agreement',
    submission_id: 345,
    data: {
      '3f6c2a1e-8b4d-4c2f-9a71-1d2e3f4a5b6c': { value: 'Dana Cohen', name: 'Full name', type: 'text' },
      '8a1d4e2b-5c3f-4a6e-b7d8-9e0f1a2b3c4d': { value: 'dana@example.com', name: 'Email', type: 'email' },
    },
    edit_link: 'https://formy.co.il/forms/service-agreement/submissions/345/edit',
    attribution: { utm_source: 'newsletter' },
    pdf_url: 'https://formy.co.il/storage/example.pdf',
    answers: {
      'Full name': 'Dana Cohen',
      Email: 'dana@example.com',
    },
  },
  onEnable: async (context) => {
    const formId = Number(context.propsValue.form);
    const hookUrl = context.webhookUrl;
    const body: Record<string, unknown> = { form_id: formId, hookUrl };
    const url = workflowUrl(context as any);
    if (url) {
      body.workflow_url = url;
    }
    await formyRequest({ auth: context.auth, method: HttpMethod.POST, path: '/external/activepieces/webhook', body });
    await context.store.put<WebhookStore>(storeKey, { formId, hookUrl });
  },
  onDisable: async (context) => {
    const stored = await context.store.get<WebhookStore>(storeKey);
    const formId = stored?.formId ?? Number(context.propsValue.form);
    const hookUrl = stored?.hookUrl ?? context.webhookUrl;
    try {
      await formyRequest({
        auth: context.auth,
        method: HttpMethod.DELETE,
        path: '/external/activepieces/webhook',
        body: { form_id: formId, hookUrl },
        tolerateStatuses: [404],
      });
    } finally {
      await context.store.delete(storeKey);
    }
  },
  run: async (context) => [withAnswers(context.payload.body)],
  test: async (context) => {
    const samples = await formyRequest<unknown[]>({
      auth: context.auth,
      method: HttpMethod.GET,
      path: '/external/activepieces/submissions/recent',
      queryParams: { form_id: context.propsValue.form },
    });
    return samples.map(withAnswers);
  },
});
