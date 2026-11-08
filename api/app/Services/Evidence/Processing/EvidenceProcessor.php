<?php

namespace App\Services\Evidence\Processing;

use App\Events\Evidence\EvidenceRequestCancelled;
use App\Events\Evidence\EvidenceRequestCompleted;
use App\Events\Evidence\EvidenceRequestNeedsAttention;
use App\Jobs\Evidence\AdvanceEvidenceRequest;
use App\Models\Evidence\EvidenceOutboxMessage;
use App\Models\Evidence\EvidenceRequest;
use App\Services\Evidence\Capture\CaptureLeaseProvider;
use App\Services\Evidence\Capture\EvidenceUnavailable;
use App\Services\Evidence\Copies\CopyTokenService;
use App\Services\Evidence\Core\CanonicalJson;
use App\Services\Evidence\Core\Digest;
use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Plane\PlaneException;
use App\Services\Evidence\Outbox\OutboxTopics;
use App\Services\Evidence\Rendering\SignedDocumentRenderer;
use App\Services\Pdf\PdfDriver;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Throwable;

final class EvidenceProcessor
{
    private bool $shouldStop = false;

    private ?\DateTimeInterface $nextDispatchAt = null;

    public function __construct(
        private readonly EvidencePlane $plane,
        private readonly CaptureLeaseProvider $leases,
        private readonly SignedDocumentRenderer $renderer,
        private readonly PdfDriver $pdf,
        private readonly ManifestBuilder $manifests,
        private readonly CompletionBuilder $completions,
        private readonly PlaneResponseVerifier $verifier,
        private readonly CopyTokenService $copyTokens,
        private readonly StagedObjectReader $objects,
    ) {
    }

    public function advance(string $requestId): void
    {
        $request = EvidenceRequest::query()->with('objects')->find($requestId);
        if ($request === null || in_array($request->status, EvidenceRequest::ENDED_STATUSES, true) || $request->status === EvidenceRequest::STATUS_COMPLETED || $request->access_revoked_at !== null) {
            return;
        }
        if ($request->claim() === null) {
            return;
        }
        $this->shouldStop = false;
        $this->nextDispatchAt = null;

        try {
            while (true) {
                $request->load('objects');
                if ($request->access_revoked_at !== null || in_array($request->status, EvidenceRequest::ENDED_STATUSES, true) || $request->status === EvidenceRequest::STATUS_COMPLETED) {
                    return;
                }

                match ($request->status) {
                    EvidenceRequest::STATUS_APPROVAL_RECORDED => $this->renderDocument($request),
                    EvidenceRequest::STATUS_PROCESSING => $this->uploadObjects($request),
                    EvidenceRequest::STATUS_VALIDATING => $this->preserveManifest($request),
                    EvidenceRequest::STATUS_PRESERVING => $this->reserveCompletion($request),
                    EvidenceRequest::STATUS_FINALIZING => $this->publishCompletion($request),
                    EvidenceRequest::STATUS_OUTCOME_UNKNOWN => $this->resolveUnknownOutcome($request),
                    default => null,
                };

                if ($this->shouldStop) {
                    return;
                }
                if (! in_array($request->status, EvidenceRequest::PROCESSING_STATUSES, true)) {
                    return;
                }
                if ($request->status === EvidenceRequest::STATUS_COMPLETED) {
                    return;
                }
            }
        } catch (ProcessingFailure $failure) {
            $this->handleFailure($request, $failure);
        } catch (PlaneException $exception) {
            $this->handleFailure($request, $this->fromPlaneException($exception));
        } catch (EvidenceUnavailable $exception) {
            $this->handleFailure($request, $this->fromUnavailable($exception));
        } catch (Throwable $exception) {
            $this->handleFailure($request, ProcessingFailure::nonRetryable(ProcessingFailure::INVALID_RESPONSE, ['request_id' => $request->id, 'exception' => class_basename($exception)], $exception));
        } finally {
            $this->release($request);
            if ($this->nextDispatchAt !== null) {
                AdvanceEvidenceRequest::dispatch($request->id)->delay($this->nextDispatchAt);
            }
        }
    }

    public function retryAttention(EvidenceRequest $request, array $actor): EvidenceRequest
    {
        if ($request->status !== EvidenceRequest::STATUS_ATTENTION_REQUIRED) {
            return $request->fresh();
        }

        $to = $this->retryStatus($request);
        $updated = EvidenceRequest::query()
            ->whereKey($request->id)
            ->where('status', EvidenceRequest::STATUS_ATTENTION_REQUIRED)
            ->update([
                'status' => $to,
                'attempts' => 0,
                'next_attempt_at' => now(),
                'attention_reason' => null,
                'attention_detail' => null,
                'locked_until' => null,
                'lock_token' => null,
            ]);

        if ($updated === 1) {
            DB::afterCommit(fn () => AdvanceEvidenceRequest::dispatch($request->id));
        }

        return $request->fresh();
    }

