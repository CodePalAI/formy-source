<?php

namespace Tests\Support\Evidence;

use App\Models\Evidence\EvidenceDelivery;
use App\Models\Evidence\EvidenceObject;
use App\Models\Evidence\EvidenceRequest;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

final class H2cFixtures
{
    public static function submission(Form $form, array $meta = [], array $data = ['name' => 'Tomer']): FormSubmission
    {
        $submission = new FormSubmission([
            'data' => $data,
            'status' => FormSubmission::STATUS_COMPLETED,
            'is_signed' => isset($meta['signature_evidence']),
            'meta' => $meta,
            'public_id' => (string) Str::uuid(),
            'completion_time' => 1,
        ]);
        $submission->form_id = $form->id;
        $submission->save();

        return $submission;
    }

    public static function request(Form $form, FormSubmission $submission, array $attributes = []): EvidenceRequest
    {
        return EvidenceRequest::query()->create(array_merge([
            'id' => (string) Str::uuid7(),
            'workspace_id' => $form->workspace_id,
            'form_id' => $form->id,
            'form_submission_id' => $submission->id,
            'profile' => EvidenceRequest::PROFILE_PROTECTED,
            'environment' => 'test',
            'status' => EvidenceRequest::STATUS_APPROVAL_RECORDED,
            'purpose_code' => 'business_agreement',
            'allowlist_version' => 'allowlist/v1',
            'signer_capacity' => 'self',
        ], $attributes));
    }

    public static function completedRequest(Form $form, FormSubmission $submission, array $attributes = []): EvidenceRequest
    {
        return self::request($form, $submission, array_merge([
            'status' => EvidenceRequest::STATUS_COMPLETED,
            'completed_at' => now(),
            'completion_id' => (string) Str::uuid7(),
            'completion_digest' => 'sha-256:' . str_repeat('a', 64),
            'completion_jws' => 'header.payload.signature',
            'certificate_digest' => 'sha-256:' . str_repeat('b', 64),
            'delivery_attestation' => ['attestation' => 'delivery'],
        ], $attributes));
    }

    public static function delivery(EvidenceRequest $request, string $channel = 'session', array $attributes = []): EvidenceDelivery
    {
        return $request->deliveries()->create(array_merge([
            'id' => (string) Str::uuid7(),
            'channel' => $channel,
            'token_digest' => 'sha-256:' . hash('sha256', Str::random(32)),
            'expires_at' => now()->addDay(),
        ], $attributes));
    }

    public static function certificateObject(EvidenceRequest $request, string $bytes = 'PDF'): EvidenceObject
    {
        Storage::fake('local');
        $path = 'evidence/staging/' . $request->id . '/certificate.pdf';
        Storage::disk('local')->put($path, $bytes);

        return $request->objects()->create([
            'id' => (string) Str::uuid7(),
            'role' => 'certificate',
            'media_type' => 'application/pdf',
            'bytes' => strlen($bytes),
            'digest' => \App\Services\Evidence\Core\Digest::of($bytes),
            'disk' => 'local',
            'path' => $path,
            'plane_state' => 'staged',
        ]);
    }

    public static function userWorkspaceForm($test): array
    {
        $user = $test->createUser();
        $workspace = $test->createUserWorkspace($user);
        $form = $test->createForm($user, $workspace, ['title' => 'Evidence form', 'language' => 'he']);

        return [$user, $workspace, $form];
    }
}
