import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import nock from 'nock';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formyAuth } from '../src/lib/auth.js';
import { workspaceDropdown, formDropdown } from '../src/lib/common/dropdowns.js';
import { withAnswers } from '../src/lib/common/answers.js';
import { fieldsToDynamicProperties, isPrefillableField, dropAndCoerceAnswers } from '../src/lib/common/fields.js';
import { mapFormyError } from '../src/lib/common/errors.js';
import { newSubmission } from '../src/lib/triggers/new-submission.js';
import { createSigningRequest } from '../src/lib/actions/create-signing-request.js';

const baseUrl = 'https://formy.test/api';
const auth = { type: 'CUSTOM_AUTH', props: { token: 'token-123', baseUrl } };
const headers = { authorization: 'Bearer token-123', accept: 'application/json' };
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function api() {
  return nock('https://formy.test', { reqheaders: headers });
}

function context(overrides: Record<string, unknown> = {}) {
  const storeValues = new Map<string, unknown>();
  return {
    auth,
    propsValue: { workspace: 1, form: 2, signerEmail: 'dana@example.com', answers: {} },
    webhookUrl: 'https://hooks.activepieces.example/hook/abc',
    server: { publicUrl: 'https://ap.example', apiUrl: 'https://ap.example/api', token: 'ap-token' },
    project: { id: 'project-1', externalId: async () => undefined },
    flows: { current: { id: 'flow-1', version: { id: 'version-1' } }, list: async () => ({ data: [], next: null }) },
    payload: { body: {} },
    store: {
      put: async (key: string, value: unknown) => { storeValues.set(key, value); return value; },
      get: async (key: string) => storeValues.get(key) ?? null,
      delete: async (key: string) => { storeValues.delete(key); },
    },
    __storeValues: storeValues,
    ...overrides,
  } as any;
}

beforeAll(() => nock.disableNetConnect());
afterEach(() => {
  expect(nock.isDone()).toBe(true);
  nock.cleanAll();
});

describe('auth validate', () => {
  it('accepts a valid token', async () => {
    api().get('/api/external/validate').reply(200, { name: 'Dana Cohen', email: 'dana@example.com' });
    await expect((formyAuth as any).validate({ auth: auth.props })).resolves.toEqual({ valid: true });
  });

  it('returns the English 401 error', async () => {
    api().get('/api/external/validate').reply(401, { message: 'ignored' });
    const result = await (formyAuth as any).validate({ auth: auth.props });
    expect(result.valid).toBe(false);
    expect(result.error).toContain('Formy did not accept the API token (401)');
  });

  it('returns the network error', async () => {
    api().get('/api/external/validate').replyWithError('offline');
    const result = await (formyAuth as any).validate({ auth: auth.props });
    expect(result).toEqual({ valid: false, error: 'Could not reach Formy. Check the Base URL in the credential and that the server is reachable.' });
  });
});

describe('dropdowns', () => {
  it('shows a disabled placeholder without auth', async () => {
    await expect((workspaceDropdown as any).options({ auth: undefined }, {})).resolves.toMatchObject({ disabled: true, options: [] });
  });

  it('loads workspaces', async () => {
    api().get('/api/external/workspaces').reply(200, [{ id: 7, name: 'Main workspace' }]);
    await expect((workspaceDropdown as any).options({ auth }, {})).resolves.toEqual({ options: [{ label: 'Main workspace', value: 7 }] });
  });

  it('loads forms for a workspace', async () => {
    api().get('/api/external/forms').query({ workspace_id: '7' }).reply(200, [{ id: 8, name: 'Agreement' }]);
    await expect((formDropdown as any).options({ auth, workspace: 7 }, {})).resolves.toEqual({ options: [{ label: 'Agreement', value: 8 }] });
  });
});

