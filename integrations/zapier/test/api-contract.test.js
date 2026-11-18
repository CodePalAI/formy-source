'use strict';

/* globals describe, expect, it */

const fs = require('fs');
const path = require('path');

const { CODE_MESSAGES } = require('../src/errors');

/*
 * The app and Formy's API live in one repository, so a route renamed or an
 * error code dropped on the API side fails here rather than in a user's Zap.
 */

const repoRoot = path.resolve(__dirname, '../../..');
const read = (relative) => fs.readFileSync(path.join(repoRoot, relative), 'utf8');

const appSource = () =>
  ['index.js', 'src']
    .flatMap(function collect(entry) {
      const full = path.join(__dirname, '..', entry);

      return fs.statSync(full).isDirectory()
        ? fs.readdirSync(full).flatMap((child) => collect(path.join(entry, child)))
        : [fs.readFileSync(full, 'utf8')];
    })
    .join('\n');

describe("Formy's API, as the app calls it", () => {
  const external = read('api/routes/api-external.php');

  it.each([
    ['/validate', "Route::get('validate'"],
    ['/workspaces', "Route::get('workspaces'"],
    ['/forms', "Route::get('forms'"],
    ['/forms/{form}/fields', "Route::get('forms/{form}/fields'"],
    ['/forms/{form}/signing-requests', "Route::post('forms/{form}/signing-requests'"],
    ['/zapier/webhook (subscribe)', "Route::post('webhook', [Zapier\\IntegrationController::class, 'store'])"],
    ['/zapier/webhook (unsubscribe)', "Route::delete('webhook', [Zapier\\IntegrationController::class, 'destroy'])"],
    ['/zapier/submissions/recent', "Route::get('submissions/recent', [Zapier\\IntegrationController::class, 'poll'])"],
  ])('%s is still a route under /external', (_, declaration) => {
    expect(external).toContain(declaration);
  });

  it('reads the form revision from a route a token may call', () => {
    expect(read('api/routes/api.php')).toContain("Route::get('/forms/{form}', [FormController::class, 'show'])->name('forms.show')");
    expect(read('api/config/sanctum-routes.php')).toContain("'open.forms.show' =>");
  });

  it('calls only the paths above', () => {
    const calls = [...appSource().matchAll(/external\(\s*[`'"]([^`'"]+)[`'"]/g)].map((match) => match[1]);

    expect([...new Set(calls)].sort()).toEqual(
      [
        '/forms',
        '/forms/${encodeURIComponent(formId)}/fields',
        '/forms/${encodeURIComponent(formId)}/signing-requests',
        '/validate',
        '/workspaces',
        '/zapier/submissions/recent',
        '/zapier/webhook',
      ].sort(),
    );
  });

  it.each(Object.keys(CODE_MESSAGES))('the API still sends the %s code the app explains', (code) => {
    const api = [
      read('api/app/Http/Controllers/Integrations/External/CreateSigningRequestController.php'),
      read('api/app/Services/BulkSend/BulkSendService.php'),
      read('api/app/Service/Forms/FormRevision.php'),
      read('api/app/Service/Forms/FormDefinitionOperations.php'),
      read('api/app/Service/Forms/Submissions/SubmissionRevision.php'),
    ].join('\n');

    expect(api).toContain(`'${code}'`);
  });

  it('keeps the shape of the refusal the app tells apart from a missing form', () => {
    const exception = read('api/app/Service/Zapier/ZapierUnavailableException.php');

    expect(exception).toContain("'type' => 'integration_unavailable'");
    expect(exception).toContain('404');
  });
});
