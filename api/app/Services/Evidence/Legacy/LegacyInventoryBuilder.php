<?php

namespace App\Services\Evidence\Legacy;

use App\Events\Evidence\EvidenceOperationalAlert;
use App\Models\Evidence\EvidenceLegacyLeaf;
use App\Models\Evidence\EvidenceLegacySnapshot;
use App\Models\Forms\FormSubmission;
use App\Services\Evidence\Capture\CaptureLeaseProvider;
use App\Services\Evidence\Core\CanonicalJson;
use App\Services\Evidence\Core\Digest;
use App\Services\Evidence\Core\EvidenceTime;
use App\Services\Evidence\Core\EvidenceValue;
use App\Services\Evidence\Core\Merkle;
use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Trust\PinnedTrust;
use App\Services\Signature\SignatureEvidenceIntegrity;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;

class LegacyInventoryBuilder
{
    public function __construct(
        private CaptureLeaseProvider $leases,
        private EvidencePlane $plane,
        private PinnedTrust $trust,
    ) {
    }

    /**
     * Freeze legacy submissions up to a stable watermark. The watermark is the
     * highest submission id whose created_at is older than ten minutes, so a
     * transaction that started earlier but commits later with a lower id cannot
     * appear after the snapshot was taken.
     */
    public function freeze(): ?EvidenceLegacySnapshot
    {
        $lock = Cache::lock('evidence:legacy-freeze', 3600);
        if (! $lock->get()) {
            throw new RuntimeException('legacy_freeze_already_running');
        }

        try {
            return $this->freezeLocked();
        } finally {
            $lock->release();
        }
    }

    private function freezeLocked(): ?EvidenceLegacySnapshot
    {
        $secret = $this->secret();
        $this->trust->bundleArray();
        $previous = EvidenceLegacySnapshot::query()->where('status', 'signed')->latest('created_at')->first();
        $previousWatermark = (int) ($previous?->watermark ?? 0);
        $watermark = (int) FormSubmission::query()
            ->where('created_at', '<=', now()->subMinutes(10))
            ->max('id');
        if ($watermark <= $previousWatermark) {
            return null;
        }

        EvidenceLegacySnapshot::query()
            ->where('status', 'building')
            ->where('created_at', '<', now()->subHour())
            ->update(['status' => 'failed', 'error' => 'stale_building']);

        $leaves = [];
        FormSubmission::query()
            ->where('id', '>', $previousWatermark)
            ->where('id', '<=', $watermark)
            ->whereNotNull('meta->signature_evidence')
            ->whereDoesntHave('evidenceRequest')
            ->lazyById(500)
            ->each(function (FormSubmission $submission) use ($secret, &$leaves): void {
                $evidence = EvidenceValue::normalize($submission->meta['signature_evidence']);
                $status = match (SignatureEvidenceIntegrity::verify($submission, $submission->meta['signature_evidence'])) {
                    'verified' => 'valid',
                    'failed' => 'invalid',
                    default => 'unsealed',
                };
                $leaves[] = [
                    'form_submission_id' => $submission->id,
                    'leaf' => [
                        'type' => 'formy.evidence.legacy-leaf/v1',
                        'submission_ref' => hash_hmac('sha256', (string) $submission->id, $secret),
                        'evidence_digest' => Digest::ofValue($evidence),
                        'seal_status' => $status,
                        'nonce' => bin2hex(random_bytes(32)),
                    ],
                ];
            });

        if ($leaves === []) {
            return null;
        }

        $snapshot = EvidenceLegacySnapshot::query()->create([
            'id' => $this->uuid(),
            'watermark' => $watermark,
            'previous_watermark' => $previousWatermark,
            'taken_at' => now(),
            'tree_size' => 0,
            'counts' => ['valid' => 0, 'invalid' => 0, 'unsealed' => 0],
            'status' => 'building',
        ]);

        try {
            usort($leaves, fn (array $a, array $b): int => strcmp($a['leaf']['submission_ref'], $b['leaf']['submission_ref']));
            $leafBytes = array_map(fn (array $row): string => CanonicalJson::encode($row['leaf']), $leaves);
            $root = Digest::fromHex(bin2hex(Merkle::root($leafBytes)));
            $counts = ['valid' => 0, 'invalid' => 0, 'unsealed' => 0];

            DB::transaction(function () use ($snapshot, $leaves, &$counts): void {
                foreach ($leaves as $index => $row) {
                    $counts[$row['leaf']['seal_status']]++;
                    EvidenceLegacyLeaf::query()->create([
                        'id' => $this->uuid(),
                        'evidence_legacy_snapshot_id' => $snapshot->id,
                        'form_submission_id' => $row['form_submission_id'],
                        'submission_ref' => $row['leaf']['submission_ref'],
                        'evidence_digest' => $row['leaf']['evidence_digest'],
                        'seal_status' => $row['leaf']['seal_status'],
                        'nonce' => $row['leaf']['nonce'],
                        'leaf_index' => $index,
                    ]);
                }
            });

            $payload = [
                'type' => 'formy.evidence.legacy-root/v1',
                'environment' => (string) config('evidence.environment', 'development'),
                'snapshot_id' => $snapshot->id,
                'watermark' => (string) $watermark,
                'previous_watermark' => (string) $previousWatermark,
                'taken_at' => EvidenceTime::format($snapshot->taken_at->toDateTimeImmutable()),
                'tree_size' => count($leaves),
                'root' => $root,
                'counts' => $counts,
                'previous' => $previous?->root_jws ? Digest::of($previous->root_jws) : null,
            ];
            $bytes = CanonicalJson::encode($payload);
            $lease = $this->leases->acquire();
            $signed = $this->plane->signLegacyRoot($snapshot->id, $lease->epoch, $bytes);
            $verified = $this->trust->verify((string) ($signed['root'] ?? ''), 'formy-evidence-legacy-root+jws');
            if (! hash_equals($bytes, $verified->payloadBytes)) {
                throw new RuntimeException('legacy_root_payload_mismatch');
            }

            $snapshot->forceFill([
                'tree_size' => count($leaves),
                'root_digest' => $root,
                'root_jws' => (string) ($signed['root'] ?? ''),
                'counts' => $counts,
                'status' => 'signed',
            ])->save();
        } catch (Throwable $exception) {
            DB::transaction(function () use ($snapshot, $exception): void {
                EvidenceLegacyLeaf::query()->where('evidence_legacy_snapshot_id', $snapshot->id)->delete();
                $snapshot->forceFill(['status' => 'failed', 'error' => $exception->getMessage()])->save();
            });
            Event::dispatch(new EvidenceOperationalAlert('legacy_freeze_failed', ['snapshot_id' => $snapshot->id]));
            throw $exception;
        }

        return $snapshot->refresh();
    }