describe('answers convenience map', () => {
  it('handles duplicates, empty names and non-object bodies', () => {
    expect(withAnswers('plain')).toBe('plain');
    expect(withAnswers({ data: null })).toEqual({ data: null, answers: {} });
    const data = {
      a: { name: ' Name ', value: 'Dana' },
      b: { name: 'Name', value: 'Second' },
      c: { name: '   ', value: 'No label' },
      d: { name: 'Missing value' },
    };
    Object.defineProperty(data, '__proto__', { value: { name: '__proto__', value: 'safe' }, enumerable: true });
    const result = withAnswers({ data }) as any;
    expect(result.answers.Name).toBe('Dana');
    expect(result.answers['Name (b)']).toBe('Second');
    expect(result.answers.c).toBe('No label');
    expect(result.answers['Missing value']).toBeNull();
    expect(Object.prototype.hasOwnProperty.call(result.answers, '__proto__')).toBe(true);
    expect(result.answers.__proto__).toBe('safe');
  });
});

describe('field typing', () => {
  it('excludes non-prefillable field types and nf blocks', () => {
    expect(isPrefillableField({ id: 'a', type: 'signature' })).toBe(false);
    expect(isPrefillableField({ id: 'b', type: 'nf-text' })).toBe(false);
    expect(isPrefillableField({ id: 'c', type: 'text' })).toBe(true);
  });

  it('creates dynamic properties with expected field types', () => {
    const props = fieldsToDynamicProperties([
      { id: 'text', name: 'Text', type: 'text' },
      { id: 'number', name: 'Number', type: 'number' },
      { id: 'check', name: 'Check', type: 'checkbox' },
      { id: 'multi', name: 'Multi', type: 'multi_select' },
      { id: 'file', name: 'File', type: 'files' },
    ]) as any;
    expect(Object.keys(props)).toEqual(['text', 'number', 'check', 'multi']);
    expect(props.text.type).toBe('SHORT_TEXT');
    expect(props.number.type).toBe('NUMBER');
    expect(props.check.type).toBe('CHECKBOX');
    expect(props.multi.type).toBe('ARRAY');
    expect(props.multi.properties).toBeUndefined();
  });

  it('drops empty answers and preserves false and zero', () => {
    expect(dropAndCoerceAnswers({ a: '', b: '   ', c: null, d: undefined, e: 0, f: false })).toEqual({ e: 0, f: false });
  });

  it('coerces multi-select arrays from strings or object values', () => {
    expect(dropAndCoerceAnswers({
      plain: [1, 'x', ' ', null],
      objects: [{ value: 'first' }, { value: 2 }, { value: '  ' }, 'last'],
      empty: [{ value: '' }, '   ', null],
    })).toEqual({ plain: ['1', 'x'], objects: ['first', '2', 'last'] });
  });

  it('coerces number and checkbox values by Formy field type', () => {
    expect(dropAndCoerceAnswers(
      { amount: '8000', badAmount: 'eight', accepted: 'false', toggled: 'true', text: '8000' },
      [
        { id: 'amount', type: 'number' },
        { id: 'badAmount', type: 'rating' },
        { id: 'accepted', type: 'checkbox' },
        { id: 'toggled', type: 'toggle_switch' },
        { id: 'text', type: 'text' },
      ],
    )).toEqual({ amount: 8000, badAmount: 'eight', accepted: false, toggled: true, text: '8000' });
  });
});

