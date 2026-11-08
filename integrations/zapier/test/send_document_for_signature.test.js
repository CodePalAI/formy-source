'use strict';

/* globals describe, expect, it */

const { App, appTester, bundleWith, errorOf, formy } = require('./helpers');
const { collectAnswers } = require('../src/answers');

const create = App.creates.send_document_for_signature;

const openForm = {
  id: 42,
  title: 'הסכם שירות',
  slug: 'service-agreement',
  definition_revision: 7,
  submissions_url: 'https://formy.co.il/forms/service-agreement/show/submissions',
};

const fields = [
  { id: 'signer', name: 'מייל החותם', type: 'email', required: true, hidden: false },
  { id: 'package', name: 'חבילה', type: 'select', required: false, hidden: false },
  { id: 'fee', name: 'תמורה חודשית', type: 'number', required: false, hidden: false },
  { id: 'vip', name: 'לקוח VIP', type: 'checkbox', required: false, hidden: false },
  { id: 'extras', name: 'תוספות', type: 'multi_select', required: false, hidden: false },
  { id: 'start', name: 'תאריך התחלה', type: 'date', required: false, hidden: false },
  { id: 'crm', name: 'מזהה CRM', type: 'text', required: false, hidden: true },
  { id: 'items', name: 'פריטים', type: 'repeater', required: false, hidden: false },
  { id: 'sig', name: 'חתימה', type: 'signature', required: false, hidden: false },
  { id: 'upload', name: 'קובץ', type: 'files', required: false, hidden: false },
  { id: 'secret', name: 'סיסמה', type: 'password', required: false, hidden: false },
];

const answerFieldsFn = () => create.operation.inputFields.find((field) => typeof field === 'function');

describe('Send Document for Signature', () => {
  it('sends the document against the revision it just read, with only the answers mapped', async () => {
    formy().get('/api/open/forms/42').reply(200, openForm);
    formy()
      .post('/api/external/forms/42/signing-requests', {
        expected_form_revision: 7,
        email: 'client@example.com',
        data: { package: 'פרימיום', fee: 4800, vip: true },
      })
      .reply(201, {
        id: 1337,
        status: 'in_progress',
        form_slug: 'service-agreement',
        email: 'client@example.com',
        data: { package: 'פרימיום', fee: 4800, vip: true },
        form_id: 42,
        form_revision: 7,
        submission_revision: 1,
        etag: '"submission-42-1337-v1"',
      });

    const result = await appTester(
      create.operation.perform,
      bundleWith(
        {
          workspace_id: '3',
          form_id: '42',
          email: '  client@example.com ',
          answer__package: 'פרימיום',
          answer__fee: '4800',
          answer__vip: 'yes',
          answer__extras: [],
          answer__crm: '',
        },
        {
          meta: {
            inputFields: {
              answer__fee: { formyType: 'number' },
              answer__vip: { formyType: 'checkbox' },
              answer__extras: { formyType: 'multi_select' },
            },
          },
        },
      ),
    );

    // Revisions and the ETag are for API clients editing the response; a Zap
    // gets what it can use in the next step.
    expect(result).toEqual({
      id: 1337,
      status: 'in_progress',
      email: 'client@example.com',
      form_id: 42,
      form_title: 'הסכם שירות',
      form_slug: 'service-agreement',
      submissions_url: 'https://formy.co.il/forms/service-agreement/show/submissions',
      data: { package: 'פרימיום', fee: 4800, vip: true },
    });
  });

  it('stops without sending when the form changed between reading and sending', async () => {
    formy().get('/api/open/forms/42').reply(200, openForm);
    formy()
      .post('/api/external/forms/42/signing-requests')
      .reply(412, { code: 'form_revision_conflict', message: 'הטופס השתנה.', definition_revision: 8 });

    const error = await errorOf(
      appTester(create.operation.perform, bundleWith({ form_id: '42', email: 'client@example.com' })),
    );

    expect(error.message).toBe(
      'The document changed in Formy while it was being sent, so nothing was sent. Run this step again.',
    );
    expect(error.status).toBe(412);
  });

  it('explains a form without a signing round', async () => {
    formy().get('/api/open/forms/42').reply(200, openForm);
    formy()
      .post('/api/external/forms/42/signing-requests')
      .reply(422, { code: 'no_recipient_step', message: 'לטופס אין סבב חתימות.' });

    const error = await errorOf(
      appTester(create.operation.perform, bundleWith({ form_id: '42', email: 'client@example.com' })),
    );

    expect(error.message).toContain('This form has no signing round');
  });

  it('asks Zapier to retry once the hourly invitation limit resets', async () => {
    formy().get('/api/open/forms/42').reply(200, openForm);
    formy()
      .post('/api/external/forms/42/signing-requests')
      .reply(429, { code: 'invite_cap_reached', message: 'הגעתם למגבלה.' }, { 'Retry-After': '900' });

    const error = await errorOf(
      appTester(create.operation.perform, bundleWith({ form_id: '42', email: 'client@example.com' })),
    );

    expect(error.name).toBe('ThrottledError');
    expect(error.delay).toBe(900);
  });

  it('offers one typed field per answer the document can be prefilled with', async () => {
    formy().get('/api/external/forms/42/fields').reply(200, fields);

    const inputFields = await appTester(answerFieldsFn(), bundleWith({ form_id: '42' }));
    const byKey = Object.fromEntries(inputFields.map((field) => [field.key, field]));

    expect(inputFields[0]).toMatchObject({ key: 'answers_note', type: 'copy' });
    expect(Object.keys(byKey).filter((key) => key.startsWith('answer__'))).toEqual([
      'answer__signer',
      'answer__package',
      'answer__fee',
      'answer__vip',
      'answer__extras',
      'answer__start',
      'answer__crm',
    ]);
    expect(byKey.answer__package).toMatchObject({ label: 'חבילה', type: 'string', required: false });
    expect(byKey.answer__fee).toMatchObject({ type: 'number', meta: { formyType: 'number' } });
    expect(byKey.answer__vip.type).toBe('boolean');
    expect(byKey.answer__extras).toMatchObject({ type: 'string', list: true });
    expect(byKey.answer__start.helpText).toContain('YYYY-MM-DD');
    expect(byKey.answer__crm.helpText).toContain('Hidden in the form');
  });

  it('offers no answer fields before a form is chosen, without asking Formy', async () => {
    expect(await appTester(answerFieldsFn(), bundleWith({}))).toEqual([]);
  });

  it('leaves empty answers for the signer and keeps every non-empty value as mapped', () => {
    expect(
      collectAnswers({
        inputData: {
          email: 'client@example.com',
          answer__a: 'text',
          answer__b: '',
          answer__c: null,
          answer__d: [],
          answer__e: ['one', 'two'],
          answer__f: '0',
          answer__g: 'not a number',
          answer__h: 'no',
          answer__i: false,
        },
        meta: {
          inputFields: {
            answer__f: { formyType: 'number' },
            answer__g: { formyType: 'number' },
            answer__h: { formyType: 'toggle_switch' },
            answer__i: { formyType: 'checkbox' },
          },
        },
      }),
    ).toEqual({
      a: 'text',
      e: ['one', 'two'],
      f: 0,
      g: 'not a number',
      h: false,
      i: false,
    });
  });
});
