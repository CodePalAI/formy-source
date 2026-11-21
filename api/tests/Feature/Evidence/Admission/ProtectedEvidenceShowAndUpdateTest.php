<?php

require_once __DIR__ . '/../Support/H1ProtectedEvidenceHelpers.php';

use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Plane\FakeEvidencePlane;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;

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

it('returns exact protected standard and blocked show evidence blocks and does not cache bindings', function (): void {
    $protected = h1_form();
    $standard = h1_form(['signing_evidence_profile' => 'standard']);
    $blocked = h1_form(['signing_document_type' => 'will']);
    config(['evidence.pilot_workspace_ids' => [(string) $protected->workspace_id, (string) $standard->workspace_id, (string) $blocked->workspace_id]]);

    $first = $this->getJson(route('forms.show', $protected->slug))->assertOk()->json('evidence');
    $second = $this->getJson(route('forms.show', $protected->slug))->assertOk()->json('evidence');
    $standardBlock = $this->getJson(route('forms.show', $standard->slug))->assertOk()->json('evidence');
    $blockedBlock = $this->getJson(route('forms.show', $blocked->slug))->assertOk()->json('evidence');

    expect($first)->toMatchArray([
        'profile' => 'protected',
        'availability' => 'available',
        'purpose' => 'business_agreement',
        'capacity' => 'self',
    ])->and($first['binding'])->toBeString()
        ->and($first['binding'])->not->toBe($second['binding'])
        ->and($standardBlock)->toBe(['profile' => 'standard'])
        ->and($blockedBlock)->toBe(['profile' => 'blocked']);
});

it('shows protected evidence block to the owner viewing their own form', function (): void {
    [$user, $workspace] = h1_user_workspace();
    $form = $this->createForm($user, $workspace, [
        'properties' => [['id' => 'sig', 'name' => 'Signature', 'type' => 'signature', 'hidden' => false]],
        'signing_document_type' => 'business_agreement',
        'signing_evidence_profile' => 'protected',
        'signing_signer_capacity' => 'self',
    ]);

    $this->actingAsUser($user);
    $this->getJson(route('forms.show', $form->slug))
        ->assertOk()
        ->assertJsonPath('evidence.profile', 'protected');
});

it('validates protected evidence fields on form update', function (array $patch, string $field): void {
    [$user, $workspace] = h1_user_workspace();
    $form = $this->createForm($user, $workspace, [
        'properties' => [['id' => 'sig', 'name' => 'Signature', 'type' => 'signature', 'hidden' => false]],
        'signing_document_type' => 'business_agreement',
        'signing_evidence_profile' => 'protected',
        'signing_signer_capacity' => 'self',
    ]);
    if (isset($patch['custom_css'])) {
        $form->forceFill(['signing_evidence_profile' => 'standard'])->save();
    }
    $payload = array_merge($form->fresh()->toArray(), $patch, ['expected_revision' => $form->fresh()->definition_revision]);

    $this->actingAsUser($user);
    $this->putJson(route('open.forms.update', $form), $payload)
        ->assertStatus(422)
        ->assertJsonValidationErrors([$field]);
})->with([
    'invalid profile' => [['signing_evidence_profile' => 'gold'], 'signing_evidence_profile'],
    'capacity not allowed' => [['signing_signer_capacity' => 'parent_or_guardian'], 'signing_signer_capacity'],
    'opt in refused first reason' => [['signing_evidence_profile' => 'protected', 'custom_css' => 'body{}'], 'signing_evidence_profile'],
    'blocked purpose' => [['signing_document_type' => 'will'], 'signing_document_type'],
]);

it('I-20 blocks forbidden purposes and keeps lawyer-first and unlisted purposes on standard evidence', function (): void {
    $blocked = h1_form(['signing_document_type' => 'will']);
    $lawyerFirst = h1_form(['signing_document_type' => 'residential_lease_brokerage']);
    $unlisted = h1_form(['signing_document_type' => 'general']);
    config(['evidence.pilot_workspace_ids' => [(string) $blocked->workspace_id, (string) $lawyerFirst->workspace_id, (string) $unlisted->workspace_id]]);

    $this->getJson(route('forms.show', $blocked->slug))->assertOk()->assertJsonPath('evidence.profile', 'blocked');
    $this->getJson(route('forms.show', $lawyerFirst->slug))->assertOk()->assertJsonPath('evidence.profile', 'standard');
    $this->getJson(route('forms.show', $unlisted->slug))->assertOk()->assertJsonPath('evidence.profile', 'standard');
});
