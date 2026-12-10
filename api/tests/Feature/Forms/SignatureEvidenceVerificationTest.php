<?php

use App\Events\Forms\FormSubmitted;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\Forms\FormSubmission;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Str;
use Vinkla\Hashids\Facades\Hashids;

/**
 * Public evidence-verification endpoint. A relying party holding the reference
 * from a completion certificate can confirm the signed submission is intact —
 * without authenticating and without exposing the signer's raw IP / user-agent.
 */

$makeSignedSubmission = function ($test) {
    Event::fake([FormSubmitted::class]);

    $user = $test->actingAsUser();
    $workspace = $test->createUserWorkspace($user);
    $sigId = 'sig_' . Str::uuid()->toString();
    $nameId = 'name_' . Str::uuid()->toString();
    $form = $test->createForm($user, $workspace, [
        'properties' => [
            ['id' => $nameId, 'type' => 'text', 'name' => 'Name'],
            ['id' => $sigId, 'type' => 'signature', 'name' => 'Signature'],
        ],
    ]);

    $job = new StoreFormSubmissionJob($form, [
        $nameId => 'Jane Doe',
        $sigId => \Tests\Helpers\SignatureFixtures::png(),
        'submitter_ip' => '203.0.113.7',
        'submitter_user_agent' => 'Mozilla/5.0',
        'signature_consent' => ['accepted' => true, 'disclosure_version' => 'he-v1'],
        'signature_audit_trail' => [
            ['type' => 'form_opened', 'at' => '2026-06-17T08:00:00Z'],
            ['type' => 'signature_drawn', 'at' => '2026-06-17T08:00:10Z'],
        ],
    ]);
    $job->handle();

    return FormSubmission::findOrFail($job->getSubmissionId());
};

it('verifies an intact signed submission by reference', function () use ($makeSignedSubmission) {
    $submission = $makeSignedSubmission($this);

    $this->postJson(route('signature.verify'), ['reference' => $submission->public_id])
        ->assertSuccessful()
        ->assertJsonPath('verification.valid', true)
        ->assertJsonPath('verification.checks.document_integrity', 'verified')
        ->assertJsonPath('verification.checks.audit_trail', 'verified')
        ->assertJsonPath('verification.consent.present', true);
});

it('does not expose the raw signing context publicly', function () use ($makeSignedSubmission) {
    $submission = $makeSignedSubmission($this);

    $response = $this->postJson(route('signature.verify'), ['reference' => $submission->public_id])
        ->assertSuccessful()
        ->json('verification');

    expect($response)->not->toHaveKey('ip_address');
    expect($response)->not->toHaveKey('user_agent');
});

it('reports a document-integrity failure when stored answers are tampered with', function () use ($makeSignedSubmission) {
    $submission = $makeSignedSubmission($this);

    // Tamper with the stored answers without recomputing the bound hash
    // This deliberately simulates out-of-band database tampering, not a native writer.
    \Illuminate\Support\Facades\DB::table('form_submissions')->where('id', $submission->id)
        ->update(['data' => json_encode(['name' => 'Mallory'])]);

    $this->postJson(route('signature.verify'), ['reference' => $submission->public_id])
        ->assertSuccessful()
        ->assertJsonPath('verification.valid', false)
        ->assertJsonPath('verification.checks.document_integrity', 'failed');
});

it('returns 404 for an unknown reference', function () {
    $this->postJson(route('signature.verify'), ['reference' => Str::uuid()->toString()])
        ->assertStatus(404)
        ->assertJsonPath('found', false);
});

it('rejects legacy Hashid certificate references', function () use ($makeSignedSubmission) {
    $submission = $makeSignedSubmission($this);

    $this->postJson(route('signature.verify'), [
        'reference' => Hashids::encode($submission->id),
    ])->assertNotFound()->assertJsonPath('found', false);
});

it('backfills only missing public ids and is safe to rerun', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $existingUuid = Str::uuid()->toString();

    $legacy = $form->submissions()->create(['data' => [], 'public_id' => null]);
    $existing = $form->submissions()->create(['data' => [], 'public_id' => $existingUuid]);

    $migration = require database_path('migrations/2026_06_20_000000_backfill_public_id_on_form_submissions_table.php');
    $migration->up();

    expect(Str::isUuid($legacy->fresh()->public_id))->toBeTrue()
        ->and($existing->fresh()->public_id)->toBe($existingUuid);

    $backfilledUuid = $legacy->fresh()->public_id;
    $migration->up();

    expect($legacy->fresh()->public_id)->toBe($backfilledUuid)
        ->and($existing->fresh()->public_id)->toBe($existingUuid);
});

it('validates that a reference is required', function () {
    $this->postJson(route('signature.verify'), [])
        ->assertStatus(422);
});
