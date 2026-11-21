<?php

use App\Models\Evidence\EvidenceRequest;
use App\Services\Evidence\Core\Digest;
use App\Services\Evidence\Holds\HoldRegistry;
use App\Services\Evidence\Retention\ScratchSweeper;
use App\Services\Evidence\Support\EvidenceActor;
use Illuminate\Support\Facades\Storage;
use Tests\Support\Evidence\H2cFixtures;

beforeEach(function () {
    config(['evidence.storage_disk' => 'local', 'evidence.staging_disk' => 'local', 'evidence.retention.scratch_days' => 7]);
    Storage::fake('local');
});

it('sweeps cancelled failed old orphan and revoked scratch without completed objects', function () {
    [, , $form] = H2cFixtures::userWorkspaceForm($this);
    $submission = H2cFixtures::submission($form, ['signature_evidence' => []]);
    $cancelled = H2cFixtures::request($form, $submission, ['status' => EvidenceRequest::STATUS_CANCELLED, 'updated_at' => now()->subDays(8)]);
    Storage::disk('local')->put('evidence/staging/' . $cancelled->id . '/a.txt', 'a');

    $completedSubmission = H2cFixtures::submission($form, ['signature_evidence' => []]);
    $completed = H2cFixtures::completedRequest($form, $completedSubmission);
    Storage::disk('local')->put('evidence/staging/' . $completed->id . '/keep.txt', 'keep');

    $revokedSubmission = H2cFixtures::submission($form, ['signature_evidence' => []]);
    $revoked = H2cFixtures::completedRequest($form, $revokedSubmission, ['id' => (string) Illuminate\Support\Str::uuid7(), 'access_revoked_at' => now()]);
    Storage::disk('local')->put('evidence/staging/' . $revoked->id . '/gone.txt', 'gone');
    Storage::disk('local')->put('evidence/packages/' . $revoked->id . '/pkg.zip', 'zip');
    $revoked->objects()->create([
        'id' => (string) Illuminate\Support\Str::uuid7(),
        'role' => 'approval_input',
        'media_type' => 'application/json',
        'bytes' => 4,
        'digest' => Digest::of('gone'),
        'disk' => 'local',
        'path' => 'evidence/staging/' . $revoked->id . '/gone.txt',
        'plane_state' => 'staged',
    ]);

    $heldSubmission = H2cFixtures::submission($form, ['signature_evidence' => []]);
    $held = H2cFixtures::request($form, $heldSubmission, ['status' => EvidenceRequest::STATUS_CANCELLED, 'updated_at' => now()->subDays(8)]);
    app(HoldRegistry::class)->place(['type' => 'request', 'ref' => $held->id], 'litigation', null, EvidenceActor::system('test'));
    Storage::disk('local')->put('evidence/staging/' . $held->id . '/keep-held.txt', 'held');

    $waitingSubmission = H2cFixtures::submission($form, ['signature_evidence' => []]);
    $waiting = H2cFixtures::completedRequest($form, $waitingSubmission, [
        'id' => (string) Illuminate\Support\Str::uuid7(),
        'access_revoked_at' => now(),
        'deletion_requested_at' => now(),
        'attention_reason' => 'deletion_preserved_by_hold',
    ]);
    Storage::disk('local')->put('evidence/staging/' . $waiting->id . '/keep-waiting.txt', 'waiting');
    Storage::disk('local')->put('evidence/packages/' . $waiting->id . '/keep.zip', 'zip');

    Storage::disk('local')->put('evidence/staging/orphan/file.txt', 'old');
    touch(Storage::disk('local')->path('evidence/staging/orphan/file.txt'), now()->subDays(8)->timestamp);

    $counts = app(ScratchSweeper::class)->sweep();
    expect(Storage::disk('local')->exists('evidence/staging/' . $cancelled->id . '/a.txt'))->toBeFalse()
        ->and(Storage::disk('local')->exists('evidence/staging/orphan/file.txt'))->toBeFalse()
        ->and(Storage::disk('local')->exists('evidence/packages/' . $revoked->id . '/pkg.zip'))->toBeFalse()
        ->and(Storage::disk('local')->exists('evidence/staging/' . $held->id . '/keep-held.txt'))->toBeTrue()
        ->and(Storage::disk('local')->exists('evidence/staging/' . $waiting->id . '/keep-waiting.txt'))->toBeTrue()
        ->and(Storage::disk('local')->exists('evidence/packages/' . $waiting->id . '/keep.zip'))->toBeTrue()
        ->and(Storage::disk('local')->exists('evidence/staging/' . $completed->id . '/keep.txt'))->toBeTrue()
        ->and($counts['staging_requests'])->toBeGreaterThanOrEqual(1);
});
