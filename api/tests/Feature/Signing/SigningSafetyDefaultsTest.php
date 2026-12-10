<?php

use App\Http\Resources\FormResource;
use App\Jobs\Form\GenerateSubmissionPdfJob;
use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Services\Signing\SigningFlowService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;

beforeEach(function () {
    config(['feature-flags.enabled' => true, 'formy.pricing_enabled' => true]);
    Mail::fake();
    $this->owner = $this->actingAsUser($this->createProUser());
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = Form::create([
        'workspace_id' => $this->workspace->id,
        'creator_id' => $this->owner->id,
        'title' => 'Signing safety',
        'visibility' => 'public',
        'language' => 'he',
        'properties' => [['id' => 'name', 'type' => 'text', 'name' => 'Name']],
    ]);
});

it('defaults new models and API-created forms to optional OTP with certificates enabled', function () {
    expect((new Form())->require_signer_identity_verification)->toBeFalse()
        ->and((new Form())->pdf_settings)->toBe(['include_signature_certificate' => true]);

    $payload = (new FormResource($this->makeForm($this->owner, $this->workspace)))->toArray(request());
    unset($payload['require_signer_identity_verification'], $payload['pdf_settings'], $payload['signing_document_type']);
    $response = $this->postJson(route('open.forms.store'), $payload)->assertSuccessful();
    $created = Form::findOrFail($response->json('form.id'));

    expect($created->require_signer_identity_verification)->toBeFalse()
        ->and($created->signing_document_type)->toBe('general')
        ->and($created->pdf_settings)->toBe(['include_signature_certificate' => true]);
});

it('preserves explicit verification choices during creation and defaults only missing PDF preferences', function (bool $verification) {
    $payload = (new FormResource($this->makeForm($this->owner, $this->workspace)))->toArray(request());
    $payload['require_signer_identity_verification'] = $verification;
    $payload['pdf_settings'] = ['include_signature_certificate' => false, 'enabled' => false];
    $response = $this->postJson(route('open.forms.store'), $payload)->assertSuccessful();
    $created = Form::findOrFail($response->json('form.id'));
    expect($created->require_signer_identity_verification)->toBe($verification)
        ->and($created->pdf_settings)->toBe($payload['pdf_settings']);

    $form = $this->createForm($this->owner, $this->workspace, ['pdf_settings' => ['enabled' => false]]);
    expect($form->pdf_settings)->toBe(['include_signature_certificate' => true, 'enabled' => false]);
})->with([true, false]);

it('changes database defaults without backfilling existing forms or step snapshots', function (bool $verification) {
    $this->form->update(['require_signer_identity_verification' => $verification, 'pdf_settings' => null, 'signing_flow_enabled' => true]);
    $step = $this->form->signingSteps()->create([
        'routing_order' => 1, 'action' => 'sign', 'assignment_mode' => 'fixed',
        'assigned_email' => 'signer@example.com', 'require_identity_verification' => $verification,
    ]);
    $submission = $this->form->submissions()->create(['data' => ['name' => 'Dana'], 'status' => 'completed']);
    $participant = SigningFlowService::make()->initiate($submission, $this->form)[0];
    $originalMeta = $participant->meta;

    $migration = require database_path('migrations/2026_09_19_130000_make_signer_verification_opt_in.php');
    $migration->down();
    $migration->up();

    expect($this->form->fresh()->require_signer_identity_verification)->toBe($verification)
        ->and($this->form->fresh()->pdf_settings)->toBeNull()
        ->and($this->form->fresh()->signing_document_type)->toBe('general')
        ->and($step->fresh()->require_identity_verification)->toBe($verification)
        ->and($participant->fresh()->meta)->toBe($originalMeta);

    $raw = $this->form->fresh()->getAttributes();
    unset($raw['id'], $raw['require_signer_identity_verification'], $raw['pdf_settings'], $raw['signing_document_type']);
    $raw['slug'] = 'defaults-' . Str::uuid();
    $id = DB::table('forms')->insertGetId($raw);
    expect(Form::find($id)->require_signer_identity_verification)->toBeFalse()
        ->and(Form::find($id)->pdf_settings)->toBe(['include_signature_certificate' => true]);

    foreach (['sign', 'approve', 'acknowledge', 'cc'] as $action) {
        $stepId = DB::table('form_signing_steps')->insertGetId([
            'form_id' => $this->form->id, 'routing_order' => 2, 'action' => $action,
            'assigned_email' => 'default@example.com',
        ]);
        expect((bool) DB::table('form_signing_steps')->where('id', $stepId)->value('require_identity_verification'))->toBeFalse()
            ->and(FormSigningStep::find($stepId)->require_identity_verification)->toBeFalse();
    }

    $this->form->refresh()->update(['title' => 'Unrelated edit']);
    expect($this->form->fresh()->pdf_settings)->toBeNull();
})->with([true, false]);

