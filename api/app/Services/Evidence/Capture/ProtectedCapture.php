<?php

declare(strict_types=1);

namespace App\Services\Evidence\Capture;

use App\Jobs\Evidence\AdvanceEvidenceRequest;
use App\Models\Evidence\EvidenceRequest;
use App\Models\Evidence\EvidenceOutboxMessage;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Service\Storage\FileUploadPathService;
use App\Services\Evidence\Admission\AdmissionDecision;
use App\Services\Evidence\Copies\CopyTokenService;
use App\Services\Evidence\Core\CanonicalJson;
use App\Services\Evidence\Core\Digest;
use App\Services\Evidence\Core\EvidenceSchema;
use App\Services\Evidence\Outbox\OutboxTopics;
use App\Services\Evidence\Plane\PlaneLease;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;

final class ProtectedCapture
{
    public function __construct(
        private readonly CaptureLeaseProvider $leases,
        private readonly FormDefinitionObject $definitions,
        private readonly ApprovalInputObject $approvalInputs,
        private readonly ConsentEventObject $consentEvents,
        private readonly CopyTokenService $tokens,
    ) {
    }

    /** @return array{request_id: string, status: string, copy_token: string} */
    public function capture(Form $form, FormSubmission $submission, array $answers, AdmissionDecision $decision, array $bindingClaims, array $rawConsent): array
    {
        $requestId = null;
        try {
            return $this->doCapture($form, $submission, $answers, $decision, $bindingClaims, $rawConsent, $requestId);
        } catch (EvidenceUnavailable $e) {
            throw $e;
        } catch (Throwable $e) {
            Log::warning('evidence.capture_failed', array_filter(['request_id' => $requestId]));
            throw new EvidenceUnavailable(previous: $e);
        }
    }

    private function doCapture(Form $form, FormSubmission $submission, array $answers, AdmissionDecision $decision, array $bindingClaims, array $rawConsent, ?string &$requestId): array
    {
        $lease = $this->leases->acquire();
        $requestId = (string) Str::uuid7();
        $request = EvidenceRequest::query()->create([
            'id' => $requestId,
            'workspace_id' => $form->workspace_id,
            'form_id' => $form->id,
            'form_submission_id' => $submission->id,
            'profile' => EvidenceRequest::PROFILE_PROTECTED,
            'environment' => (string) config('evidence.environment'),
            'status' => EvidenceRequest::STATUS_APPROVAL_RECORDED,
            'purpose_code' => $decision->purpose,
            'allowlist_version' => (string) config('evidence.allowlist.version'),
            'signer_capacity' => $decision->capacity,
            'lease_id' => $lease->id,
            'epoch' => $lease->epoch,
        ]);

        $objectRefs = $this->stageBinaryAnswers($form, $answers, $request);
        $definition = $this->definitions->build($form);
        $definitionDigest = $this->stageJson($request, 'definition', $definition, 'form-definition.json');
        $request->definition_digest = $definitionDigest;

        $approval = $this->approvalInputs->build($form, $answers, $request, $definition, $bindingClaims, $objectRefs, $rawConsent);
        $approvalDigest = $this->stageJson($request, 'approval_input', $approval, 'approval-input.json');
        $request->approval_input_digest = $approvalDigest;

        $consent = $this->consentEvents->build($request, $submission, $approvalDigest, ['id' => $lease->id, 'epoch' => $lease->epoch], $rawConsent);
        $consentDigest = $this->stageJson($request, 'consent_event', $consent, 'consent-event.json');
        $request->consent_event_digest = $consentDigest;

        $this->assertLeaseFresh($lease);
        $request->save();

        EvidenceOutboxMessage::query()->create([
            'topic' => OutboxTopics::ADVANCE,
            'evidence_request_id' => $request->id,
            'idempotency_key' => 'advance:' . $request->id,
            'payload' => ['request_id' => $request->id],
            'available_at' => now(),
        ]);

        $copyToken = $this->tokens->issueSession($request);
        AdvanceEvidenceRequest::dispatch($request->id)->afterCommit();

        return ['request_id' => $request->id, 'status' => EvidenceRequest::STATUS_APPROVAL_RECORDED, 'copy_token' => $copyToken];
    }

    private function assertLeaseFresh(PlaneLease $lease): void
    {
        if ($lease->remainingSeconds() < (int) config('evidence.lease.min_remaining_seconds', 5)) {
            throw new EvidenceUnavailable();
        }
    }

    private function stageJson(EvidenceRequest $request, string $role, array $object, string $name): string
    {
        EvidenceSchema::validate($object);
        $bytes = CanonicalJson::encode($object);
        $digest = Digest::of($bytes);
        $this->stageBytes($request, $role, $bytes, 'application/json', $name, $digest);

        return $digest;
    }

    private function stageBytes(EvidenceRequest $request, string $role, string $bytes, string $mediaType, ?string $name = null, ?string $digest = null): string
    {
        $digest ??= Digest::of($bytes);
        $path = 'evidence/staging/' . $request->id . '/' . Digest::hexOf($digest);
        $disk = (string) config('evidence.staging_disk', config('filesystems.default'));
        if (! Storage::disk($disk)->put($path, $bytes)) {
            throw new RuntimeException('Unable to stage evidence object.');
        }
        $request->objects()->create([
            'role' => $role,
            'name' => $name,
            'media_type' => $mediaType,
            'bytes' => strlen($bytes),
            'digest' => $digest,
            'disk' => $disk,
            'path' => $path,
            'plane_state' => 'staged',
        ]);

        return $digest;
    }

    private function stageBinaryAnswers(Form $form, array $answers, EvidenceRequest $request): array
    {
        $refs = [];
        foreach ((array) $form->properties as $field) {
            $type = $field['type'] ?? null;
            if (! in_array($type, ['signature', 'files'], true) && !(($type === 'url') && ($field['file_upload'] ?? false))) {
                continue;
            }
            $id = (string) ($field['id'] ?? '');
            $value = $answers[$id] ?? null;
            $files = is_array($value) ? $value : [$value];
            $fileRefs = [];
            foreach ($files as $file) {
                if (! is_string($file) || $file === '') {
                    continue;
                }
                $path = FileUploadPathService::getFileUploadPath($form->id, $file);
                if (! Storage::exists($path)) {
                    throw new EvidenceUnavailable();
                }
                $bytes = Storage::get($path);
                if (! is_string($bytes)) {
                    throw new EvidenceUnavailable();
                }
                $mediaType = $this->mediaType($bytes);
                $digest = $this->stageBytes($request, $type === 'signature' ? 'signature_image' : 'attachment', $bytes, $mediaType, $file);
                $ref = ['media_type' => $mediaType, 'bytes' => strlen($bytes), 'digest' => $digest];
                $fileRefs[] = $type === 'signature' ? $ref : array_merge(['name' => $file], $ref);
            }
            if ($value !== null && $value !== [] && $fileRefs === []) {
                throw new EvidenceUnavailable();
            }
            if ($type === 'signature') {
                $refs[$id] = $fileRefs[0] ?? null;
            } elseif ($fileRefs !== []) {
                $refs[$id] = $fileRefs;
            }
        }

        return $refs;
    }

    private function mediaType(string $bytes): string
    {
        $detected = (new \finfo(FILEINFO_MIME_TYPE))->buffer($bytes) ?: null;

        return match ($detected) {
            'image/png', 'image/jpeg', 'application/pdf' => $detected,
            default => 'application/octet-stream',
        };
    }
}