describe('trigger', () => {
  it('subscribes with form, hook and workflow URL, then stores values', async () => {
    api().post('/api/external/activepieces/webhook', {
      form_id: 2,
      hookUrl: 'https://hooks.activepieces.example/hook/abc',
      workflow_url: 'https://ap.example/projects/project-1/flows/flow-1',
    }).reply(200, { id: 1 });
    const ctx = context();
    await (newSubmission as any).onEnable(ctx);
    expect(ctx.__storeValues.get('formy_new_submission_webhook')).toEqual({ formId: 2, hookUrl: 'https://hooks.activepieces.example/hook/abc' });
  });

  it('unsubscribes with stored values and tolerates 404', async () => {
    const ctx = context();
    ctx.__storeValues.set('formy_new_submission_webhook', { formId: 3, hookUrl: 'https://old.example/hook' });
    api().delete('/api/external/activepieces/webhook', { form_id: 3, hookUrl: 'https://old.example/hook' }).reply(404, { message: 'gone' });
    await expect((newSubmission as any).onDisable(ctx)).resolves.toBeUndefined();
    expect(ctx.__storeValues.has('formy_new_submission_webhook')).toBe(false);
  });

  it('returns payload body with answers from run', async () => {
    const result = await (newSubmission as any).run(context({ payload: { body: { data: { a: { name: 'Email', value: 'dana@example.com' } } } } }));
    expect(result).toEqual([{ data: expect.any(Object), answers: { Email: 'dana@example.com' } }]);
  });

  it('loads recent samples in test()', async () => {
    api().get('/api/external/activepieces/submissions/recent').query({ form_id: '2' }).reply(200, [{ data: { a: { name: 'Name', value: 'Dana' } } }]);
    await expect((newSubmission as any).test(context())).resolves.toEqual([{ data: expect.any(Object), answers: { Name: 'Dana' } }]);
  });
});

describe('signing request action', () => {
  it('reads the revision and posts the exact request body', async () => {
    api().get('/api/open/forms/2').reply(200, { definition_revision: 12 });
    api().get('/api/external/forms/2/fields').reply(200, [
      { id: 'name', type: 'text' },
      { id: 'age', type: 'number' },
      { id: 'ok', type: 'checkbox' },
      { id: 'tags', type: 'multi_select' },
    ]);
    api().post('/api/external/forms/2/signing-requests', {
      expected_form_revision: 12,
      email: 'dana@example.com',
      data: { name: 'Dana', age: 31, ok: false, tags: ['1', 'two'] },
    }).reply(201, { id: 55, status: 'sent' });
    const ctx = context({ propsValue: { workspace: 1, form: 2, signerEmail: ' dana@example.com ', answers: { name: 'Dana', empty: '  ', age: '31', ok: 'false', tags: [{ value: 1 }, 'two'] } } });
    await expect((createSigningRequest as any).run(ctx)).resolves.toEqual({ id: 55, status: 'sent' });
  });

  it('rejects an empty signer email before calling Formy', async () => {
    const ctx = context({ propsValue: { workspace: 1, form: 2, signerEmail: '   ', answers: {} } });
    await expect((createSigningRequest as any).run(ctx)).rejects.toThrow("'Signer Email' is empty. Enter the email address the document should be sent to.");
  });
});

