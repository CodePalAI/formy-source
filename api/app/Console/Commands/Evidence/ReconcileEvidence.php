<?php

namespace App\Console\Commands\Evidence;

use App\Events\Evidence\EvidenceOperationalAlert;
use App\Jobs\Evidence\AdvanceEvidenceRequest;
use App\Models\Evidence\EvidenceRequest;
use App\Services\Evidence\Core\CanonicalJson;
use App\Services\Evidence\Core\Digest;
use App\Services\Evidence\Core\Merkle;
use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Plane\PlaneException;
use App\Services\Evidence\Processing\PlaneResponseVerifier;
use App\Services\Evidence\Trust\PinnedTrust;
use Throwable;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Storage;

final class ReconcileEvidence extends Command
{
    protected $signature = 'evidence:reconcile {--limit=100}';

    protected $description = 'Reconcile due protected evidence processing and inventory proofs.';

    public function handle(EvidencePlane $plane, PlaneResponseVerifier $verifier, PinnedTrust $trust): int
    {
        $limit = (int) $this->option('limit');
        EvidenceRequest::query()
            ->claimable()
            ->orderBy('created_at')
            ->limit($limit)
            ->pluck('id')
            ->each(fn ($id) => AdvanceEvidenceRequest::dispatch((string) $id));

        EvidenceRequest::query()
            ->where('status', EvidenceRequest::STATUS_COMPLETED)
            ->whereNull('inventory_proof')
            ->whereDate('inventory_date', '<', now('UTC')->toDateString())
            ->orderBy('completed_at')
            ->limit($limit)
            ->get()
            ->each(function (EvidenceRequest $request) use ($plane, $trust) {
                try {
                    $result = $plane->proof((string) $request->completion_id);
                    $this->verifyProof($request, $result, $trust);
                    $request->forceFill(['inventory_proof' => ['proof' => $result['proof'], 'root' => $result['root']]])->save();
                    $this->dropCachedPackage($request);
                } catch (PlaneException $exception) {
                    if ($exception->errorCode !== PlaneException::ERROR_NOT_READY) {
                        report($exception);
                    }
                } catch (Throwable $exception) {
                    report($exception);
                }
            });

        $oldAttention = EvidenceRequest::query()
            ->where('status', EvidenceRequest::STATUS_ATTENTION_REQUIRED)
            ->where('updated_at', '<=', now()->subDay())
            ->count();
        if ($oldAttention > 0) {
            Event::dispatch(new EvidenceOperationalAlert('attention_backlog', ['count' => $oldAttention]));
        }

        $this->info('Evidence reconciliation complete.');

        return self::SUCCESS;
    }

    private function verifyProof(EvidenceRequest $request, array $result, PinnedTrust $trust): void
    {
        $rootJws = (string) ($result['root'] ?? '');
        $verifiedRoot = $trust->verify($rootJws, PlaneResponseVerifier::TYP_ROOT);
        $root = method_exists($verifiedRoot->payload, 'toArray') ? $verifiedRoot->payload->toArray() : (array) $verifiedRoot->payload;
        if (($root['date'] ?? null) !== optional($request->inventory_date)->toDateString() || ($root['environment'] ?? null) !== config('evidence.environment')) {
            throw new \RuntimeException('Invalid inventory root metadata.');
        }
        $proof = $result['proof'] ?? [];
        $leaf = $proof['leaf'] ?? [];
        if (($leaf['completion_id'] ?? null) !== $request->completion_id || ($leaf['completion'] ?? null) !== $request->completion_digest) {
            throw new \RuntimeException('Invalid inventory proof leaf.');
        }
        $path = array_map(fn ($hex) => hex2bin((string) $hex), $proof['audit_path'] ?? []);
        if (in_array(false, $path, true) || ! Merkle::verifyInclusion(CanonicalJson::encode($leaf), (int) $proof['leaf_index'], (int) $proof['tree_size'], $path, hex2bin(Digest::hexOf((string) $root['root'])))) {
            throw new \RuntimeException('Invalid inventory proof path.');
        }
    }

    private function dropCachedPackage(EvidenceRequest $request): void
    {
        if ($request->completion_digest === null) {
            return;
        }
        $disk = (string) config('evidence.storage_disk', 'local');
        $prefix = substr(Digest::hexOf($request->completion_digest), 0, 16);
        $path = "evidence/packages/{$request->id}-{$prefix}.zip";
        Storage::disk($disk)->delete([$path, $path.'.fingerprint', $path.'.fingerprint.json']);
    }
}
