<?php

require_once __DIR__ . '/../Support/H1ProtectedEvidenceHelpers.php';

use App\Models\BulkSend;
use App\Services\BulkSend\BulkSendService;
use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Plane\FakeEvidencePlane;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpKernel\Exception\HttpException;

beforeEach(function (): void {
    Storage::fake('local');
    config([
        'evidence.enabled' => true,
        'evidence.environment' => 'test',
        'evidence.binding.secret' => str_repeat('b', 32),
        'evidence.fake_plane.state_path' => null,
    ]);
    Cache::forget('evidence.plane_readiness.v1');
    $plane = new FakeEvidencePlane();
    $plane->reset();
    $this->app->instance(EvidencePlane::class, $plane);
});

it('external signing api is excluded because signing requests are multi-party rule 10', function (): void {
    $form = h1_form(['signing_flow_enabled' => true]);

    $decision = app(App\Services\Evidence\Admission\ProfileAdmission::class)->evaluate($form);

    expect($decision->profile)->toBe('standard')
        ->and($decision->reasons[0]->code)->toBe('multi_party_not_in_pilot');
});

it('bulk send service rejects a protected-profile form', function (): void {
    $form = h1_form();
    $bulk = BulkSend::query()->create([
        'workspace_id' => $form->workspace_id,
        'form_id' => $form->id,
        'created_by' => $form->creator_id,
        'name' => 'Protected batch',
        'mode' => BulkSend::MODE_SIGN,
        'status' => BulkSend::STATUS_QUEUED,
        'total_recipients' => 0,
        'form_revision' => $form->fresh()->definition_revision,
    ]);

    expect(fn () => BulkSendService::make()->dispatch($form->creator, $bulk->fresh(['form', 'workspace', 'recipients'])))
        ->toThrow(HttpException::class, trans('evidence.errors.protected_entry_point_inactive'));
});

it('multi-party signing flow is excluded by admission rule 10', function (): void {
    $form = h1_form(['signing_flow_enabled' => true]);

    $decision = app(App\Services\Evidence\Admission\ProfileAdmission::class)->evaluate($form);

    expect($decision->profile)->toBe('standard')
        ->and($decision->reasons[0]->code)->toBe('multi_party_not_in_pilot');
});

it('edit link entry point is rejected by the public answer route', function (): void {
    $form = h1_form();

    $this->postJson(route('forms.answer', $form->slug), h1_payload($form, ['submission_id' => 42]))
        ->assertStatus(422)
        ->assertJsonValidationErrors(['submission_id']);
});