it('defaults every new step to verification off and preserves explicit API choices', function () {
    foreach (['sign', 'approve', 'acknowledge', 'cc'] as $action) {
        expect((new FormSigningStep(['action' => $action]))->require_identity_verification)->toBeFalse();
        $step = $this->form->signingSteps()->create([
            'routing_order' => 1, 'action' => $action, 'assignment_mode' => 'fixed', 'assigned_email' => 'signer@example.com',
        ]);
        expect($step->fresh()->require_identity_verification)->toBeFalse();
    }
    $base = ['action' => 'sign', 'assignment_mode' => 'fixed', 'assigned_email' => 'signer@example.com'];
    $endpoint = route('open.forms.signing-steps.update', $this->form->id);
    $this->putJson($endpoint, [
        'expected_revision' => $this->form->definition_revision,
        'signing_flow_enabled' => true, 'steps' => [$base],
    ])
        ->assertSuccessful()->assertJsonPath('steps.0.require_identity_verification', false);
    foreach ([true, false] as $verification) {
        $this->form->refresh();
        $response = $this->putJson($endpoint, [
            'expected_revision' => $this->form->definition_revision,
            'signing_flow_enabled' => true, 'steps' => [$base + ['require_identity_verification' => $verification]],
        ])->assertSuccessful()->assertJsonPath('steps.0.require_identity_verification', $verification);
        $id = $response->json('steps.0.id');
        $this->putJson($endpoint, [
            'expected_revision' => $response->json('definition_revision'),
            'signing_flow_enabled' => true, 'steps' => [$base + ['id' => $id]],
        ])
            ->assertSuccessful()->assertJsonPath('steps.0.require_identity_verification', $verification);
    }
});

it('preserves the in-flight verification choice when the configured step changes', function (bool $verification) {
    $this->form->update(['signing_flow_enabled' => true]);
    $this->form->signingSteps()->create([
        'routing_order' => 1, 'action' => 'sign', 'assignment_mode' => 'fixed',
        'assigned_email' => 'signer@example.com', 'require_identity_verification' => $verification,
    ]);
    $submission = $this->form->submissions()->create(['data' => ['name' => 'Dana'], 'status' => 'completed']);
    $participant = SigningFlowService::make()->initiate($submission, $this->form)[0];
    $this->putJson(route('open.forms.signing-steps.update', $this->form->id), [
        'expected_revision' => $this->form->definition_revision,
        'signing_flow_enabled' => true,
        'steps' => [['action' => 'sign', 'assignment_mode' => 'fixed', 'assigned_email' => 'signer@example.com',
            'require_identity_verification' => ! $verification]],
    ])->assertSuccessful()->assertJsonPath('steps.0.require_identity_verification', ! $verification);

    expect($participant->fresh()->meta['requires_identity_verification'])->toBe($verification);
    $token = SigningFlowService::make()->issueTokenFor($participant);
    $this->actingAsGuest();
    $response = $this->postJson(route('signing.submit', $token), [
        'decision' => 'approved', 'signature' => 'typed:Dana',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ]);
    if ($verification) {
        $response->assertUnprocessable()->assertJsonPath('message', trans('messages.signing.identity_verification_required'));
        expect($participant->fresh()->signature)->toBeNull();
    } else {
        $response->assertSuccessful();
    }
})->with([true, false]);