    private function retryStatus(EvidenceRequest $request): string
    {
        $request->loadMissing('objects');
        if ($request->completion_payload !== null) {
            return EvidenceRequest::STATUS_OUTCOME_UNKNOWN;
        }
        if ($request->objects->firstWhere('role', 'document') === null) {
            return EvidenceRequest::STATUS_APPROVAL_RECORDED;
        }
        if ($request->manifest_digest === null) {
            $allAdopted = $request->objects
                ->reject(fn ($object) => $object->role === 'certificate')
                ->every(fn ($object) => $object->plane_state === 'adopted');

            return $allAdopted ? EvidenceRequest::STATUS_VALIDATING : EvidenceRequest::STATUS_PROCESSING;
        }
        return EvidenceRequest::STATUS_PRESERVING;
    }

    public function cancel(EvidenceRequest $request, array $actor): bool
    {
        if (! in_array($request->status, EvidenceRequest::PRE_BARRIER_STATUSES, true) || $request->completion_payload !== null) {
            return false;
        }

        $updated = EvidenceRequest::query()
            ->whereKey($request->id)
            ->whereIn('status', EvidenceRequest::PRE_BARRIER_STATUSES)
            ->whereNull('completion_payload')
            ->update([
                'status' => EvidenceRequest::STATUS_CANCELLED,
                'cancelled_at' => now(),
                'locked_until' => null,
                'lock_token' => null,
            ]);

        if ($updated !== 1) {
            return false;
        }

        $this->copyTokens->revokeAll($request->fresh());
        Event::dispatch(new EvidenceRequestCancelled($request->id, $actor));

        return true;
    }

    private function renderDocument(EvidenceRequest $request): void
    {
        if (! app()->environment('testing') && ! $this->pdf->producesRealPdfs()) {
            throw ProcessingFailure::nonRetryable(ProcessingFailure::RENDERER_UNAVAILABLE, ['request_id' => $request->id]);
        }

        if ($request->objects->firstWhere('role', 'document') === null) {
            $bytes = $this->renderer->render($request);
            $digest = Digest::of($bytes);
            $path = 'evidence/staging/'.$request->id.'/'.Digest::hexOf($digest);
            Storage::disk((string) config('evidence.staging_disk'))->put($path, $bytes);
            $request->objects()->firstOrCreate(['digest' => $digest], [
                'role' => 'document',
                'name' => 'document.pdf',
                'media_type' => 'application/pdf',
                'bytes' => strlen($bytes),
                'disk' => (string) config('evidence.staging_disk'),
                'path' => $path,
                'plane_state' => 'staged',
            ]);
        }

        $this->transition($request, EvidenceRequest::STATUS_APPROVAL_RECORDED, EvidenceRequest::STATUS_PROCESSING);
    }

    private function uploadObjects(EvidenceRequest $request): void
    {
        $lease = $this->leases->acquire();
        $objects = $request->objects->reject(fn ($object) => in_array($object->plane_state, ['uploaded', 'adopted'], true));
        if ($objects->isNotEmpty()) {
            $response = $this->plane->intake($request->id, (string) $request->workspace_id, $objects->map(fn ($object) => [
                'digest' => $object->digest,
                'bytes' => (int) $object->bytes,
                'media_type' => $object->media_type,
            ])->values()->all());
            $uploads = collect($response['uploads'] ?? [])->keyBy('digest');
            foreach ($objects as $object) {
                $upload = $uploads->get($object->digest);
                if (($upload['state'] ?? null) === 'adopted') {
                    $object->forceFill(['plane_state' => 'adopted'])->save();
                    continue;
                }
                if (! is_array($upload)) {
                    throw ProcessingFailure::retryable('missing_upload_instruction', ['digest' => $object->digest]);
                }
                $bytes = $this->objects->bytes($request, $object);
                $this->plane->upload($upload, $bytes);
                $object->forceFill(['plane_state' => 'uploaded'])->save();
            }
        }

        $this->transition($request, EvidenceRequest::STATUS_PROCESSING, EvidenceRequest::STATUS_VALIDATING, ['epoch' => $lease->epoch, 'lease_id' => $lease->id]);
    }

