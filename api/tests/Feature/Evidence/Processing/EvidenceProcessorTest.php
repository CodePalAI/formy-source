<?php

use App\Jobs\Evidence\SubmitEvidenceDelivery;
use App\Models\Evidence\EvidenceObject;
use App\Models\Evidence\EvidenceRequest;
use App\Services\Evidence\Core\CanonicalJson;
use App\Services\Evidence\Core\Digest;
use App\Services\Evidence\Plane\FakeEvidencePlane;
use App\Services\Evidence\Processing\EvidenceProcessor;
use App\Services\Pdf\PdfDriver;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

function h2bStageObject(EvidenceRequest $request, string $role, string $mediaType, string $bytes, ?string $name = null): EvidenceObject
{
    $digest = Digest::of($bytes);
    $path = 'evidence/staging/'.$request->id.'/'.Digest::hexOf($digest);
    Storage::disk('local')->put($path, $bytes);

    return EvidenceObject::query()->create([
        'evidence_request_id' => $request->id,
        'role' => $role,
        'name' => $name,
        'media_type' => $mediaType,
        'bytes' => strlen($bytes),
        'digest' => $digest,
        'disk' => 'local',
        'path' => $path,
        'plane_state' => 'staged',
    ]);
}

function h2bRequestFixture(): EvidenceRequest
{
    config([
        'evidence.enabled' => true,
        'evidence.environment' => 'test',
        'evidence.plane_driver' => 'fake',
        'evidence.storage_disk' => 'local',
        'evidence.staging_disk' => 'local',
        'evidence.fake_plane.state_path' => null,
        'pdf.driver' => 'null',
    ]);
    app()->forgetInstance(\App\Services\Evidence\Plane\EvidencePlane::class);
    app()->forgetInstance(FakeEvidencePlane::class);
    app()->forgetInstance(\App\Services\Evidence\Trust\PinnedTrust::class);
    Storage::fake('local');
    app()->bind(PdfDriver::class, fn () => new class () implements PdfDriver {
        public function htmlToPdf(string $html): string
        {
            return "%PDF-1.4\n%".hash('sha256', $html)."\n%%EOF\n";
        }

        public function producesRealPdfs(): bool
        {
            return true;
        }
    });

    $request = EvidenceRequest::factory()->create([
        'workspace_id' => 7,
        'form_id' => 42,
        'form_submission_id' => null,
        'environment' => 'test',
        'status' => EvidenceRequest::STATUS_APPROVAL_RECORDED,
        'completion_id' => null,
        'lease_id' => (string) Str::uuid7(),
        'epoch' => 1,
    ]);

    $definition = [
        'title' => 'הסכם שירות',
        'properties' => [],
        'language' => 'he',
        'layout_rtl' => true,
    ];
    $definitionObject = [
        'type' => 'formy.evidence.form-definition/v1',
        'form_id' => '42',
        'definition_digest' => Digest::of(CanonicalJson::encode($definition)),
        'definition' => $definition,
    ];
    $definitionBytes = CanonicalJson::encode($definitionObject);
    $definitionRow = h2bStageObject($request, 'definition', 'application/json', $definitionBytes, 'definition.json');

    $signatureBytes = 'signature-bytes';
    $signature = h2bStageObject($request, 'signature_image', 'image/png', $signatureBytes, 'signature.png');

    $approval = [
        'type' => 'formy.evidence.approval-input/v1',
        'environment' => 'test',
        'profile' => 'formy.s1.ordinary/v1',
        'request_id' => $request->id,
        'workspace_id' => '7',
        'form' => [
            'id' => '42',
            'title' => 'הסכם שירות',
            'language' => 'he',
            'direction' => 'rtl',
            'definition_digest' => $definitionRow->digest,
            'definition_object' => $definitionRow->digest,
        ],
        'purpose' => ['code' => 'business_agreement', 'allowlist_version' => 'allowlist/v1'],
        'signer_capacity' => ['code' => 'self', 'declared' => true, 'statement' => null],
        'binding' => ['id' => (string) Str::uuid7(), 'issued_at' => '2026-09-23T05:50:00.000Z', 'origin' => 'https://formy.test'],
        'content' => [
            ['kind' => 'field', 'id' => 'name', 'field_type' => 'text', 'label' => 'שם', 'value' => 'דוגמה'],
            ['kind' => 'field', 'id' => 'sig', 'field_type' => 'signature', 'label' => 'חתימה', 'value' => ['media_type' => 'image/png', 'bytes' => strlen($signatureBytes), 'digest' => $signature->digest]],
        ],
        'disclosure' => ['version' => 'he-v1', 'text' => 'אני מאשר/ת חתימה אלקטרונית', 'locale' => 'he'],
    ];
    $approvalBytes = CanonicalJson::encode($approval);
    $approvalRow = h2bStageObject($request, 'approval_input', 'application/json', $approvalBytes, 'approval.json');

    $consent = [
        'type' => 'formy.evidence.consent-event/v1',
        'environment' => 'test',
        'request_id' => $request->id,
        'event_id' => (string) Str::uuid7(),
        'action' => 'approve',
        'approval_input' => $approvalRow->digest,
        'participant' => ['ref' => 'p1', 'role' => 'signer'],
        'verification' => ['channel' => 'email_otp', 'email_masked' => 't***@example.test', 'verified_at' => '2026-09-23T05:52:00.000Z'],
        'consent' => ['disclosure_version' => 'he-v1', 'accepted' => true, 'client_reported_at' => '2026-09-23T05:53:00.000Z'],
        'capacity_acknowledged' => true,
        'platform_recorded_at' => '2026-09-23T05:53:23.940Z',
        'capture' => ['lease_id' => (string) $request->lease_id, 'epoch' => 1],
        'context' => ['ip_address' => '203.0.113.5', 'user_agent' => 'Test'],
    ];
    $consentBytes = CanonicalJson::encode($consent);
    $consentRow = h2bStageObject($request, 'consent_event', 'application/json', $consentBytes, 'consent.json');

    $request->forceFill([
        'definition_digest' => $definitionRow->digest,
        'approval_input_digest' => $approvalRow->digest,
        'consent_event_digest' => $consentRow->digest,
    ])->save();

    return $request->fresh();
}