it('lets new signature and approval steps complete without an unrequested code', function () {
    $this->form->update(['signing_flow_enabled' => true]);
    foreach (['sign', 'approve'] as $action) {
        $this->form->signingSteps()->delete();
        $this->form->signingSteps()->create([
            'routing_order' => 1, 'action' => $action, 'assignment_mode' => 'fixed',
            'assigned_email' => 'signer@example.com',
        ]);
        $submission = $this->form->submissions()->create(['data' => ['name' => 'Dana'], 'status' => 'completed']);
        $participant = SigningFlowService::make()->initiate($submission, $this->form)[0];
        $token = SigningFlowService::make()->issueTokenFor($participant);
        expect($participant->meta['requires_identity_verification'])->toBeFalse();
        $payload = ['decision' => 'approved'];
        if ($action === 'sign') {
            $payload += [
                'signature' => 'typed:Dana',
                'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
            ];
        }
        $response = $this->postJson(route('signing.submit', $token), $payload);
        $response->assertSuccessful();
        expect($participant->fresh()->decision)->toBe('approved');
    }
});

it('refreshes a signed participant certificate independently of PDF delivery while respecting opt-out', function (bool $certificate) {
    config(['pdf.enabled' => true]);
    // The completed round's signed copies are delivered by their own job,
    // which renders the PDF; this test is about the certificate refresh.
    Queue::fake([GenerateSubmissionPdfJob::class, \App\Jobs\Signing\DeliverSignedCopiesJob::class]);
    $this->form->update([
        'signing_flow_enabled' => true,
        'pdf_settings' => ['include_signature_certificate' => $certificate],
    ]);
    $this->form->signingSteps()->create([
        'routing_order' => 1, 'action' => 'sign', 'assignment_mode' => 'fixed',
        'assigned_email' => 'signer@example.com', 'require_identity_verification' => false,
    ]);
    $submission = $this->form->submissions()->create(['data' => ['name' => 'Dana'], 'status' => 'completed']);
    $participant = SigningFlowService::make()->initiate($submission, $this->form)[0];
    $token = SigningFlowService::make()->issueTokenFor($participant);
    $this->postJson(route('signing.submit', $token), [
        'decision' => 'approved', 'signature' => 'typed:Dana',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ])->assertSuccessful();

    if ($certificate) {
        Queue::assertPushed(GenerateSubmissionPdfJob::class);
    } else {
        Queue::assertNotPushed(GenerateSubmissionPdfJob::class);
    }
    expect($this->form->fresh()->pdf_settings)->toBe(['include_signature_certificate' => $certificate]);
})->with([true, false]);

it('accepts unsigned submissions even with OTP explicitly enabled, including will information collection', function () {
    $this->form->update(['signing_document_type' => 'will', 'require_signer_identity_verification' => true]);
    $this->postJson(route('forms.answer', $this->form->slug), ['name' => 'Information, not execution', 'expected_form_revision' => $this->form->definition_revision])
        ->assertSuccessful();
    expect($this->form->submissions()->first()->is_signed)->toBeFalse();
});

it('requires a code only after opt-in, not for new forms or an empty optional signature', function () {
    $this->form->update(['properties' => [
        ['id' => 'signature', 'type' => 'signature', 'name' => 'Signature', 'required' => false],
    ]]);
    expect($this->form->require_signer_identity_verification)->toBeFalse();
    $this->postJson(route('forms.answer', $this->form->slug), ['signature' => \Tests\Helpers\SignatureFixtures::png(), 'expected_form_revision' => $this->form->definition_revision])
        ->assertSuccessful();
    $this->form->update(['require_signer_identity_verification' => true]);
    $this->postJson(route('forms.answer', $this->form->slug), ['signature' => \Tests\Helpers\SignatureFixtures::png(), 'expected_form_revision' => $this->form->definition_revision])
        ->assertUnprocessable()->assertJsonPath('reason', 'signer_identity_required');
    $this->postJson(route('forms.answer', $this->form->slug), ['expected_form_revision' => $this->form->definition_revision])->assertSuccessful();
});