    public function proofForSubmission(int $submissionId): ?array
    {
        $leaf = EvidenceLegacyLeaf::query()
            ->select('evidence_legacy_leaves.*')
            ->join('evidence_legacy_snapshots', 'evidence_legacy_snapshots.id', '=', 'evidence_legacy_leaves.evidence_legacy_snapshot_id')
            ->where('evidence_legacy_leaves.form_submission_id', $submissionId)
            ->where('evidence_legacy_snapshots.status', 'signed')
            ->latest('evidence_legacy_leaves.created_at')
            ->first();
        if (! $leaf) {
            return null;
        }
        $snapshot = EvidenceLegacySnapshot::query()->where('status', 'signed')->findOrFail($leaf->evidence_legacy_snapshot_id);
        $leaves = EvidenceLegacyLeaf::query()->where('evidence_legacy_snapshot_id', $snapshot->id)->orderBy('leaf_index')->get();
        $bytes = $leaves->map(fn ($row): string => CanonicalJson::encode([
            'type' => 'formy.evidence.legacy-leaf/v1',
            'submission_ref' => $row->submission_ref,
            'evidence_digest' => $row->evidence_digest,
            'seal_status' => $row->seal_status,
            'nonce' => $row->nonce,
        ]))->all();

        return [
            'snapshot_id' => $snapshot->id,
            'leaf_index' => $leaf->leaf_index,
            'leaf' => $leaf->only(['submission_ref', 'evidence_digest', 'seal_status', 'nonce']),
            'audit_path' => array_map('bin2hex', Merkle::inclusionProof($bytes, $leaf->leaf_index)),
            'root' => $snapshot->root_digest,
        ];
    }

    private function secret(): string
    {
        $secret = (string) config('evidence.legacy_blinding_secret', '');
        if (str_starts_with($secret, 'base64:')) {
            $secret = (string) base64_decode(substr($secret, 7), true);
        }
        if (strlen($secret) < 32) {
            throw new RuntimeException('legacy_blinding_secret_missing');
        }

        return $secret;
    }

    private function uuid(): string
    {
        return (string) (method_exists(Str::class, 'uuid7') ? Str::uuid7() : Str::uuid());
    }
}
