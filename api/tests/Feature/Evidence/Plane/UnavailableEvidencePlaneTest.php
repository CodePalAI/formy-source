<?php

use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Plane\FakeEvidencePlane;
use App\Services\Evidence\Plane\PlaneException;
use App\Services\Evidence\Plane\UnavailableEvidencePlane;
use App\Services\Evidence\Trust\PinnedTrust;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;
use Tests\Support\Evidence\H2cFixtures;

// Production before the app is connected to the plane (step 8 of
// ops/signing-service/owner-guide.md): evidence is off and no plane is configured,
// so the default fake driver is selected, and the fake plane is refused.
beforeEach(function () {
    config([
        'evidence.enabled' => false,
        'evidence.plane_driver' => 'fake',
        'evidence.environment' => 'development',
        'evidence.storage_disk' => 'local',
        'evidence.trust.path' => storage_path('framework/testing/evidence-unconnected-no-pin'),
    ]);
    Storage::fake('local');
    $this->app->detectEnvironment(fn () => 'production');
    $this->app->forgetInstance(EvidencePlane::class);
    $this->app->forgetInstance(PinnedTrust::class);
    Cache::forget('evidence.plane_readiness.v1');
});

it('I-15 binds a plane that fails every call as unavailable, and still refuses the fake plane', function () {
    $plane = app(EvidencePlane::class);

    expect($plane)->toBeInstanceOf(UnavailableEvidencePlane::class)
        ->and(fn () => $plane->status())->toThrow(function (PlaneException $exception) {
            expect($exception->errorCode)->toBe(PlaneException::ERROR_UNAVAILABLE);
        })
        ->and(fn () => $plane->trustBundle())->toThrow(PlaneException::class)
        ->and(fn () => app(FakeEvidencePlane::class))->toThrow(RuntimeException::class, 'refused in production');
});

it('I-15 binds the same plane when only the evidence environment is production', function () {
    $this->app->detectEnvironment(fn () => 'testing');
    config(['evidence.environment' => 'production']);

    expect(app(EvidencePlane::class))->toBeInstanceOf(UnavailableEvidencePlane::class);
});

it('I-15 keeps every evidence endpoint answering before the plane is connected', function () {
    [$user, , $form] = H2cFixtures::userWorkspaceForm($this);
    $submission = H2cFixtures::submission($form);
    $this->actingAs($user);

    // The submission viewer asks this for every submission.
    $this->getJson("/open/forms/{$form->id}/submissions/{$submission->id}/evidence")
        ->assertOk()
        ->assertJsonPath('profile', 'standard');
    $this->getJson("/open/forms/{$form->id}/evidence-admission")->assertOk();
    $this->getJson('/evidence/trust-bundle')->assertStatus(503)->assertJsonPath('code', 'trust_not_pinned');
    $this->getJson('/evidence/service-status')->assertOk()->assertJsonPath('state', 'paused');
    $this->getJson('/evidence/roots/' . now('UTC')->subDays(2)->format('Y-m-d'))->assertStatus(503);
    $this->getJson('/evidence/copies/' . str_repeat('a', 43))->assertNotFound();
});
