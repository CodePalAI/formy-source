<?php

use App\Jobs\Evidence\AdvanceEvidenceRequest;
use App\Models\Evidence\EvidenceObject;
use App\Models\Evidence\EvidenceOutboxMessage;
use App\Models\Evidence\EvidenceRequest;
use App\Models\Forms\FormSubmission;
use App\Services\Evidence\Capture\DisclosureRegistry;
use App\Services\Evidence\Capture\EvidenceUnavailable;
use App\Services\Evidence\Core\Digest;
use App\Services\Evidence\Core\EvidenceSchema;
use App\Services\Evidence\Outbox\OutboxTopics;
use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Plane\FakeEvidencePlane;
use App\Services\Evidence\Plane\PlaneLease;
use App\Services\Signature\SignerIdentityTokenSigner;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Lang;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

beforeEach(function (): void {
    Storage::fake('local');
    config([
        'filesystems.default' => 'local',
        'evidence.enabled' => true,
        'evidence.environment' => 'test',
        'evidence.staging_disk' => 'local',
        'evidence.storage_disk' => 'local',
        'evidence.binding.secret' => str_repeat('c', 32),
        'evidence.fake_plane.state_path' => null,
        'signature.identity_signing_secret' => str_repeat('i', 32),
        'opnform.custom_code.enable_self_hosted' => false,
    ]);
    $this->app->forgetInstance(SignerIdentityTokenSigner::class);
    Cache::forget('evidence.plane_readiness.v1');
    $plane = new FakeEvidencePlane();
    $plane->reset();
    $this->app->instance(EvidencePlane::class, $plane);
});

require_once __DIR__ . '/../Support/H1ProtectedEvidenceHelpers.php';

it('accepts the null identifier keys the public client sends for a new response', function (): void {
    Bus::fake();
    $form = h1_form();

    $this->postJson(route('forms.answer', $form->slug), h1_payload($form, [
        'submission_id' => null,
        'submission_hash' => null,
        'bulk_invite_token' => null,
    ]))
        ->assertOk()
        ->assertJsonPath('evidence.status', EvidenceRequest::STATUS_APPROVAL_RECORDED);
});

it('I-2 records protected evidence atomically with staged objects and response copy token', function (): void {
    Bus::fake();
    $form = h1_form();

    $response = $this->postJson(route('forms.answer', $form->slug), h1_payload($form))
        ->assertOk()
        ->assertJsonPath('evidence.status', EvidenceRequest::STATUS_APPROVAL_RECORDED);

    $requestId = $response->json('evidence.request_id');
    expect($requestId)->toBeString()
        ->and($response->json('evidence.copy_token'))->toBeString()
        ->and(FormSubmission::where('form_id', $form->id)->count())->toBe(1)
        ->and(EvidenceRequest::whereKey($requestId)->count())->toBe(1)
        ->and(EvidenceOutboxMessage::where('topic', OutboxTopics::ADVANCE)->where('evidence_request_id', $requestId)->count())->toBe(1)
        ->and(DB::table('evidence_deliveries')->where('evidence_request_id', $requestId)->where('channel', 'session')->count())->toBe(1);

    $objects = EvidenceObject::where('evidence_request_id', $requestId)->get()->keyBy('role');
    expect($objects->keys()->all())->toContain('definition', 'approval_input', 'consent_event', 'signature_image', 'attachment');

    foreach ($objects as $object) {
        $bytes = Storage::disk($object->disk)->get($object->path);
        expect(Storage::disk($object->disk)->exists($object->path))->toBeTrue()
            ->and(Digest::of($bytes))->toBe($object->digest);
    }

    $f = h1_decode_object($objects['definition']);
    $p = h1_decode_object($objects['approval_input']);
    $a = h1_decode_object($objects['consent_event']);
    expect(EvidenceSchema::validate($f))->toBe('formy.evidence.form-definition/v1')
        ->and(EvidenceSchema::validate($p))->toBe('formy.evidence.approval-input/v1')
        ->and(EvidenceSchema::validate($a))->toBe('formy.evidence.consent-event/v1')
        ->and(collect($p['content'])->firstWhere('id', 'amount_a')['value'])->toBe('100.0')
        ->and(collect($p['content'])->firstWhere('id', 'amount_b')['value'])->toBe('3.14')
        ->and($p['disclosure']['text'])->toBe(app(DisclosureRegistry::class)->text('he-v2', 'he'))
        ->and($a['verification'])->toBe(['channel' => 'none', 'email_masked' => null, 'verified_at' => null])
        ->and($a['platform_recorded_at'])->toMatch('/\.\d{3}Z$/')
        ->and($a['consent']['client_reported_at'])->toBe('2026-09-23T09:00:00.123Z');

    Bus::assertDispatched(AdvanceEvidenceRequest::class, 1);
});