it('completes a protected evidence request through the fake plane and submits delivery', function () {
    Event::fake();
    $request = h2bRequestFixture();

    app(EvidenceProcessor::class)->advance($request->id);
    $completed = $request->fresh();
    expect($completed->status)->toBe(EvidenceRequest::STATUS_COMPLETED)
        ->and($completed->completion_jws)->toBeString()
        ->and($completed->completion_digest)->toStartWith('sha-256:')
        ->and($completed->objects()->where('role', 'document')->count())->toBe(1);

    (new SubmitEvidenceDelivery($request->id))->handle(
        app(\App\Services\Evidence\Rendering\CompletionCertificateRenderer::class),
        app(\App\Services\Evidence\Capture\CaptureLeaseProvider::class),
        app(\App\Services\Evidence\Plane\EvidencePlane::class),
        app(\App\Services\Evidence\Processing\DeliveryBuilder::class),
        app(\App\Services\Evidence\Processing\PlaneResponseVerifier::class),
        app(\App\Services\Evidence\Processing\StagedObjectReader::class),
    );

    $delivered = $request->fresh();
    expect($delivered->delivery_attestation)->toBeArray()
        ->and($delivered->certificate_digest)->toStartWith('sha-256:')
        ->and($delivered->objects()->where('role', 'certificate')->count())->toBe(1);

    Event::assertDispatched(\App\Events\Evidence\EvidenceRequestCompleted::class);
});

it('I-14 refuses cancellation after the barrier and resolves a lost publication response with the same payload', function () {
    \Illuminate\Support\Facades\Queue::fake();
    $request = h2bRequestFixture();
    $plane = app(\App\Services\Evidence\Plane\EvidencePlane::class);
    expect($plane)->toBeInstanceOf(FakeEvidencePlane::class);
    $plane->loseNextResponse('publishCompletion');

    app(EvidenceProcessor::class)->advance($request->id);
    $unknown = $request->fresh();
    $payloadDigest = $unknown->completion_payload_digest;

    expect($unknown->status)->toBe(EvidenceRequest::STATUS_OUTCOME_UNKNOWN)
        ->and(app(EvidenceProcessor::class)->cancel($unknown, ['id' => 'ops', 'role' => 'system', 'display' => 'ops']))->toBeFalse();

    app(EvidenceProcessor::class)->advance($request->id);
    $completed = $request->fresh();
    expect($completed->status)->toBe(EvidenceRequest::STATUS_COMPLETED)
        ->and($completed->completion_payload_digest)->toBe($payloadDigest);
});

