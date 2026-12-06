'use strict';

/* globals describe, expect, it */

const { App, appTester, bundleWith, formy } = require('./helpers');

const search = App.searches.find_form;

const forms = [
  { id: 1, name: 'Service agreement 2025', slug: 'agreement-2025', visibility: 'closed', label: 'x', value: 1, url: 'https://formy.co.il/forms/agreement-2025' },
  { id: 2, name: 'Service Agreement', slug: 'service-agreement', visibility: 'public', label: 'x', value: 2, url: 'https://formy.co.il/forms/service-agreement' },
  { id: 3, name: 'הסכם שירות', slug: 'heskem', visibility: 'public', label: 'x', value: 3, url: 'https://formy.co.il/forms/heskem' },
];

describe('Find Form', () => {
  it('returns the exact title first, then titles that contain it', async () => {
    formy().get('/api/external/forms').query({ workspace_id: '3' }).reply(200, forms);

    const found = await appTester(
      search.operation.perform,
      bundleWith({ workspace_id: '3', title: '  service agreement ' }),
    );

    expect(found.map((form) => form.id)).toEqual([2, 1]);
    expect(found[0]).toEqual({
      id: 2,
      name: 'Service Agreement',
      slug: 'service-agreement',
      visibility: 'public',
      url: 'https://formy.co.il/forms/service-agreement',
    });
  });

  it('finds Hebrew titles', async () => {
    formy().get('/api/external/forms').query(true).reply(200, forms);

    const found = await appTester(search.operation.perform, bundleWith({ workspace_id: '3', title: 'הסכם' }));

    expect(found.map((form) => form.id)).toEqual([3]);
  });

  it('returns nothing, not an error, when no title matches', async () => {
    formy().get('/api/external/forms').query(true).reply(200, forms);

    const found = await appTester(search.operation.perform, bundleWith({ workspace_id: '3', title: 'Invoice' }));

    expect(found).toEqual([]);
  });

  it('does not ask Formy when the title is empty', async () => {
    const found = await appTester(search.operation.perform, bundleWith({ workspace_id: '3', title: ' ' }));

    expect(found).toEqual([]);
  });
});