    private function preserveManifest(EvidenceRequest $request): void
    {
        $lease = $this->leases->acquire();
        $manifestBytes = $this->manifests->build($request);
        $response = $this->plane->submitManifest($request->id, (int) $lease->epoch, $manifestBytes);
        $this->verifier->verifyManifestAttestation((string) ($response['attestation'] ?? ''), $manifestBytes);
        $receiptByDigest = [];
        foreach (($response['receipts'] ?? []) as $receiptB64) {
            $decoded = CanonicalJson::decodeCanonical(\App\Services\Evidence\Core\Base64Url::decode($receiptB64));
            $receipt = method_exists($decoded, 'toArray') ? $decoded->toArray() : (array) $decoded;
            $receiptByDigest[(string) ($receipt['digest'] ?? '')] = $receiptB64;
        }

        DB::transaction(function () use ($request, $response, $manifestBytes, $receiptByDigest, $lease) {
            foreach ($request->objects as $object) {
                $receiptB64 = $receiptByDigest[$object->digest] ?? null;
                if ($receiptB64 === null) {
                    throw ProcessingFailure::nonRetryable(ProcessingFailure::MANIFEST_VERIFICATION_FAILED, ['missing_receipt' => $object->digest]);
                }
                [$receipt, $receiptDigest] = $this->verifier->verifyReceipt($request, $receiptB64, $object->digest, (int) $object->bytes, $object->media_type);
                $object->forceFill(['receipt' => $receipt, 'receipt_digest' => $receiptDigest, 'plane_state' => 'adopted'])->save();
            }
            $this->transition($request, EvidenceRequest::STATUS_VALIDATING, EvidenceRequest::STATUS_PRESERVING, [
                'manifest_digest' => (string) ($response['manifest_digest'] ?? Digest::of($manifestBytes)),
                'manifest_attestation' => ['attestation' => (string) $response['attestation'], 'receipts' => array_values($response['receipts'] ?? [])],
                'epoch' => $lease->epoch,
                'lease_id' => $lease->id,
            ]);
        });
    }

    private function reserveCompletion(EvidenceRequest $request): void
    {
        $completionId = (string) ($request->completion_id ?: Str::uuid7());
        $payload = $request->completion_payload ?: $this->completions->build($request, $completionId);
        $this->transition($request, EvidenceRequest::STATUS_PRESERVING, EvidenceRequest::STATUS_FINALIZING, [
            'completion_id' => $completionId,
            'completion_payload' => $payload,
            'completion_payload_digest' => Digest::of($payload),
        ]);
    }

    private function publishCompletion(EvidenceRequest $request): void
    {
        $lease = $this->leases->acquire();
        try {
            $response = $this->plane->publishCompletion($request->id, (string) $request->completion_id, (int) $lease->epoch, (string) $request->completion_payload);
        } catch (PlaneException $exception) {
            if (in_array($exception->errorCode, [PlaneException::ERROR_TIMEOUT, PlaneException::ERROR_UNAVAILABLE, PlaneException::ERROR_INTERNAL], true)) {
                $nextAttemptAt = now()->addSeconds(30);
                $this->transition($request, EvidenceRequest::STATUS_FINALIZING, EvidenceRequest::STATUS_OUTCOME_UNKNOWN, ['next_attempt_at' => $nextAttemptAt]);
                $this->nextDispatchAt = $nextAttemptAt;
                $this->shouldStop = true;
                return;
            }
            throw $exception;
        }
        $this->complete($request, $response);
    }

    private function resolveUnknownOutcome(EvidenceRequest $request): void
    {
        $response = $this->plane->lookupCompletion((string) $request->completion_id);
        if (($response['state'] ?? null) === 'published') {
            $this->complete($request, $response);
            return;
        }
        if (in_array($response['state'] ?? null, ['none', 'decided'], true)) {
            $this->transition($request, EvidenceRequest::STATUS_OUTCOME_UNKNOWN, EvidenceRequest::STATUS_FINALIZING, ['next_attempt_at' => now()]);
            return;
        }
        throw ProcessingFailure::retryable('completion_not_ready', ['completion_id' => $request->completion_id]);
    }

