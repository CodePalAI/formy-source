<?php

use App\Events\Evidence\EvidenceOperationalAlert;
use App\Models\Evidence\EvidenceLegacyLeaf;
use App\Models\Evidence\EvidenceLegacySnapshot;
use App\Models\Forms\FormSubmission;
use App\Services\Evidence\Capture\CaptureLeaseProvider;
use App\Services\Evidence\Core\CanonicalJson;
use App\Services\Evidence\Core\Merkle;
use App\Services\Evidence\Legacy\LegacyInventoryBuilder;
use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Plane\FakeEvidencePlane;
use App\Services\Evidence\Trust\PinnedTrust;
use App\Services\Signature\SignatureEvidenceIntegrity;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Tests\Support\Evidence\H2cFixtures;

beforeEach(function () {
    config([
        'evidence.environment' => 'test',
        'evidence.plane_driver' => 'fake',
        'evidence.fake_plane.state_path' => null,
        'evidence.legacy_blinding_secret' => 'base64:' . base64_encode(str_repeat('s', 32)),
    ]);
    $plane = app(EvidencePlane::class);
    if ($plane instanceof FakeEvidencePlane) {
        $plane->reset();
    }
});

function legacySubmission($test, string $status = 'unsealed', int $minutesOld = 20): FormSubmission
{
    [, , $form] = H2cFixtures::userWorkspaceForm($test);
    $submission = H2cFixtures::submission($form, [], ['name' => $status]);
    $evidence = ['version' => 1, 'document_hash' => FormSubmission::computeDocumentHash($submission->data)];
    if ($status === 'valid') {
        $evidence = SignatureEvidenceIntegrity::seal($submission, $evidence);
    } elseif ($status === 'invalid') {
        $evidence['version'] = 2;
    }
    $submission->forceFill([
        'meta' => ['signature_evidence' => $evidence],
        'is_signed' => true,
    ])->save();
    // created_at is part of the response identity, so the model refuses to
    // move it; backdate the row directly.
    DB::table('form_submissions')->where('id', $submission->id)->update([
        'created_at' => now()->subMinutes($minutesOld),
        'updated_at' => now()->subMinutes($minutesOld),
    ]);

    return $submission->refresh();
}

it('freezes first and incremental legacy snapshots with sorted blinded leaves and seal statuses', function () {
    legacySubmission($this, 'valid');
    legacySubmission($this, 'invalid');
    legacySubmission($this, 'unsealed');

    $snapshot = app(LegacyInventoryBuilder::class)->freeze();
    expect($snapshot)->not->toBeNull()
        ->and($snapshot->status)->toBe('signed')
        ->and($snapshot->tree_size)->toBe(3)
        ->and($snapshot->counts)->toBe(['valid' => 1, 'invalid' => 1, 'unsealed' => 1]);
    $refs = EvidenceLegacyLeaf::query()->where('evidence_legacy_snapshot_id', $snapshot->id)->orderBy('leaf_index')->pluck('submission_ref')->all();
    $sorted = $refs;
    sort($sorted);
    expect($refs)->toBe($sorted);

    legacySubmission($this, 'unsealed');
    $second = app(LegacyInventoryBuilder::class)->freeze();
    expect($second->previous_watermark)->toBe($snapshot->watermark)
        ->and($second->tree_size)->toBe(1)
        ->and($second->root_jws)->not->toBeNull();
});

it('returns null when there are no new leaves and excludes fresh submissions with the ten minute lag', function () {
    legacySubmission($this, 'unsealed');
    expect(app(LegacyInventoryBuilder::class)->freeze())->not->toBeNull();
    expect(app(LegacyInventoryBuilder::class)->freeze())->toBeNull();

    legacySubmission($this, 'unsealed', minutesOld: 1);
    expect(app(LegacyInventoryBuilder::class)->freeze())->toBeNull();
});

it('builds an inclusion proof that verifies against the stored root', function () {
    $submission = legacySubmission($this, 'unsealed');
    $snapshot = app(LegacyInventoryBuilder::class)->freeze();
    $proof = app(LegacyInventoryBuilder::class)->proofForSubmission($submission->id);
    $leafBytes = CanonicalJson::encode(array_merge(['type' => 'formy.evidence.legacy-leaf/v1'], $proof['leaf']));

    expect(Merkle::verifyInclusion(
        $leafBytes,
        $proof['leaf_index'],
        $snapshot->tree_size,
        array_map('hex2bin', $proof['audit_path']),
        hex2bin(substr($snapshot->root_digest, 8)),
    ))->toBeTrue();
});

it('cleans failed snapshot leaves and alerts', function () {
    Event::fake([EvidenceOperationalAlert::class]);
    legacySubmission($this, 'unsealed');
    $fakePlane = app(EvidencePlane::class);
    $leaseProvider = new CaptureLeaseProvider($fakePlane);
    $plane = Mockery::mock(EvidencePlane::class);
    $plane->shouldReceive('signLegacyRoot')->andThrow(new RuntimeException('plane down'));
    $trust = new PinnedTrust($fakePlane);

    try {
        (new LegacyInventoryBuilder($leaseProvider, $plane, $trust))->freeze();
    } catch (RuntimeException) {
        // expected
    }

    $snapshot = EvidenceLegacySnapshot::query()->first();
    expect($snapshot->status)->toBe('failed')
        ->and(EvidenceLegacyLeaf::query()->where('evidence_legacy_snapshot_id', $snapshot->id)->count())->toBe(0);
    Event::assertDispatched(EvidenceOperationalAlert::class, fn ($event) => $event->code === 'legacy_freeze_failed');
});

it('fails clearly when the blinding secret is missing', function () {
    config(['evidence.legacy_blinding_secret' => null]);
    legacySubmission($this, 'unsealed');

    expect(fn () => Artisan::call('evidence:legacy-freeze'))->toThrow(RuntimeException::class, 'legacy_blinding_secret_missing');
});
