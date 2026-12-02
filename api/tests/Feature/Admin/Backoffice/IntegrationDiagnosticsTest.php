<?php

namespace Tests\Feature\Admin\Backoffice;

use App\Http\Controllers\Admin\Backoffice\FormController;
use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormIntegrationsEvent;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Facades\Config;
use ReflectionMethod;

/**
 * A bookkeeper set up the Drive integration, submitted a test response, and no
 * folder appeared. Support could see that her form had fields and submissions
 * and nothing at all about why the integration had not delivered — the answer
 * lived only in the database, so a customer waited days for something the
 * console already had every fact to explain.
 *
 * Each key here answers one of the questions that report raises.
 */
function integrationDiagnosticsAdmin(): User
{
    Config::set('opnform.admin_emails', ['ops@example.com']);
    Config::set('opnform.moderator_emails', ['ops@example.com']);

    return User::factory()->create(['email' => 'ops@example.com', 'name' => 'Ops']);
}

function diagnosticsFor(Form $form): array
{
    $method = new ReflectionMethod(FormController::class, 'integrationDiagnostics');
    $method->setAccessible(true);

    return $method->invoke(app(FormController::class), $form);
}

function formWithProperties(User $owner, array $properties): Form
{
    $workspace = Workspace::factory()->create();
    $owner->workspaces()->sync([$workspace->id => ['role' => 'admin']]);

    return Form::factory()->for($workspace)->create([
        'creator_id' => $owner->id,
        'properties' => $properties,
    ]);
}

it('reports that a form cannot collect the files the integration needs', function () {
    $admin = integrationDiagnosticsAdmin();
    $form = formWithProperties($admin, [
        ['id' => 'name', 'name' => 'שם', 'type' => 'text'],
    ]);

    FormIntegration::factory()->for($form)->create([
        'integration_id' => 'google_drive',
        'status' => FormIntegration::STATUS_ACTIVE,
    ]);

    expect(diagnosticsFor($form)[0]['form_collects_files'])->toBeFalse();
});

it('recognises a file field, so the warning cannot fire on a form that works', function () {
    $admin = integrationDiagnosticsAdmin();
    $form = formWithProperties($admin, [
        ['id' => 'invoice', 'name' => 'חשבונית', 'type' => 'files'],
    ]);

    FormIntegration::factory()->for($form)->create([
        'integration_id' => 'google_drive',
        'status' => FormIntegration::STATUS_ACTIVE,
    ]);

    expect(diagnosticsFor($form)[0]['form_collects_files'])->toBeTrue();
});

it('carries the reason the last run gave', function () {
    $admin = integrationDiagnosticsAdmin();
    $form = formWithProperties($admin, [
        ['id' => 'name', 'name' => 'שם', 'type' => 'text'],
    ]);

    $integration = FormIntegration::factory()->for($form)->create([
        'integration_id' => 'google_drive',
        'status' => FormIntegration::STATUS_ACTIVE,
    ]);

    $integration->events()->create([
        'status' => FormIntegrationsEvent::STATUS_SKIPPED,
        'data' => ['reason' => 'no_files_submitted'],
    ]);

    $diagnostics = diagnosticsFor($form)[0];

    expect($diagnostics['last_event']['status'])->toBe(FormIntegrationsEvent::STATUS_SKIPPED)
        ->and($diagnostics['last_event']['reason'])->toBe('no_files_submitted');
});

it('carries the values the reason interpolates, and nothing else', function () {
    $admin = integrationDiagnosticsAdmin();
    $form = formWithProperties($admin, [
        ['id' => 'name', 'name' => 'שם', 'type' => 'text'],
    ]);

    $integration = FormIntegration::factory()->for($form)->create([
        'integration_id' => 'google_drive',
        'status' => FormIntegration::STATUS_ACTIVE,
    ]);

    $integration->events()->create([
        'status' => FormIntegrationsEvent::STATUS_SUCCESS,
        'data' => [
            'reason' => 'drive_partially_delivered',
            'folder' => 'קבצים / 2026',
            'delivered' => 1,
            'attempted' => 2,
            // A reason that names people is one commit away. The console reads
            // an allowlist so that commit cannot publish it here by default.
            'recipients' => ['someone@example.com'],
        ],
    ]);

    $values = diagnosticsFor($form)[0]['last_event']['values'];

    expect($values)->toBe([
        'folder' => 'קבצים / 2026',
        'delivered' => 1,
        'attempted' => 2,
    ]);
});

it('says so plainly when an integration has never run', function () {
    $admin = integrationDiagnosticsAdmin();
    $form = formWithProperties($admin, [['id' => 'f', 'name' => 'קובץ', 'type' => 'files']]);

    FormIntegration::factory()->for($form)->create([
        'integration_id' => 'google_drive',
        'status' => FormIntegration::STATUS_ACTIVE,
    ]);

    // Never run and failed are different problems with different answers, so
    // they must not look the same in the console.
    expect(diagnosticsFor($form)[0]['last_event'])->toBeNull();
});

