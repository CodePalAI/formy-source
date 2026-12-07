<?php

use App\Models\AdminAuditLog;
use App\Models\Forms\FormSubmission;
use Illuminate\Support\Facades\Mail;

/**
 * The sweep's job is to produce evidence, so the properties that matter are:
 * it records every run (including clean ones), it notices card data that made
 * it into storage, and it flags a form built to collect card details without
 * touching the account.
 */
beforeEach(function () {
    Mail::fake();
    config()->set('formy.moderation.recipient', 'moderation@formy.co.il');

    // phpunit.xml disables every automatic audit source so that tests asserting
    // "the log holds exactly these rows" are not measuring their own fixtures.
    // A test that exercises one turns its category back on explicitly.
    config()->set('audit.categories.' . AdminAuditLog::CATEGORY_SECURITY, true);
});

it('records a clean run in the audit log', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace);

    $this->artisan('formy:scan-hosted-content')->assertSuccessful();

    $entry = AdminAuditLog::where('action', 'security.hosted_content_scan')->latest('id')->first();

    // A run that finds nothing is the evidence that monitoring happened; only
    // logging hits would leave no proof the sweep ever ran.
    expect($entry)->not->toBeNull()
        ->and($entry->status)->toBe(AdminAuditLog::STATUS_SUCCESS)
        ->and($entry->meta['submissions_with_card_data'])->toBe([]);
});

it('reports stored card data as a failed run', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    // Written straight to the table on purpose: the submission endpoint would
    // reject this, which is the whole point. The sweep exists to catch data
    // that reached storage some other way.
    $form->submissions()->create([
        'data' => ['a1b2' => '4242 4242 4242 4242'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    $this->artisan('formy:scan-hosted-content')->assertSuccessful();

    $entry = AdminAuditLog::where('action', 'security.hosted_content_scan')->latest('id')->first();

    expect($entry->status)->toBe(AdminAuditLog::STATUS_FAILURE)
        ->and($entry->meta['submissions_with_card_data'])->toHaveCount(1);
});

it('never writes the card number itself into the audit trail', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $form->submissions()->create([
        'data' => ['a1b2' => '4242424242424242'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    $this->artisan('formy:scan-hosted-content')->assertSuccessful();

    $entry = AdminAuditLog::where('action', 'security.hosted_content_scan')->latest('id')->first();

    // Recording a PAN in order to prove we do not store PANs would be
    // self-defeating. Identifiers only.
    expect(json_encode($entry->meta))->not->toContain('4242424242424242');
});

it('flags a public form that solicits card details', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'visibility' => 'public',
        'properties' => [
            ['id' => 'a1b2', 'name' => 'מספר כרטיס אשראי', 'type' => 'text'],
        ],
    ]);

    $this->artisan('formy:scan-hosted-content')->assertSuccessful();

    $entry = AdminAuditLog::where('action', 'security.hosted_content_scan')->latest('id')->first();
    $flagged = collect($entry->meta['forms_soliciting_card_data'])->pluck('form_id');

    expect($flagged)->toContain($form->id);

    // Flagged for review, never suspended.
    expect($form->fresh()->visibility)->toBe('public');
});

it('records the form, owner, and workspace needed for linked review findings', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'title' => 'Payment details',
        'visibility' => 'public',
        'properties' => [
            ['id' => 'a1b2', 'name' => 'מספר כרטיס אשראי', 'type' => 'text'],
        ],
    ]);

    $this->artisan('formy:scan-hosted-content')->assertSuccessful();

    $entry = AdminAuditLog::where('action', 'security.hosted_content_scan')->latest('id')->first();
    $finding = $entry->meta['forms_soliciting_card_data'][0];

    expect($finding)->toMatchArray([
        'form_id' => $form->id,
        'title' => 'Payment details',
        'slug' => $form->slug,
        'workspace_id' => $workspace->id,
        'creator_id' => $user->id,
    ]);

    $formatter = new ReflectionMethod(
        \App\Console\Commands\Formy\ScanHostedContentCommand::class,
        'formatFinding',
    );
    $formatted = $formatter->invoke(
        app(\App\Console\Commands\Formy\ScanHostedContentCommand::class),
        $finding,
    );

    expect($formatted)
        ->toContain(front_url('/admin/forms/' . $form->slug))
        ->toContain(front_url('/admin/lookup?user_id=' . $user->id))
        ->toContain(front_url('/admin/workspaces?q=' . $workspace->id))
        ->not->toContain('/admin/workspaces/' . $workspace->id);
});

it('ignores an ordinary public form', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, [
        'visibility' => 'public',
        'properties' => [
            ['id' => 'a1b2', 'name' => 'שם מלא', 'type' => 'text'],
            ['id' => 'c3d4', 'name' => 'דואר אלקטרוני', 'type' => 'email'],
        ],
    ]);

    $this->artisan('formy:scan-hosted-content')->assertSuccessful();

    $entry = AdminAuditLog::where('action', 'security.hosted_content_scan')->latest('id')->first();

    expect($entry->meta['forms_soliciting_card_data'])->toBe([])
        ->and($entry->meta['forms_matching_restricted_trades'])->toBe([]);
});