it('validates the declared category without classifying titles or text', function () {
    $payload = (new FormResource($this->makeForm($this->owner, $this->workspace, [
        'properties' => $this->form->properties,
    ])))->toArray(request());
    $payload['expected_revision'] = $this->form->definition_revision;
    $payload['signing_document_type'] = 'unknown';
    $this->putJson(route('open.forms.update', $this->form), $payload)
        ->assertUnprocessable()->assertJsonValidationErrors('signing_document_type');

    $payload['signing_document_type'] = 'general';
    $payload['title'] = 'Wills, notaries and power of attorney information';
    $payload['properties'][] = ['id' => 'signature', 'type' => 'signature', 'name' => 'Signature'];
    $saved = $this->putJson(route('open.forms.update', $this->form), $payload)->assertSuccessful();
    $payload['expected_revision'] = $saved->json('definition_revision');
    $payload['signing_document_type'] = 'will';
    $this->putJson(route('open.forms.update', $this->form), $payload)
        ->assertUnprocessable()->assertJsonValidationErrors('signing_document_type');
});

it('rejects creating a declared will with signature fields without persisting a form', function () {
    $payload = (new FormResource($this->makeForm($this->owner, $this->workspace)))->toArray(request());
    $payload['signing_document_type'] = 'will';
    $payload['properties'] = [['id' => 'signature', 'type' => 'signature', 'name' => 'Signature']];
    $before = Form::where('workspace_id', $this->workspace->id)->count();
    $this->postJson(route('open.forms.store'), $payload)
        ->assertUnprocessable()->assertJsonValidationErrors('signing_document_type');
    expect(Form::where('workspace_id', $this->workspace->id)->count())->toBe($before);
});

it('rejects will signature setup and flow enabling through the API', function () {
    $this->form->update(['signing_document_type' => 'will']);
    foreach ([['sign', false], ['approve', true]] as [$action, $enabled]) {
        $this->putJson(route('open.forms.signing-steps.update', $this->form->id), [
            'expected_revision' => $this->form->definition_revision,
            'signing_flow_enabled' => $enabled,
            'steps' => [['action' => $action, 'assignment_mode' => 'fixed', 'assigned_email' => 'signer@example.com']],
        ])->assertUnprocessable()->assertJsonValidationErrors('signing_document_type');
    }
    expect($this->form->signingSteps()->count())->toBe(0);
});

it('rejects public signatures on a declared will even when OTP is disabled', function () {
    $this->form->update([
        'properties' => [['id' => 'signature', 'type' => 'signature', 'name' => 'Signature']],
        'require_signer_identity_verification' => false,
        'enable_partial_submissions' => true,
    ]);
    DB::table('forms')->where('id', $this->form->id)->update(['signing_document_type' => 'will']);
    foreach ([false, true] as $isPartial) {
        $this->postJson(route('forms.answer', $this->form->slug), [
            'signature' => \Tests\Helpers\SignatureFixtures::png(), 'is_partial' => $isPartial,
            'signing_document_type' => 'general', 'expected_form_revision' => $this->form->definition_revision,
        ])->assertUnprocessable()->assertJsonValidationErrors('signing_document_type');
    }
    expect($this->form->submissions()->count())->toBe(0);
});

it('rejects API-created requests and participant signatures for a declared will', function () {
    $this->form->update(['signing_flow_enabled' => true]);
    $this->form->signingSteps()->create([
        'routing_order' => 1, 'action' => 'sign', 'assignment_mode' => 'recipient',
        'require_identity_verification' => false,
    ]);
    $submission = $this->form->submissions()->create(['data' => ['name' => 'Dana'], 'status' => FormSubmission::STATUS_COMPLETED]);
    $participant = SigningFlowService::make()->initiate($submission, $this->form, 'signer@example.com')[0];
    $token = SigningFlowService::make()->issueTokenFor($participant);
    DB::table('forms')->where('id', $this->form->id)->update(['signing_document_type' => 'will']);

    $this->actingAsGuest();
    $this->postJson(route('signing.submit', $token), [
        'decision' => 'approved', 'signature' => 'typed:Dana',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ])->assertUnprocessable()->assertJsonValidationErrors('signing_document_type');

    Sanctum::actingAs($this->owner, ['forms-write']);
    $this->postJson('/external/forms/' . $this->form->id . '/signing-requests', [
        'email' => 'signer@example.com', 'data' => ['name' => 'Dana'],
        'signing_document_type' => 'general', 'require_identity_verification' => false, 'expected_form_revision' => $this->form->definition_revision,
    ])->assertUnprocessable()->assertJsonValidationErrors('signing_document_type');

    expect($participant->fresh()->signature)->toBeNull()
        ->and($this->form->submissions()->count())->toBe(1);
});
