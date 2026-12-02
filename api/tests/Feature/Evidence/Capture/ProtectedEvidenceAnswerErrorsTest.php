<?php

require_once __DIR__ . '/../Support/H1ProtectedEvidenceHelpers.php';

use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Plane\FakeEvidencePlane;
use App\Services\Evidence\Plane\PlaneException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;

beforeEach(function (): void {
    Storage::fake('local');
    config([
        'filesystems.default' => 'local',
        'evidence.enabled' => true,
        'evidence.environment' => 'test',
        'evidence.staging_disk' => 'local',
        'evidence.binding.secret' => str_repeat('c', 32),
        'evidence.fake_plane.state_path' => null,
    ]);
    Cache::forget('evidence.plane_readiness.v1');
    $plane = new FakeEvidencePlane();
    $plane->reset();
    $this->app->instance(EvidencePlane::class, $plane);
});

it('rejects framed protected answer', function (): void {
    $form = h1_form();
    $payload = h1_payload($form);
    $payload['evidence']['framed'] = true;
    $this->postJson(route('forms.answer', $form->slug), $payload)->assertStatus(422)->assertJsonPath('code', 'protected_entry_point_inactive')->assertJsonValidationErrors(['evidence.framed']);
});

it('rejects edit link, partial and bulk protected answer flags', function (string $field, mixed $value): void {
    $form = h1_form();
    $this->postJson(route('forms.answer', $form->slug), h1_payload($form, [$field => $value]))
        ->assertStatus(422)
        ->assertJsonPath('code', 'protected_entry_point_inactive')
        ->assertJsonValidationErrors([$field]);
})->with([
    'submission_id' => ['submission_id', 'abc123'],
    'submission_hash' => ['submission_hash', 'hash'],
    'is_partial' => ['is_partial', true],
    'bulk_invite_token' => ['bulk_invite_token', 'token'],
]);

it('maps paused and unavailable planes to retryable evidence unavailable', function (string $mode): void {
    $form = h1_form();
    h1_binding($form);
    /** @var FakeEvidencePlane $plane */
    $plane = app(EvidencePlane::class);
    if ($mode === 'paused') {
        $plane->forcePause();
    } else {
        $plane->failNext('lease', new PlaneException('unavailable', 'down', 503, true));
    }
    Cache::forget('evidence.plane_readiness.v1');

    $this->postJson(route('forms.answer', $form->slug), h1_payload($form))
        ->assertStatus(503)
        ->assertHeader('Retry-After', '30')
        ->assertJsonPath('code', 'evidence_unavailable')
        ->assertJsonPath('retry_after', 30);
})->with(['paused', 'unavailable']);

it('rejects capacity not acknowledged', function (): void {
    $form = h1_form(['signing_signer_capacity' => 'organization_representative']);
    $payload = h1_payload($form);
    $payload['evidence']['capacity_acknowledged'] = false;
    $this->postJson(route('forms.answer', $form->slug), $payload)->assertStatus(422)->assertJsonPath('code', 'evidence_capacity_required')->assertJsonValidationErrors(['evidence.capacity_acknowledged']);
});

it('rejects malformed binding', function (): void {
    $form = h1_form();
    $payload = h1_payload($form);
    $payload['evidence']['binding'] = 'not-a-token';

    $this->postJson(route('forms.answer', $form->slug), $payload)
        ->assertStatus(422)
        ->assertJsonPath('code', 'evidence_binding_invalid')
        ->assertJsonValidationErrors(['evidence.binding']);
});

it('rejects binding for another form', function (): void {
    $form = h1_form();
    $other = h1_form();
    config(['evidence.pilot_workspace_ids' => [(string) $form->workspace_id, (string) $other->workspace_id]]);
    $payload = h1_payload($form);
    $payload['evidence']['binding'] = h1_binding($other);

    $this->postJson(route('forms.answer', $form->slug), $payload)
        ->assertStatus(422)
        ->assertJsonPath('code', 'evidence_binding_invalid')
        ->assertJsonValidationErrors(['evidence.binding']);
});

it('rejects tampered binding', function (): void {
    $form = h1_form();
    $payload = h1_payload($form);
    $payload['evidence']['binding'] = substr(h1_binding($form), 0, -1) . 'x';

    $this->postJson(route('forms.answer', $form->slug), $payload)
        ->assertStatus(422)
        ->assertJsonPath('code', 'evidence_binding_invalid')
        ->assertJsonValidationErrors(['evidence.binding']);
});

it('I-5 maps changed definition and expired binding to evidence form changed', function (string $case): void {
    $form = h1_form();
    $binding = h1_binding($form);
    if ($case === 'definition') {
        $props = $form->properties;
        $props[] = ['id' => 'later', 'name' => 'Later', 'type' => 'text', 'hidden' => false];
        $form->update(['properties' => $props]);
    } else {
        Carbon\CarbonImmutable::setTestNow(Carbon\CarbonImmutable::now('UTC')->addHours(25));
    }
    $payload = h1_payload($form);
    $payload['evidence']['binding'] = $binding;

    $this->postJson(route('forms.answer', $form->slug), $payload)
        ->assertStatus(409)
        ->assertJsonPath('code', 'evidence_form_changed');
    Carbon\CarbonImmutable::setTestNow();
})->with(['definition', 'expired']);

it('rejects each consent failure on its exact field', function (array $consentOverride, string $field): void {
    $form = h1_form();
    $payload = h1_payload($form);
    $payload['signature_consent'] = array_replace($payload['signature_consent'], $consentOverride);
    foreach ($consentOverride as $key => $value) {
        if ($value === '__unset__') {
            unset($payload['signature_consent'][$key]);
        }
    }

    $this->postJson(route('forms.answer', $form->slug), $payload)
        ->assertStatus(422)
        ->assertJsonValidationErrors([$field]);
})->with([
    'accepted false' => [['accepted' => false], 'signature_consent.accepted'],
    'accepted missing' => [['accepted' => '__unset__'], 'signature_consent.accepted'],
    'unknown version' => [['disclosure_version' => 'pdf-v2'], 'signature_consent.disclosure_version'],
    'missing locale' => [['agreement_locale' => '__unset__'], 'signature_consent.agreement_locale'],
    'wrong hash' => [['disclosure_hash' => str_repeat('0', 64)], 'signature_consent.disclosure_hash'],
    'bad accepted_at' => [['accepted_at' => 'not-a-date'], 'signature_consent.accepted_at'],
]);
