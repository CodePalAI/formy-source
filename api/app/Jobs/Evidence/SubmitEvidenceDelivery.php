<?php

namespace App\Jobs\Evidence;

use App\Events\Evidence\EvidenceOperationalAlert;
use App\Models\Evidence\EvidenceOutboxMessage;
use App\Models\Evidence\EvidenceRequest;
use App\Services\Evidence\Capture\CaptureLeaseProvider;
use App\Services\Evidence\Core\Digest;
use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Processing\DeliveryBuilder;
use App\Services\Evidence\Processing\PlaneResponseVerifier;
use App\Services\Evidence\Processing\ProcessingFailure;
use App\Services\Evidence\Processing\StagedObjectReader;
use App\Services\Evidence\Rendering\CompletionCertificateRenderer;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Storage;
use Throwable;

final class SubmitEvidenceDelivery implements ShouldQueue, OutboxJob
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public int $tries = 12;

    public function __construct(public string $requestId, public ?int $outboxId = null)
    {
    }

    public static function fromOutbox(EvidenceOutboxMessage $message): self
    {
        return new self((string) ($message->payload['request_id'] ?? $message->evidence_request_id), $message->id);
    }

    public function backoff(): array
    {
        return [30, 60, 120, 300, 600, 1200, 1800, 3600];
    }

    public function handle(CompletionCertificateRenderer $renderer, CaptureLeaseProvider $leases, EvidencePlane $plane, DeliveryBuilder $builder, PlaneResponseVerifier $verifier, StagedObjectReader $objects): void
    {
        $request = EvidenceRequest::query()->with('objects')->findOrFail($this->requestId);
        if ($request->status !== EvidenceRequest::STATUS_COMPLETED || $request->delivery_attestation !== null) {
            $this->markProcessed();
            return;
        }

        $certificate = $request->objects->firstWhere('role', 'certificate');
        if ($certificate === null) {
            $bytes = $renderer->render($request);
            $digest = Digest::of($bytes);
            $path = 'evidence/staging/'.$request->id.'/'.Digest::hexOf($digest);
            Storage::disk((string) config('evidence.staging_disk'))->put($path, $bytes);
            $certificate = $request->objects()->firstOrCreate(['digest' => $digest], [
                'role' => 'certificate',
                'name' => 'certificate.pdf',
                'media_type' => 'application/pdf',
                'bytes' => strlen($bytes),
                'disk' => (string) config('evidence.staging_disk'),
                'path' => $path,
                'plane_state' => 'staged',
            ]);
            $request->load('objects');
        }

        if ($certificate->plane_state !== 'adopted') {
            $lease = $leases->acquire();
            $intake = $plane->intake($request->id, (string) $request->workspace_id, [[
                'digest' => $certificate->digest,
                'bytes' => (int) $certificate->bytes,
                'media_type' => $certificate->media_type,
            ]]);
            $sawInstruction = false;
            foreach (($intake['uploads'] ?? []) as $upload) {
                if (($upload['state'] ?? null) === 'adopted') {
                    $certificate->forceFill(['plane_state' => 'adopted'])->save();
                    $sawInstruction = true;
                    continue;
                }
                if (($upload['digest'] ?? null) === $certificate->digest) {
                    $plane->upload($upload, $objects->bytes($request, $certificate));
                    $certificate->forceFill(['plane_state' => 'uploaded'])->save();
                    $sawInstruction = true;
                }
            }
            if (! $sawInstruction) {
                throw ProcessingFailure::retryable('missing_upload_instruction', ['digest' => $certificate->digest]);
            }
        } else {
            $lease = $leases->acquire();
        }

        $request->unsetRelation('objects');
        $request->load('objects');
        $deliveryBytes = $builder->build($request);
        $response = $plane->submitDelivery((string) $request->completion_id, (int) $lease->epoch, $deliveryBytes);
        $verifier->verifyDelivery((string) ($response['attestation'] ?? ''), $deliveryBytes);
        $receiptB64 = collect($response['receipts'] ?? [])->first(function ($receiptB64) use ($certificate, $request, $verifier) {
            try {
                $verifier->verifyReceipt($request, (string) $receiptB64, $certificate->digest, (int) $certificate->bytes, $certificate->media_type);
                return true;
            } catch (\Throwable) {
                return false;
            }
        });
        if (! is_string($receiptB64)) {
            throw ProcessingFailure::nonRetryable(ProcessingFailure::DELIVERY_VERIFICATION_FAILED, ['mismatch' => 'certificate_receipt']);
        }
        [$receipt, $receiptDigest] = $verifier->verifyReceipt($request, $receiptB64, $certificate->digest, (int) $certificate->bytes, $certificate->media_type);

        DB::transaction(function () use ($request, $response, $certificate, $receipt, $receiptDigest) {
            EvidenceRequest::query()
                ->whereKey($request->id)
                ->whereNull('delivery_attestation')
                ->update([
                    'delivery_attestation' => $response,
                    'certificate_digest' => $certificate->digest,
                ]);
            $certificate->forceFill(['receipt' => $receipt, 'receipt_digest' => $receiptDigest, 'plane_state' => 'adopted'])->save();
            $this->markProcessed();
        });
    }

    public function failed(?Throwable $exception): void
    {
        Event::dispatch(new EvidenceOperationalAlert('delivery_failed', ['request_id' => $this->requestId]));
    }

    private function markProcessed(): void
    {
        if ($this->outboxId !== null) {
            EvidenceOutboxMessage::markProcessed($this->outboxId);
        }
    }
}