describe('error table', () => {
  const cases: Array<[string, number | undefined, unknown, Record<string, string> | undefined, string, string | undefined]> = [
    ['no response', undefined, undefined, undefined, 'Could not reach Formy', 'Check the Base URL'],
    ['401', 401, {}, undefined, 'Formy did not accept the API token', 'Check the token'],
    ['403 plan', 403, { type: 'plan_limit' }, undefined, 'This Formy workspace has used up its signed-document allowance', 'Upgrade the plan'],
    ['403 other', 403, {}, undefined, 'The API token is not allowed to do this', 'Give the token'],
    ['404', 404, {}, undefined, 'Formy could not find this form, or the token cannot see it', 'Check the form'],
    ['412', 412, {}, undefined, 'The form changed in Formy while the document was being sent, so nothing was sent', 'Run the step again'],
    ['428', 428, {}, undefined, "Formy needs the form's current version before it sends a document", 'Run the step again'],
    ['no recipient', 422, { code: 'no_recipient_step' }, undefined, 'This form has no signing round, so there is nobody to send the document to', 'add a signing step'],
    ['routes nowhere', 422, { code: 'routes_nowhere' }, undefined, "A step of the form's signing round has no address to send to", 'give every signing step'],
    ['protected', 422, { code: 'protected_entry_point_inactive' }, undefined, 'This form collects protected signing evidence, which Formy does not start from an automation', 'Send this document'],
    ['not public', 422, { code: 'form_not_public' }, undefined, 'The form is not published', 'Publish the form'],
    ['closed', 422, { code: 'form_closed' }, undefined, 'The form is closed', 'Reopen the form'],
    ['bad revision', 422, { code: 'form_revision_invalid' }, undefined, 'Formy did not accept the form version', 'Run the step again'],
    ['hookUrl', 422, { errors: { hookUrl: ['bad'] } }, undefined, 'Formy only sends submissions to a public HTTPS address', 'public and use HTTPS'],
    ['email', 422, { errors: { email: ['bad'] } }, undefined, 'The signer email is not a valid email address', 'Signer Email'],
    ['data', 422, { errors: { data: ['bad'] } }, undefined, 'A prefilled answer names a field that is not on this form, or holds a value the document cannot show', 'Remove that answer'],
    ['type', 422, { errors: { signing_document_type: ['bad'] } }, undefined, 'Formy does not sign this kind of document electronically', 'different form'],
    ['other 422', 422, {}, undefined, 'Formy refused the request', 'Check the values'],
    ['invite cap', 429, { code: 'invite_cap_reached' }, { 'retry-after': '45' }, 'The workspace reached its hourly limit of signing invitations', '45 seconds'],
    ['other 429', 429, {}, undefined, 'Too many requests to Formy', '60 automation requests'],
    ['5xx', 500, {}, undefined, 'Formy is not responding as expected', 'contact support@formy.co.il'],
    ['other', 418, {}, undefined, 'Formy answered with an unexpected status (418)', undefined],
  ];

  it.each(cases)('maps %s', (_name, status, body, headers, message, hint) => {
    const mapped = mapFormyError(status, body, headers);
    expect(mapped.message).toBe(message);
    if (hint) expect(mapped.hint).toContain(hint);
  });
});

describe('contract routes', () => {
  it('finds the external API routes when running inside the monorepo', () => {
    const routeFile = path.resolve(root, '../../api/routes/api-external.php');
    if (!existsSync(routeFile)) {
      console.warn('Skipping contract test: api/routes/api-external.php is not present outside the Formy monorepo.');
      return;
    }
    const routes = readFileSync(routeFile, 'utf8');
    for (const text of ["Route::prefix('activepieces')", "Route::post('webhook'", "Route::delete('webhook'", "Route::get('submissions/recent'", "Route::post('forms/{form}/signing-requests'", "Route::get('forms/{form}/fields'", "Route::get('validate'", "Route::get('workspaces'", "Route::get('forms'"]) {
      expect(routes).toContain(text);
    }
  });
});

describe('bundle smoke test', () => {
  it('exports a Piece with the trigger and actions', () => {
    const bundle = path.join(root, 'dist/src/index.js');
    if (!existsSync(bundle)) {
      console.warn('Skipping bundle smoke test: dist/src/index.js is missing; run npm run build to enable this smoke test.');
      return;
    }
    const require = createRequire(import.meta.url);
    const exported = require(bundle);
    const piece = Object.values(exported).find((value: any) => value?.constructor?.name === 'Piece') as any;
    expect(piece).toBeTruthy();
    const metadata = piece.metadata();
    expect(Object.keys(metadata.triggers)).toContain('new_submission');
    expect(Object.keys(metadata.actions)).toEqual(expect.arrayContaining(['list_workspaces', 'list_forms', 'get_form_fields', 'create_signing_request', 'custom_api_call']));
  });

  it('publishes as a public package with no dependencies', () => {
    const manifest = path.join(root, 'dist/package.json');
    if (!existsSync(manifest)) {
      console.warn('Skipping package test: dist/package.json is missing; run npm run build to enable it.');
      return;
    }
    const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
    expect(pkg.name).toBe('@formy-il/piece-formy');
    expect(pkg.private).toBeUndefined();
    expect(pkg.dependencies).toEqual({});
    expect(pkg.publishConfig).toEqual({ access: 'public' });
  });
});
