<?php

use App\Models\Forms\FormSubmission;
use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Plane\FakeEvidencePlane;
use App\Services\Signature\SignerIdentityTokenSigner;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;

beforeEach(function (): void {
    Storage::fake('local');
    config([
        'filesystems.default' => 'local',
        'evidence.enabled' => true,
        'evidence.environment' => 'test',
        'evidence.staging_disk' => 'local',
        'evidence.storage_disk' => 'local',
        'evidence.binding.secret' => str_repeat('c', 32),
        'evidence.fake_plane.state_path' => null,
        'signature.identity_signing_secret' => str_repeat('i', 32),
        'opnform.custom_code.enable_self_hosted' => false,
    ]);
    $this->app->forgetInstance(SignerIdentityTokenSigner::class);
    Cache::forget('evidence.plane_readiness.v1');
    $plane = new FakeEvidencePlane();
    $plane->reset();
    $this->app->instance(EvidencePlane::class, $plane);
    Bus::fake();
});

require_once __DIR__ . '/../Support/H1ProtectedEvidenceHelpers.php';

function h1_protected_response(array $formOverrides = []): array
{
    $form = h1_form($formOverrides);
    test()->postJson(route('forms.answer', $form->slug), h1_payload($form))->assertOk();

    return [$form->fresh(), FormSubmission::query()->where('form_id', $form->id)->sole()];
}

function h1_answers(array $overrides = []): array
{
    return array_replace([
        'amount_a' => '999',
        'amount_b' => 1,
        'sig' => 'data:image/png;base64,' . base64_encode("\x89PNG\r\n\x1A\n" . 'other-png'),
    ], $overrides);
}

it('refuses an owner edit of a response with protected evidence', function (): void {
    [$form, $submission] = h1_protected_response();
    $before = $submission->data;
    $this->actingAs($form->creator, 'api');

    $this->putJson(route('open.forms.submissions.update', [$form->id, $submission->id]), h1_answers([
        'expected_form_revision' => $form->definition_revision,
        'expected_submission_revision' => $submission->submission_revision,
    ]))
        ->assertStatus(423)
        ->assertJsonPath('message', trans('evidence.errors.response_locked'));

    $fresh = $submission->fresh();
    expect($fresh->data)->toBe($before)
        ->and($fresh->isLockedForOwnerEdits())->toBeTrue()
        ->and($fresh->isLockedForExternalWrites())->toBeTrue();
});

it('refuses a respondent edit link after the owner makes the form editable', function (): void {
    [$form, $submission] = h1_protected_response();
    $form->forceFill(['editable_submissions' => true])->save();
    $form = $form->fresh();
    $before = $submission->data;

    $this->postJson(route('forms.answer', $form->slug), h1_answers([
        'submission_id' => $submission->public_id,
        'expected_form_revision' => $form->definition_revision,
        'expected_submission_revision' => $submission->submission_revision,
    ]))
        ->assertForbidden()
        ->assertJsonPath('message', trans('evidence.errors.response_locked'));

    expect($submission->fresh()->data)->toBe($before);
});

it('refuses a matching-record update after the owner enables it', function (): void {
    [$form, $submission] = h1_protected_response();
    $form->forceFill(['database_fields_update' => ['amount_a']])->save();
    $form = $form->fresh();
    $before = $submission->data;

    $this->postJson(route('forms.answer', $form->slug), h1_answers([
        'amount_a' => $before['amount_a'],
        'expected_form_revision' => $form->definition_revision,
    ]))
        ->assertForbidden()
        ->assertJsonPath('message', trans('evidence.errors.response_locked'));

    expect($submission->fresh()->data)->toBe($before)
        ->and(FormSubmission::query()->where('form_id', $form->id)->count())->toBe(1);
});