    private function complete(EvidenceRequest $request, array $response): void
    {
        $verified = $this->verifier->verifyCompletion($request, $response, (string) $request->completion_payload);
        DB::transaction(function () use ($request, $verified) {
            $from = $request->status;
            $ok = $this->transition($request, $from, EvidenceRequest::STATUS_COMPLETED, [
                ...$verified,
                'locked_until' => null,
                'lock_token' => null,
                'next_attempt_at' => null,
                'attempts' => 0,
                'attention_reason' => null,
                'attention_detail' => null,
            ]);
            if (! $ok) {
                return;
            }
            EvidenceOutboxMessage::query()->firstOrCreate([
                'idempotency_key' => 'delivery:'.$request->id,
            ], [
                'topic' => OutboxTopics::DELIVERY,
                'evidence_request_id' => $request->id,
                'payload' => ['request_id' => $request->id],
                'available_at' => now(),
            ]);
        });
        Event::dispatch(new EvidenceRequestCompleted($request->id));
    }

    private function transition(EvidenceRequest $request, string $from, string $to, array $attributes = []): bool
    {
        $ok = $request->transitionTo($from, $to, $attributes);
        if (! $ok) {
            throw ProcessingFailure::deleted();
        }

        return true;
    }

    private function handleFailure(EvidenceRequest $request, ProcessingFailure $failure): void
    {
        if ($failure->deleted) {
            return;
        }
        $request->refresh();
        if ($this->shouldStop) {
            return;
        }
        if (! in_array($request->status, EvidenceRequest::PROCESSING_STATUSES, true)) {
            return;
        }
        if ($failure->paused) {
            $nextAttemptAt = now()->addSeconds(60);
            $this->updateLocked($request, ['next_attempt_at' => $nextAttemptAt]);
            $this->nextDispatchAt = $nextAttemptAt;
            return;
        }
        if ($failure->retryable) {
            $attempts = ((int) $request->attempts) + 1;
            if ($attempts >= (int) config('evidence.processing.max_attempts', 12)) {
                $this->attention($request, 'retries_exhausted', ['last_reason' => $failure->reason]);
                return;
            }
            $base = (int) config('evidence.processing.backoff_base_seconds', 30);
            $max = (int) config('evidence.processing.backoff_max_seconds', 3600);
            $delay = min($base * (2 ** max(0, $attempts - 1)), $max);
            $nextAttemptAt = now()->addSeconds($delay);
            $this->updateLocked($request, ['attempts' => $attempts, 'next_attempt_at' => $nextAttemptAt]);
            $this->nextDispatchAt = $nextAttemptAt;
            return;
        }
        $this->attention($request, $failure->reason, $failure->detail);
    }

    private function attention(EvidenceRequest $request, string $reason, array $detail): void
    {
        $this->transition($request, $request->status, EvidenceRequest::STATUS_ATTENTION_REQUIRED, [
            'attention_reason' => $reason,
            'attention_detail' => $this->safeDetail(['from_status' => $request->status, ...$detail]),
            'next_attempt_at' => null,
            'locked_until' => null,
            'lock_token' => null,
        ]);
        Event::dispatch(new EvidenceRequestNeedsAttention($request->id, $reason));
    }

    private function updateLocked(EvidenceRequest $request, array $attributes): void
    {
        EvidenceRequest::query()->whereKey($request->id)->where('lock_token', $request->lock_token)->update($attributes);
        $request->refresh();
    }

    private function release(EvidenceRequest $request): void
    {
        if ($request->lock_token === null) {
            return;
        }
        EvidenceRequest::query()->whereKey($request->id)->where('lock_token', $request->lock_token)->update(['locked_until' => null, 'lock_token' => null]);
    }

    private function fromPlaneException(PlaneException $exception): ProcessingFailure
    {
        if ($exception->isPaused()) {
            return ProcessingFailure::paused($exception);
        }
        if ($exception->errorCode === PlaneException::ERROR_DELETED) {
            return ProcessingFailure::deleted($exception);
        }
        if ($exception->retryable || in_array($exception->errorCode, [PlaneException::ERROR_TIMEOUT, PlaneException::ERROR_UNAVAILABLE, PlaneException::ERROR_INTERNAL, PlaneException::ERROR_STALE_EPOCH, PlaneException::ERROR_THROTTLED], true)) {
            return ProcessingFailure::retryable($exception->errorCode, [], $exception);
        }

        return ProcessingFailure::nonRetryable($exception->errorCode, [], $exception);
    }

    private function fromUnavailable(EvidenceUnavailable $exception): ProcessingFailure
    {
        try {
            if (($this->plane->status()['state'] ?? null) === 'paused') {
                return ProcessingFailure::paused($exception);
            }
        } catch (Throwable) {
        }

        return ProcessingFailure::retryable('unavailable', [], $exception);
    }

    private function safeDetail(array $detail): array
    {
        return collect($detail)->filter(fn ($value) => is_null($value) || is_scalar($value) || (is_array($value) && count($value) < 8))->all();
    }
}