it('reports an integration switched off, which looks identical to one that never fired', function () {
    $admin = integrationDiagnosticsAdmin();
    $form = formWithProperties($admin, [['id' => 'f', 'name' => 'קובץ', 'type' => 'files']]);

    FormIntegration::factory()->for($form)->create([
        'integration_id' => 'google_drive',
        'status' => FormIntegration::STATUS_INACTIVE,
    ]);

    expect(diagnosticsFor($form)[0]['status'])->toBe(FormIntegration::STATUS_INACTIVE);
});

it('does not ask an email integration for a Google account', function () {
    // Only three of the fourteen integrations use one. Warning on the rest
    // flagged every healthy form in a panel built to point at the broken one.
    $admin = integrationDiagnosticsAdmin();
    $form = formWithProperties($admin, [['id' => 'a', 'name' => 'שם', 'type' => 'text']]);

    FormIntegration::factory()->for($form)->create([
        'integration_id' => 'email',
        'status' => FormIntegration::STATUS_ACTIVE,
    ]);

    expect(diagnosticsFor($form)[0]['requires_oauth'])->toBeFalse();
});

it('does ask Google Drive for one', function () {
    $admin = integrationDiagnosticsAdmin();
    $form = formWithProperties($admin, [['id' => 'f', 'name' => 'קובץ', 'type' => 'files']]);

    FormIntegration::factory()->for($form)->create([
        'integration_id' => 'google_drive',
        'status' => FormIntegration::STATUS_ACTIVE,
    ]);

    expect(diagnosticsFor($form)[0]['requires_oauth'])->toBeTrue();
});

it('reaches the console through the endpoint the page actually calls', function () {
    // The other cases here invoke the private builder by reflection, which
    // proves the logic and nothing about whether a support engineer can see it.
    $admin = integrationDiagnosticsAdmin();
    $form = formWithProperties($admin, [['id' => 'a', 'name' => 'שם', 'type' => 'text']]);

    $integration = FormIntegration::factory()->for($form)->create([
        'integration_id' => 'google_drive',
        'status' => FormIntegration::STATUS_ACTIVE,
    ]);

    $integration->events()->create([
        'status' => FormIntegrationsEvent::STATUS_SKIPPED,
        'data' => [
            'reason' => 'drive_partially_delivered',
            'folder' => 'קבצים / 2026',
            'delivered' => 1,
            'attempted' => 2,
            'recipients' => ['someone@example.com'],
        ],
    ]);

    $payload = $this->actingAs($admin)
        ->getJson(route('admin.backoffice.forms.show', $form->slug))
        ->assertSuccessful()
        ->json('admin.integrations.0');

    expect($payload['integration_id'])->toBe('google_drive')
        ->and($payload['form_collects_files'])->toBeFalse()
        ->and($payload['requires_oauth'])->toBeTrue()
        ->and($payload['last_event']['reason'])->toBe('drive_partially_delivered')
        // Through real JSON serialisation, which is the one thing reflection
        // cannot check: the allowlist survives it, and so does its exclusion.
        ->and($payload['last_event']['values'])->toBe([
            'folder' => 'קבצים / 2026',
            'delivered' => 1,
            'attempted' => 2,
        ]);
});

/*
 * The other way a Drive integration produces silence: the form can take a file
 * but never insists on one, so the quickest way to test a setup — submit
 * something, fast — is exactly the response that carries nothing to file.
 */
it('reports that every field which could carry a file is optional', function () {
    $admin = integrationDiagnosticsAdmin();
    $form = formWithProperties($admin, [
        ['id' => 'a', 'name' => 'חשבונית', 'type' => 'files'],
    ]);

    FormIntegration::factory()->for($form)->create([
        'integration_id' => 'google_drive',
        'status' => FormIntegration::STATUS_ACTIVE,
    ]);

    expect(diagnosticsFor($form)[0]['file_fields_all_optional'])->toBeTrue();
});

it('says nothing about optional files once one of them is required', function () {
    $admin = integrationDiagnosticsAdmin();
    $form = formWithProperties($admin, [
        ['id' => 'a', 'name' => 'חשבונית', 'type' => 'files'],
        ['id' => 'b', 'name' => 'חתימה', 'type' => 'signature', 'required' => true],
    ]);

    FormIntegration::factory()->for($form)->create([
        'integration_id' => 'google_drive',
        'status' => FormIntegration::STATUS_ACTIVE,
    ]);

    expect(diagnosticsFor($form)[0]['file_fields_all_optional'])->toBeFalse();
});

it('leaves the louder problem to speak for a form that collects nothing', function () {
    $admin = integrationDiagnosticsAdmin();
    $form = formWithProperties($admin, [
        ['id' => 'a', 'name' => 'שם', 'type' => 'text'],
    ]);

    FormIntegration::factory()->for($form)->create([
        'integration_id' => 'google_drive',
        'status' => FormIntegration::STATUS_ACTIVE,
    ]);

    // Two warnings describing one form would leave the reader deciding which
    // of them is the problem.
    $diagnostics = diagnosticsFor($form)[0];

    expect($diagnostics['form_collects_files'])->toBeFalse()
        ->and($diagnostics['file_fields_all_optional'])->toBeFalse();
});
