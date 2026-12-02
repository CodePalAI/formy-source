<?php

use App\Events\Evidence\EvidenceOperationalAlert;
use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Plane\FakeEvidencePlane;
use App\Services\Evidence\Trust\PinnedTrust;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Storage;

beforeEach(function () {
    config(['evidence.storage_disk' => 'local', 'evidence.environment' => 'test', 'evidence.plane_driver' => 'fake', 'evidence.fake_plane.state_path' => null]);
    Storage::fake('local');
    $plane = app(EvidencePlane::class);
    if ($plane instanceof FakeEvidencePlane) {
        $plane->reset();
    }
});

it('mirrors and serves a verified root from storage', function () {
    $date = now('UTC')->subDay()->format('Y-m-d');

    $this->getJson("/evidence/roots/{$date}")->assertOk()->assertJsonPath('date', $date);
    expect(Storage::disk('local')->exists("evidence/roots/{$date}.jws"))->toBeTrue();

    $this->getJson("/evidence/roots/{$date}")->assertOk()->assertHeader('Cache-Control');
});

it('rejects invalid root dates and a root that fails pinned verification', function () {
    $this->getJson('/evidence/roots/not-a-date')->assertNotFound();
    $this->getJson('/evidence/roots/' . now('UTC')->format('Y-m-d'))->assertNotFound();

    $date = now('UTC')->subDay()->format('Y-m-d');
    $fakeTrust = new PinnedTrust(app(EvidencePlane::class));
    app()->instance(PinnedTrust::class, $fakeTrust);
    $plane = Mockery::mock(EvidencePlane::class);
    $plane->shouldReceive('root')->andReturn(['root' => 'bad.jws.value']);
    app()->instance(EvidencePlane::class, $plane);

    $this->getJson("/evidence/roots/{$date}")->assertStatus(503);
});

it('mirror-roots stores verified roots', function () {
    Event::fake([EvidenceOperationalAlert::class]);
    $date = now('UTC')->subDay()->format('Y-m-d');

    Artisan::call('evidence:mirror-roots');
    expect(Storage::disk('local')->exists("evidence/roots/{$date}.jws"))->toBeTrue();
});