it('I-2 records email otp verification shape when identity token is present', function (): void {
    Bus::fake();
    $form = h1_form(['require_signer_identity_verification' => true]);
    $token = app(SignerIdentityTokenSigner::class)->sign((int) $form->id, 'Signer@Example.test');
    $payload = h1_payload($form, ['signature_identity' => ['email' => 'Signer@Example.test', 'token' => $token]]);

    $requestId = $this->postJson(route('forms.answer', $form->slug), $payload)->assertOk()->json('evidence.request_id');
    $a = h1_decode_object(EvidenceObject::where('evidence_request_id', $requestId)->where('role', 'consent_event')->firstOrFail());

    expect($a['verification']['channel'])->toBe('email_otp')
        ->and($a['verification']['email_masked'])->toBe('s***@example.test')
        ->and($a['verification']['verified_at'])->toMatch('/\.\d{3}Z$/');
});

it('does not dispatch advance when protected capture rolls back', function (): void {
    Bus::fake();
    $form = h1_form();
    $this->app->bind(App\Services\Evidence\Capture\ProtectedCapture::class, fn () => new class () {
        public function capture(): array
        {
            throw new EvidenceUnavailable(previous: new RuntimeException('boom'));
        }
    });

    $this->postJson(route('forms.answer', $form->slug), h1_payload($form))
        ->assertStatus(503)
        ->assertHeader('Retry-After', '30')
        ->assertJsonPath('code', 'evidence_unavailable')
        ->assertJsonPath('retry_after', 30);

    expect(FormSubmission::where('form_id', $form->id)->count())->toBe(0)
        ->and(EvidenceRequest::count())->toBe(0)
        ->and(EvidenceObject::count())->toBe(0)
        ->and(EvidenceOutboxMessage::count())->toBe(0);
    Bus::assertNotDispatched(AdvanceEvidenceRequest::class);
});

it('I-3 refuses a lease with too little remaining time and stores nothing', function (): void {
    $form = h1_form();
    $plane = Mockery::mock(EvidencePlane::class);
    $plane->shouldReceive('status')->andReturn([
        'environment' => 'test',
        'state' => 'running',
        'checks' => ['table' => true, 'archive' => true, 'keys' => true],
    ]);
    $plane->shouldReceive('lease')->andReturn(new PlaneLease((string) Str::uuid(), 1, 'running', CarbonImmutable::now('UTC'), CarbonImmutable::now('UTC')->addSecond()));
    $this->app->instance(EvidencePlane::class, $plane);
    Cache::forget('evidence.plane_readiness.v1');

    $this->postJson(route('forms.answer', $form->slug), h1_payload($form))->assertStatus(503);
    expect(FormSubmission::where('form_id', $form->id)->count())->toBe(0)
        ->and(EvidenceRequest::count())->toBe(0);
});

it('I-4 refuses lease acquisition failure without falling back to standard evidence', function (): void {
    $form = h1_form();
    $plane = Mockery::mock(EvidencePlane::class);
    $plane->shouldReceive('status')->andReturn([
        'environment' => 'test',
        'state' => 'running',
        'checks' => ['table' => true, 'archive' => true, 'keys' => true],
    ]);
    $plane->shouldReceive('lease')->andThrow(new RuntimeException('plane down'));
    $this->app->instance(EvidencePlane::class, $plane);
    Cache::forget('evidence.plane_readiness.v1');

    $this->postJson(route('forms.answer', $form->slug), h1_payload($form))->assertStatus(503);
    expect(FormSubmission::where('form_id', $form->id)->count())->toBe(0)
        ->and(EvidenceRequest::count())->toBe(0);
});

function h1_skip_logic(): array
{
    return [
        'conditions' => [
            'operatorIdentifier' => 'and',
            'children' => [[
                'identifier' => 'customer_type',
                'value' => [
                    'operator' => 'equals',
                    'property_meta' => ['id' => 'customer_type', 'type' => 'select'],
                    'value' => 'private',
                ],
            ]],
        ],
        'actions' => ['skip-to-page'],
        'skipTo' => 'break_2',
    ];
}

function h1_visibility_form(): App\Models\Forms\Form
{
    return h1_form(['properties' => [
        ['id' => 'customer_type', 'name' => 'Customer type', 'type' => 'select', 'hidden' => false, 'select' => ['options' => [['id' => 'business', 'name' => 'business'], ['id' => 'private', 'name' => 'private']]]],
        ['id' => 'break_1', 'name' => 'Page 1', 'type' => 'nf-page-break', 'hidden' => false, 'logic' => h1_skip_logic()],
        ['id' => 'page_2_clause', 'name' => 'Page 2 clause', 'type' => 'nf-text', 'hidden' => false, 'content' => 'Secret page 2 clause'],
        ['id' => 'logic_hidden_clause', 'name' => 'Hidden clause', 'type' => 'nf-text', 'hidden' => false, 'content' => 'Hidden by logic', 'logic' => [
            'conditions' => [
                'operatorIdentifier' => 'and',
                'children' => [[
                    'identifier' => 'customer_type',
                    'value' => [
                        'operator' => 'equals',
                        'property_meta' => ['id' => 'customer_type', 'type' => 'select'],
                        'value' => 'business',
                    ],
                ]],
            ],
            'actions' => ['hide-block'],
        ]],
        ['id' => 'break_2', 'name' => 'Page 2', 'type' => 'nf-page-break', 'hidden' => false],
        ['id' => 'sig', 'name' => 'Signature', 'type' => 'signature', 'hidden' => false, 'required' => true],
    ]]);
}

