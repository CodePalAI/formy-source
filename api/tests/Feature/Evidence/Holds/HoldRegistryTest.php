<?php

use App\Events\Evidence\EvidenceOperationalAlert;
use App\Models\Evidence\EvidenceHold;
use App\Services\Evidence\Holds\HoldRegistry;
use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Plane\FakeEvidencePlane;
use App\Services\Evidence\Retention\EvidenceDeletion;
use App\Services\Evidence\Support\EvidenceActor;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Str;
use Tests\Support\Evidence\H2cFixtures;

beforeEach(function () {
    config(['evidence.environment' => 'test', 'evidence.plane_driver' => 'fake', 'evidence.fake_plane.state_path' => null]);
    $plane = app(EvidencePlane::class);
    if ($plane instanceof FakeEvidencePlane) {
        $plane->reset();
    }
});

it('places releases and detects request and workspace holds', function () {
    [$user, , $form] = H2cFixtures::userWorkspaceForm($this);
    $submission = H2cFixtures::submission($form, ['signature_evidence' => []]);
    $request = H2cFixtures::request($form, $submission);
    $actor = EvidenceActor::fromUser($user, 'owner');
    $registry = app(HoldRegistry::class);

    $hold = $registry->place(['type' => 'request', 'ref' => $request->id], 'litigation', 'case', $actor);
    expect($registry->isHeld($request))->toBeTrue()
        ->and($registry->activeFor($request))->toHaveCount(1);

    // G09 F1: the operator releases on the plane; the app learns of it from the sync.
    $changeRef = (string) Str::uuid();
    app(EvidencePlane::class)->releaseHold($hold->id, $actor, $changeRef);
    expect($registry->isHeld($request->refresh()))->toBeTrue();
    $registry->sync();
    expect($registry->isHeld($request->refresh()))->toBeFalse()
        ->and($hold->refresh()->release_change_id)->toBe($changeRef)
        ->and($hold->note)->toBe('case')
        ->and($hold->released_by)->toBe($actor);

    $registry->place(['type' => 'workspace', 'ref' => (string) $request->workspace_id], 'regulator', null, $actor);
    expect($registry->isHeld($request))->toBeTrue();
});

it('rejects invalid hold scopes and reasons', function () {
    $registry = app(HoldRegistry::class);
    $actor = EvidenceActor::system('test');

    expect(fn () => $registry->place(['type' => 'form', 'ref' => '1'], 'litigation', null, $actor))->toThrow(InvalidArgumentException::class)
        ->and(fn () => $registry->place(['type' => 'request', 'ref' => '1'], 'bad', null, $actor))->toThrow(InvalidArgumentException::class);
});

it('syncs plane holds and alerts on mirror mismatch', function () {
    Event::fake([EvidenceOperationalAlert::class]);
    $registry = app(HoldRegistry::class);
    $actor = EvidenceActor::system('test');
    $registry->place(['type' => 'workspace', 'ref' => '123'], 'other', null, $actor);

    app(EvidencePlane::class)->releaseHold(EvidenceHold::query()->first()->id, $actor, 'change');
    $count = $registry->sync();

    expect($count)->toBeGreaterThanOrEqual(1)
        ->and(EvidenceHold::query()->first()->refresh()->released_at)->not->toBeNull();

    EvidenceHold::query()->create([
        'id' => (string) Illuminate\Support\Str::uuid7(),
        'scope_type' => 'request',
        'scope_ref' => 'missing',
        'reason_code' => 'other',
        'placed_at' => now(),
    ]);
    $registry->sync();
    Event::assertDispatched(EvidenceOperationalAlert::class, fn ($event) => $event->code === 'hold_mirror_mismatch');
});

it('G09 F1 mirrors the real plane hold shape, keeps console notes and adds holds placed outside the console', function () {
    Event::fake([EvidenceOperationalAlert::class]);
    [$user, , $form] = H2cFixtures::userWorkspaceForm($this);
    $request = H2cFixtures::request($form, H2cFixtures::submission($form, ['signature_evidence' => []]));
    $owner = EvidenceActor::fromUser($user, 'owner');
    $operator = ['id' => 'owner', 'role' => 'owner', 'display' => 'Owner (operator session)'];
    $consoleId = (string) Str::uuid7();
    $outsideId = (string) Str::uuid7();
    $releasedId = (string) Str::uuid7();
    $changeRef = (string) Str::uuid();
    EvidenceHold::query()->create(['id' => $consoleId, 'scope_type' => 'workspace', 'scope_ref' => (string) $request->workspace_id, 'reason_code' => 'litigation', 'note' => 'court order 12', 'placed_by' => $owner, 'placed_at' => now()->subHour()]);
    $plane = Mockery::mock(EvidencePlane::class);
    $plane->shouldReceive('holds')->andReturn([
        ['id' => $consoleId, 'scope_type' => 'workspace', 'scope_ref' => (string) $request->workspace_id, 'reason_code' => 'litigation', 'placed_by' => json_encode($owner), 'placed_at' => now()->subHour()->toJSON(), 'released_at' => null, 'released_by' => null, 'release_change_ref' => null],
        ['id' => $outsideId, 'scope_type' => 'request', 'scope_ref' => (string) $request->id, 'reason_code' => 'regulator', 'placed_by' => json_encode($operator), 'placed_at' => now()->toJSON(), 'released_at' => null, 'released_by' => null, 'release_change_ref' => null],
        ['id' => $releasedId, 'scope_type' => 'request', 'scope_ref' => (string) $request->id, 'reason_code' => 'other', 'placed_by' => json_encode($owner), 'placed_at' => now()->subDay()->toJSON(), 'released_at' => now()->toJSON(), 'released_by' => json_encode($operator), 'release_change_ref' => $changeRef],
    ]);
    $registry = new HoldRegistry($plane, app(EvidenceDeletion::class));

    expect($registry->sync())->toBe(3);
    expect(EvidenceHold::query()->findOrFail($consoleId)->note)->toBe('court order 12')
        ->and(EvidenceHold::query()->findOrFail($outsideId)->note)->toBeNull()
        ->and(EvidenceHold::query()->findOrFail($outsideId)->placed_by)->toBe($operator)
        ->and(EvidenceHold::query()->findOrFail($releasedId)->released_by)->toBe($operator)
        ->and(EvidenceHold::query()->findOrFail($releasedId)->release_change_id)->toBe($changeRef)
        ->and($registry->activeFor($request)->pluck('id')->sort()->values()->all())->toBe(collect([$consoleId, $outsideId])->sort()->values()->all());
    Event::assertNotDispatched(EvidenceOperationalAlert::class, fn ($event) => $event->code === 'hold_mirror_mismatch');
});