it('I-14 allows cancellation before the barrier and refuses a reserve race after payload exists', function () {
    $request = h2bRequestFixture();

    expect(app(EvidenceProcessor::class)->cancel($request, ['id' => 'ops', 'role' => 'system', 'display' => 'ops']))->toBeTrue()
        ->and($request->fresh()->status)->toBe(EvidenceRequest::STATUS_CANCELLED);

    $raced = h2bRequestFixture();
    $raced->forceFill([
        'status' => EvidenceRequest::STATUS_PRESERVING,
        'completion_payload' => '{}',
        'completion_payload_digest' => Digest::of('{}'),
    ])->save();

    expect(app(EvidenceProcessor::class)->cancel($raced->fresh(), ['id' => 'ops', 'role' => 'system', 'display' => 'ops']))->toBeFalse();
});

it('paused plane waits without counting attempts and dispatches a delayed advance job', function () {
    \Illuminate\Support\Facades\Queue::fake();
    $request = h2bRequestFixture();
    app(\App\Services\Evidence\Plane\EvidencePlane::class)->forcePause();

    app(EvidenceProcessor::class)->advance($request->id);
    $waiting = $request->fresh();

    expect($waiting->status)->toBe(EvidenceRequest::STATUS_PROCESSING)
        ->and($waiting->attempts)->toBe(0)
        ->and($waiting->next_attempt_at)->not->toBeNull();
    \Illuminate\Support\Facades\Queue::assertPushed(\App\Jobs\Evidence\AdvanceEvidenceRequest::class, fn ($job) => $job->requestId === $request->id && $job->delay !== null);
});

it('moves to attention when a staged object is tampered or consent is missing', function () {
    $tampered = h2bRequestFixture();
    $definition = $tampered->objects()->where('role', 'definition')->firstOrFail();
    Storage::disk($definition->disk)->put($definition->path, 'tampered');

    app(EvidenceProcessor::class)->advance($tampered->id);
    expect($tampered->fresh()->status)->toBe(EvidenceRequest::STATUS_ATTENTION_REQUIRED)
        ->and($tampered->fresh()->attention_reason)->toBe('digest_mismatch');

    $missing = h2bRequestFixture();
    $missing->objects()->where('role', 'consent_event')->delete();
    app(EvidenceProcessor::class)->advance($missing->id);
    expect($missing->fresh()->status)->toBe(EvidenceRequest::STATUS_ATTENTION_REQUIRED)
        ->and($missing->fresh()->attention_reason)->toBe('staged_object_missing');
});

it('retryAttention resumes at the failed stage instead of skipping ahead', function () {
    \Illuminate\Support\Facades\Queue::fake();
    $processor = app(EvidenceProcessor::class);

    $request = h2bRequestFixture();
    $request->forceFill(['status' => EvidenceRequest::STATUS_ATTENTION_REQUIRED, 'attention_reason' => 'x'])->save();
    expect($processor->retryAttention($request->fresh(), [])->status)->toBe(EvidenceRequest::STATUS_APPROVAL_RECORDED);

    $request = h2bRequestFixture();
    h2bStageObject($request, 'document', 'application/pdf', '%PDF-doc', 'document.pdf');
    $request->forceFill(['status' => EvidenceRequest::STATUS_ATTENTION_REQUIRED, 'manifest_digest' => null, 'completion_payload' => null, 'attention_reason' => 'x'])->save();
    expect($processor->retryAttention($request->fresh(), [])->status)->toBe(EvidenceRequest::STATUS_PROCESSING);

    $request = h2bRequestFixture();
    h2bStageObject($request, 'document', 'application/pdf', '%PDF-doc', 'document.pdf');
    $request->objects()->where('role', '!=', 'certificate')->update(['plane_state' => 'adopted']);
    $request->forceFill(['status' => EvidenceRequest::STATUS_ATTENTION_REQUIRED, 'manifest_digest' => null, 'completion_payload' => null, 'attention_reason' => 'x'])->save();
    expect($processor->retryAttention($request->fresh(), [])->status)->toBe(EvidenceRequest::STATUS_VALIDATING);

    $request = h2bRequestFixture();
    h2bStageObject($request, 'document', 'application/pdf', '%PDF-doc', 'document.pdf');
    $request->forceFill(['status' => EvidenceRequest::STATUS_ATTENTION_REQUIRED, 'manifest_digest' => 'sha-256:'.str_repeat('a', 64), 'completion_payload' => null, 'attention_reason' => 'x'])->save();
    expect($processor->retryAttention($request->fresh(), [])->status)->toBe(EvidenceRequest::STATUS_PRESERVING);

    $request = h2bRequestFixture();
    $request->forceFill(['status' => EvidenceRequest::STATUS_ATTENTION_REQUIRED, 'completion_payload' => '{}', 'attention_reason' => 'x'])->save();
    expect($processor->retryAttention($request->fresh(), [])->status)->toBe(EvidenceRequest::STATUS_OUTCOME_UNKNOWN);
});
