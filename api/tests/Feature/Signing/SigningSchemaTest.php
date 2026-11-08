<?php

use Illuminate\Support\Facades\Schema;

it('creates the signing flow schema', function () {
    expect(Schema::hasTable('form_signing_steps'))->toBeTrue()
        ->and(Schema::hasTable('form_submission_participants'))->toBeTrue();

    expect(Schema::hasColumns('form_submissions', [
        'routing_status', 'current_routing_order', 'revision',
        'routing_started_at', 'routing_completed_at', 'form_structure_hash',
    ]))->toBeTrue();

    expect(Schema::hasColumns('forms', ['signing_flow_enabled', 'signing_flow_settings']))->toBeTrue();

    expect(Schema::hasColumns('form_submission_participants', [
        'form_submission_id', 'form_signing_step_id', 'revision', 'routing_order',
        'action', 'status', 'email', 'access_token_hash', 'token_expires_at',
        'content_hash', 'evidence_chain_tip', 'snapshot',
    ]))->toBeTrue();
});

it('leaves every existing submission outside a signing flow', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $submission = $form->submissions()->create([
        'data' => ['field' => 'value'],
        'status' => \App\Models\Forms\FormSubmission::STATUS_COMPLETED,
    ]);

    expect($submission->routing_status)->toBeNull()
        ->and($submission->revision)->toBe(0)
        ->and($submission->hasActiveSigningFlow())->toBeFalse()
        ->and($form->signing_flow_enabled)->toBeFalse();
});