function h1_minimal_payload(App\Models\Forms\Form $form, array $answers): array
{
    return array_replace($answers, [
        'sig' => 'data:image/png;base64,'.base64_encode("\x89PNG\r\n\x1A\n".'png-bytes'),
        'signature_consent' => h1_good_consent(),
        'signature_audit_trail' => [['type' => 'consent_accepted', 'at' => '2026-09-23T09:00:00.123Z']],
        'evidence' => [
            'binding' => h1_binding($form),
            'capacity_acknowledged' => true,
            'framed' => false,
        ],
        'expected_form_revision' => $form->fresh()->definition_revision,
    ]);
}

function h1_approval_content_for_response(array $response): array
{
    $approval = EvidenceObject::where('evidence_request_id', $response['evidence']['request_id'])
        ->where('role', 'approval_input')
        ->firstOrFail();

    return h1_decode_object($approval)['content'];
}

it('excludes skipped-page clauses from P visible content and the rendition input', function (): void {
    $form = h1_visibility_form();

    $json = $this->postJson(route('forms.answer', $form->slug), h1_minimal_payload($form, ['customer_type' => 'private']))
        ->assertOk()
        ->json();

    $ids = collect(h1_approval_content_for_response($json))->pluck('id')->all();
    expect($ids)->not->toContain('page_2_clause')
        ->and($ids)->not->toContain('break_1')
        ->and($ids)->not->toContain('break_2')
        ->and($ids)->toContain('customer_type', 'sig');
});

it('keeps a page clause when the signer walks through that page', function (): void {
    $form = h1_visibility_form();

    $json = $this->postJson(route('forms.answer', $form->slug), h1_minimal_payload($form, ['customer_type' => 'business']))
        ->assertOk()
        ->json();

    $ids = collect(h1_approval_content_for_response($json))->pluck('id')->all();
    expect($ids)->toContain('page_2_clause')
        ->and($ids)->not->toContain('logic_hidden_clause');
});

it('continues to exclude logic-hidden content from P', function (): void {
    $form = h1_visibility_form();

    $json = $this->postJson(route('forms.answer', $form->slug), h1_minimal_payload($form, ['customer_type' => 'business']))
        ->assertOk()
        ->json();

    expect(collect(h1_approval_content_for_response($json))->pluck('id')->all())
        ->not->toContain('logic_hidden_clause');
});

it('rejects bindings when capacity purpose or capacity statement changed after bootstrap', function (Closure $mutate): void {
    $form = h1_form(['signing_signer_capacity' => 'organization_representative']);
    $binding = h1_binding($form);
    $mutate($form);
    $payload = h1_payload($form);
    $payload['evidence']['binding'] = $binding;

    $this->postJson(route('forms.answer', $form->slug), $payload)
        ->assertStatus(409)
        ->assertJsonPath('code', 'evidence_form_changed');
})->with([
    'capacity changed' => [fn ($form) => $form->forceFill(['signing_signer_capacity' => 'self'])->save()],
    'purpose changed' => [fn ($form) => $form->forceFill(['signing_document_type' => 'employment'])->save()],
    'capacity statement changed' => [fn () => Lang::addLines(['evidence.capacity_statements.organization_representative' => 'Changed statement'], 'he')],
]);

it('accepts an unchanged binding with protected declaration fields and records the bound capacity statement', function (): void {
    $form = h1_form(['signing_signer_capacity' => 'organization_representative']);

    $json = $this->postJson(route('forms.answer', $form->slug), h1_payload($form))->assertOk()->json();
    $approval = h1_decode_object(EvidenceObject::where('evidence_request_id', $json['evidence']['request_id'])->where('role', 'approval_input')->firstOrFail());

    expect($approval['signer_capacity']['code'])->toBe('organization_representative')
        ->and($approval['signer_capacity']['statement'])->toBe(trans('evidence.capacity_statements.organization_representative', [], 'he'));
});

it('rejects a forged binding without protected declaration fields', function (): void {
    $form = h1_form();
    $definitionDigest = app(App\Services\Evidence\Capture\FormDefinitionObject::class)->definitionDigest($form);
    $claims = [
        'v' => 1,
        'id' => (string) Str::uuid(),
        'form_id' => (string) $form->id,
        'definition_digest' => $definitionDigest,
        'profile' => 'protected',
        'issued_at' => App\Services\Evidence\Core\EvidenceTime::format(CarbonImmutable::now('UTC')),
        'expires_at' => App\Services\Evidence\Core\EvidenceTime::format(CarbonImmutable::now('UTC')->addDay()),
    ];
    $binding = app(App\Services\Evidence\Binding\DisplayBinding::class);
    $encode = new ReflectionMethod($binding, 'encode');
    $encode->setAccessible(true);
    $token = $encode->invoke($binding, $claims);
    $payload = h1_payload($form);
    $payload['evidence']['binding'] = $token;

    $this->postJson(route('forms.answer', $form->slug), $payload)
        ->assertStatus(409)
        ->assertJsonPath('code', 'evidence_form_changed');
});
