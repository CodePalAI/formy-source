<?php

use App\Http\Resources\FormResource;
use App\Mail\Forms\SignerIdentityCodeMail;
use App\Mail\Forms\SigningInvitationMail;
use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Service\Plans\PlanPolicy;
use App\Services\Signing\SigningChainEvidence;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Testing\Fakes\MailFake;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'queue.default' => 'sync',
        'pdf.enabled' => false,
    ]);
    Mail::fake();
    Notification::fake();
    Storage::fake('local');
    Http::preventStrayRequests();
    $this->withMiddleware(ThrottleRequests::class);

    $this->purchaseOwner = $this->actingAsUser();
    $this->purchaseWorkspace = $this->createUserWorkspace($this->purchaseOwner);
    $template = $this->getJson(route('templates.show', 'hardware-or-software-purchase-request-form-template'))
        ->assertOk()->json();
    $structure = $template['structure'];
    expect(collect($structure['properties'])->contains('type', 'files'))->toBeTrue()
        ->and(collect($structure['properties'])->contains('type', 'signature'))->toBeFalse();

    // The documented Free setup removes uploads; copying is not configuring a chain.
    $structure['properties'] = array_values(array_filter(
        $structure['properties'],
        fn ($field) => $field['type'] !== 'files',
    ));
    $draft = $this->makeForm($this->purchaseOwner, $this->purchaseWorkspace, [
        ...$structure,
        'visibility' => 'public',
        'pdf_settings' => ['enabled' => false],
    ]);
    $created = $this->postJson(route('open.forms.store'), (new FormResource($draft))->toArray(request()))
        ->assertSuccessful();
    $this->purchaseForm = Form::findOrFail($created->json('form.id'));
    expect($this->purchaseForm->signingSteps()->count())->toBe(0)
        ->and(PlanPolicy::tierForWorkspace($this->purchaseWorkspace))->toBe('free')
        ->and(PlanPolicy::signedSubmissionsAllowance($this->purchaseWorkspace))->toBe(5);
});

function purchaseApprovalStep(int $order, string $role, string $action = 'approve', array $extra = []): array
{
    return array_replace([
        'routing_order' => $order,
        'action' => $action,
        'assignment_mode' => FormSigningStep::ASSIGNMENT_FIXED,
        'assigned_email' => "$role@approval.test",
        'assigned_name' => $role,
        'label' => $role,
        'delivery_channel' => 'email',
        'can_request_changes' => true,
    ], $extra);
}

function configurePurchaseApprovals(array $steps)
{
    test()->actingAsGuest();
    test()->actingAsUser(test()->purchaseOwner);
    test()->purchaseForm->refresh();

    return test()->putJson(route('open.forms.signing-steps.update', test()->purchaseForm->id), [
        'expected_revision' => test()->purchaseForm->definition_revision,
        'signing_flow_enabled' => true,
        'notify_respondent' => false,
        'steps' => $steps,
    ]);
}

function purchaseApprovalAnswers(string $reference): array
{
    $form = test()->purchaseForm->fresh();

    return test()->generateFormSubmissionData($form, [
        'a9b969c9-39f3-4cca-8d28-568f0dccb45d' => "Requester $reference",
        '735cc0e2-693d-4c02-ba56-562771e23cd3' => 'Synthetic operations',
        '718e9a86-687f-4d26-99dc-34318b14dba3' => "$reference@approval.test",
        'f0fc09f3-9407-4200-8f20-9b2f9d267853' => collect($form->properties)
            ->firstWhere('type', 'select')['select']['options'][0]['name'],
        '7c6dafc5-7595-4e1a-b415-7e3beda19e6f' => "Equipment $reference",
        'f8cd7e6b-84a3-4b82-9e43-3185f23e8087' => "Specification $reference",
    ]);
}

function submitPurchaseRequest(string $reference): FormSubmission
{
    test()->actingAsGuest();
    test()->postJson(route('forms.answer', test()->purchaseForm->slug), purchaseApprovalAnswers($reference) + ['expected_form_revision' => test()->purchaseForm->definition_revision])
        ->assertSuccessful();

    return test()->purchaseForm->submissions()->latest('id')->firstOrFail();
}

function purchaseInvitationToken(FormSubmission $submission, string $role): string
{
    $mail = Mail::queued(
        SigningInvitationMail::class,
        fn ($mail) =>
        $mail->hasTo("$role@approval.test")
        && $mail->participant->form_submission_id === $submission->id
        && $mail->participant->revision === $submission->fresh()->revision
    )->last();
    expect($mail)->not->toBeNull();

    return basename(parse_url($mail->signingUrl, PHP_URL_PATH));
}

function purchaseRecipient(string $role): void
{
    test()->actingAsGuest();
    test()->withServerVariables([
        'REMOTE_ADDR' => match ($role) {
            'manager' => '192.0.2.21',
            'finance' => '192.0.2.22',
            'signer' => '192.0.2.23',
            default => '192.0.2.24',
        },
    ]);
    test()->assertGuest();
}

function decidePurchaseRequest(FormSubmission $submission, string $role, array $decision = []): string
{
    purchaseRecipient($role);
    $token = purchaseInvitationToken($submission, $role);
    test()->getJson(route('signing.show', $token))->assertOk()->assertJsonPath('state', 'actionable');
    test()->postJson(route('signing.submit', $token), array_replace([
        'decision' => 'approved',
    ], $decision))->assertOk();

    return $token;
}

it('completes more than five unsigned requests through two independent guest approvers without a document charge', function () {
    configurePurchaseApprovals([
        purchaseApprovalStep(1, 'manager'),
        purchaseApprovalStep(2, 'finance'),
    ])->assertOk()->assertJsonPath('max_steps', 3);

    $previous = null;
    for ($index = 1; $index <= 6; $index++) {
        $this->travel(1)->minutes();
        $submission = submitPurchaseRequest("request-$index");
        expect($submission->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS)
            ->and($submission->is_signed)->toBeFalse()
            ->and(PlanPolicy::signedSubmissionsUsed($this->purchaseWorkspace))->toBe(0);
        Mail::assertNotQueued(SigningInvitationMail::class, fn ($mail) =>
            $mail->participant->form_submission_id === $submission->id && $mail->hasTo('finance@approval.test'));
        expect(SigningChainEvidence::chained($submission))->toHaveCount(0);
        decidePurchaseRequest($submission, 'manager');
        expect($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS)
            ->and($submission->fresh()->current_routing_order)->toBe(2);
        decidePurchaseRequest($submission, 'finance');

        $submission->refresh();
        expect($submission->routing_status)->toBe(FormSubmission::ROUTING_COMPLETED)
            ->and($submission->routing_completed_at)->not->toBeNull()
            ->and(SigningChainEvidence::verify($submission))->toMatchArray(['intact' => true, 'checked' => 2])
            ->and($submission->participants()->pluck('signature')->filter())->toBeEmpty()
            ->and($submission->participants()->pluck('email')->unique())->toHaveCount(2)
            ->and(PlanPolicy::signedSubmissionsUsed($this->purchaseWorkspace))->toBe(0);
        if ($previous) {
            expect($submission->public_id)->not->toBe($previous->public_id)
                ->and($submission->participants()->first()->content_hash)
                ->not->toBe($previous->participants()->first()->content_hash)
                ->and(json_encode($submission->data))->not->toContain("Equipment request-".($index - 1));
        }
        $previous = $submission;
    }
    $public = $this->getJson(route('forms.show', $this->purchaseForm->slug))->assertOk()->getContent();
    expect($public)->not->toContain('Equipment request-1', 'Requester request-6');
});

it('reserves one Free document and requires the final recipient own OTP consent and signature on each request', function () {
    configurePurchaseApprovals([
        purchaseApprovalStep(1, 'manager'),
        purchaseApprovalStep(2, 'finance'),
        purchaseApprovalStep(3, 'signer', 'sign', ['require_identity_verification' => true]),
    ])->assertOk();

    foreach (['first', 'second'] as $index => $reference) {
        $this->travel(2)->minutes();
        $submission = submitPurchaseRequest($reference);
        expect(PlanPolicy::signedSubmissionsUsed($this->purchaseWorkspace))->toBe($index + 1)
            ->and($submission->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS);
        decidePurchaseRequest($submission, 'manager');
        decidePurchaseRequest($submission, 'finance');
        purchaseRecipient('signer');
        $token = purchaseInvitationToken($submission, 'signer');
        $participant = $submission->participants()->where('action', 'sign')->sole();
        expect($participant->signature)->toBeNull()
            ->and($participant->meta['identity_verified_at'] ?? null)->toBeNull();
        $this->postJson(route('signing.submit', $token), [
            'decision' => 'approved', 'signature' => "typed:Signer $reference",
            'consent' => ['accepted' => true, 'disclosure_version' => 'synthetic-v1'],
        ])->assertUnprocessable();
        $this->postJson(route('signing.verify.request', $token), ['email' => 'unrelated@approval.test'])
            ->assertOk()->assertJsonPath('channel', 'email');
        $mail = Mail::sent(SignerIdentityCodeMail::class, fn ($mail) => $mail->hasTo('signer@approval.test'))->last();
        expect($mail)->not->toBeNull();
        Mail::assertNotSent(SignerIdentityCodeMail::class, fn ($mail) => $mail->hasTo('unrelated@approval.test'));
        $this->postJson(route('signing.verify.confirm', $token), ['code' => $mail->code])
            ->assertOk()->assertJsonPath('verified', true);
        $this->postJson(route('signing.submit', $token), ['decision' => 'approved'])->assertUnprocessable();
        $this->postJson(route('signing.submit', $token), [
            'decision' => 'approved', 'signature' => "typed:Signer $reference",
        ])->assertUnprocessable();
        $this->postJson(route('signing.submit', $token), [
            'decision' => 'approved', 'signature' => "typed:Signer $reference",
            'consent' => ['accepted' => true, 'disclosure_version' => 'synthetic-v1'],
        ])->assertOk()->assertJsonPath('flow_completed', true);

        expect($participant->fresh()->signature)->toBe("typed:Signer $reference")
            ->and($participant->fresh()->meta['consent']['accepted'])->toBeTrue()
            ->and($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_COMPLETED)
            ->and(SigningChainEvidence::verify($submission->fresh()))->toMatchArray(['intact' => true, 'checked' => 3])
            ->and(PlanPolicy::signedSubmissionsUsed($this->purchaseWorkspace))->toBe($index + 1);
    }
});

it('counts every configured role even in a parallel group and keeps the twenty-row operational ceiling', function () {
    $steps = [
        purchaseApprovalStep(1, 'manager'),
        purchaseApprovalStep(1, 'finance'),
        purchaseApprovalStep(1, 'copy', 'cc'),
    ];
    configurePurchaseApprovals($steps)->assertOk();
    configurePurchaseApprovals([...$steps, purchaseApprovalStep(1, 'receipt', 'acknowledge')])
        ->assertForbidden()->assertJsonPath('code', 'signing_steps')->assertJsonPath('limit', 3);
    expect($this->purchaseForm->signingSteps()->count())->toBe(3);

    $this->purchaseOwner = $this->createUserOnTier('pro');
    $this->purchaseWorkspace = $this->createUserWorkspace($this->purchaseOwner);
    $this->purchaseForm = $this->createForm($this->purchaseOwner, $this->purchaseWorkspace);
    expect(PlanPolicy::maxSigningSteps($this->purchaseWorkspace))->toBeNull();
    $twenty = array_map(fn ($i) => purchaseApprovalStep($i, "role-$i"), range(1, 20));
    configurePurchaseApprovals($twenty)->assertOk();
    configurePurchaseApprovals([...$twenty, purchaseApprovalStep(21, 'extra')])
        ->assertUnprocessable()->assertJsonValidationErrors('steps');
    expect($this->purchaseForm->signingSteps()->count())->toBe(20);
});

it('waits for both API-configured parallel approvers while a copy neither approves nor blocks', function () {
    configurePurchaseApprovals([
        purchaseApprovalStep(1, 'manager'),
        purchaseApprovalStep(1, 'finance'),
        purchaseApprovalStep(2, 'copy', 'cc'),
    ])->assertOk();
    $submission = submitPurchaseRequest('parallel');
    decidePurchaseRequest($submission, 'manager');
    expect($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS);
    decidePurchaseRequest($submission, 'finance');
    expect($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_COMPLETED);

    purchaseRecipient('copy');
    $token = purchaseInvitationToken($submission, 'copy');
    $this->getJson(route('signing.show', $token))->assertOk()->assertJsonPath('state', 'copy_only');
    $this->postJson(route('signing.submit', $token), ['decision' => 'approved'])->assertConflict();
    expect($submission->participants()->where('action', 'cc')->sole()->decision)->toBeNull()
        ->and(SigningChainEvidence::chained($submission->fresh()))->toHaveCount(2)
        ->and(PlanPolicy::signedSubmissionsUsed($this->purchaseWorkspace))->toBe(0);
});

it('records rejection and releases an unsigned pending signing reservation without claiming completion', function () {
    configurePurchaseApprovals([
        purchaseApprovalStep(1, 'manager'),
        purchaseApprovalStep(2, 'finance'),
        purchaseApprovalStep(3, 'signer', 'sign'),
    ])->assertOk();
    $submission = submitPurchaseRequest('declined');
    expect(PlanPolicy::signedSubmissionsUsed($this->purchaseWorkspace))->toBe(1);
    $token = decidePurchaseRequest($submission, 'manager', ['decision' => 'declined', 'comment' => 'Budget refused']);
    $this->postJson(route('signing.submit', $token), ['decision' => 'approved'])->assertConflict();
    expect($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_DECLINED)
        ->and($submission->participants()->where('email', 'manager@approval.test')->sole()->decision_comment)->toBe('Budget refused')
        ->and($submission->participants()->where('action', 'sign')->sole()->status)->toBe(FormSubmissionParticipant::STATUS_EXPIRED)
        ->and(PlanPolicy::signedSubmissionsUsed($this->purchaseWorkspace))->toBe(0);
    Mail::assertNotQueued(SigningInvitationMail::class, fn ($mail) => $mail->hasTo('signer@approval.test'));
});

it('expires an invited request through the existing sweep rather than treating timeout as approval', function () {
    configurePurchaseApprovals([
        purchaseApprovalStep(1, 'manager', 'approve', ['expires_after_hours' => 1]),
        purchaseApprovalStep(2, 'signer', 'sign'),
    ])->assertOk();
    $submission = submitPurchaseRequest('expired');
    $token = purchaseInvitationToken($submission, 'manager');
    $this->travel(2)->hours();
    $this->postJson(route('signing.submit', $token), ['decision' => 'approved'])->assertConflict();
    $this->artisan('formy:process-signing-reminders')->assertSuccessful();
    expect($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_EXPIRED)
        ->and(SigningChainEvidence::chained($submission->fresh()))->toHaveCount(0)
        ->and(PlanPolicy::signedSubmissionsUsed($this->purchaseWorkspace))->toBe(0);
});

it('requires new decisions after owner correction and prevents guests or unrelated owners managing the request', function () {
    configurePurchaseApprovals([
        purchaseApprovalStep(1, 'manager'),
        purchaseApprovalStep(2, 'finance'),
    ])->assertOk();
    $submission = submitPurchaseRequest('original');
    $managerToken = decidePurchaseRequest($submission, 'manager');
    decidePurchaseRequest($submission, 'finance', ['decision' => 'changes_requested', 'comment' => 'Correct specification']);
    $resume = route('open.forms.signing-flow.resume', [$this->purchaseForm->id, $submission->id]);
    $this->postJson($resume)->assertUnauthorized();
    $this->actingAsUser();
    $this->postJson($resume)->assertForbidden();

    $this->actingAsGuest();
    $this->actingAsUser($this->purchaseOwner);
    $reviewed = $this->getJson(route('open.forms.submissions.show', [$this->purchaseForm->id, $submission->id]))
        ->assertOk()->json('data');
    $saved = $this->putJson(
        route('open.forms.submissions.update', [$this->purchaseForm->id, $submission->id]),
        purchaseApprovalAnswers('corrected') + [
            'expected_form_revision' => $reviewed['form_revision'],
            'expected_submission_revision' => $reviewed['submission_revision'],
        ],
    )->assertOk()->json('data');
    $this->postJson($resume, [
        'expected_form_revision' => $saved['form_revision'],
        'expected_submission_revision' => $saved['submission_revision'],
    ])->assertOk()->assertJsonPath('restarted', true);
    expect($submission->fresh()->revision)->toBe(1)
        ->and($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS)
        ->and($submission->participants()->where('revision', 1)->whereNotNull('decision')->count())->toBe(0)
        ->and($submission->participants()->where('revision', 0)->pluck('status')->unique()->all())
        ->toBe([FormSubmissionParticipant::STATUS_SUPERSEDED]);
    purchaseRecipient('manager');
    $this->getJson(route('signing.show', $managerToken))->assertJsonMissingPath('document.answers');
    $this->postJson(route('signing.submit', $managerToken), ['decision' => 'approved'])->assertConflict();
    $this->travel(1)->minutes();
    decidePurchaseRequest($submission, 'manager');
    decidePurchaseRequest($submission, 'finance');
    expect($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_COMPLETED)
        ->and(SigningChainEvidence::verify($submission->fresh(), 0))->toMatchArray(['intact' => true, 'checked' => 2])
        ->and(SigningChainEvidence::verify($submission->fresh(), 1))->toMatchArray(['intact' => true, 'checked' => 2])
        ->and(PlanPolicy::signedSubmissionsUsed($this->purchaseWorkspace))->toBe(0);
});

it('does not mistake a saved request for invitation delivery when the workspace abuse cap stops a later invite', function () {
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 1]);
    configurePurchaseApprovals([
        purchaseApprovalStep(1, 'manager'),
        purchaseApprovalStep(2, 'finance'),
    ])->assertOk();
    $submission = submitPurchaseRequest('capped');
    decidePurchaseRequest($submission, 'manager');
    expect($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS)
        ->and($submission->participants()->where('email', 'finance@approval.test')->sole()->invited_at)->toBeNull();
    Mail::assertNotQueued(SigningInvitationMail::class, fn ($mail) => $mail->hasTo('finance@approval.test'));
    $this->actingAsUser($this->purchaseOwner);
    $reviewed = $this->getJson(route('open.forms.submissions.show', [$this->purchaseForm->id, $submission->id]))
        ->assertOk()->json('data');
    $this->postJson(route('open.forms.signing-flow.remind', [$this->purchaseForm->id, $submission->id]), [
        'expected_form_revision' => $reviewed['form_revision'],
        'expected_submission_revision' => $reviewed['submission_revision'],
    ])
        ->assertConflict();
    expect(SigningChainEvidence::chained($submission->fresh()))->toHaveCount(1);
});

it('surfaces a queue failure without fabricating finance approval or successful delivery', function () {
    Mail::swap(new class (Mail::getFacadeRoot()->manager) extends MailFake {
        public function queue($view, $queue = null)
        {
            if ($view instanceof SigningInvitationMail && $view->hasTo('finance@approval.test')) {
                throw new RuntimeException('Synthetic queue unavailable');
            }

            return parent::queue($view, $queue);
        }
    });
    configurePurchaseApprovals([
        purchaseApprovalStep(1, 'manager'),
        purchaseApprovalStep(2, 'finance'),
    ])->assertOk();
    $submission = submitPurchaseRequest('queue-failed');
    purchaseRecipient('manager');
    $this->postJson(route('signing.submit', purchaseInvitationToken($submission, 'manager')), [
        'decision' => 'approved',
    ])->assertStatus(500);
    $finance = $submission->participants()->where('email', 'finance@approval.test')->sole();
    expect($finance->decision)->toBeNull()
        ->and($finance->invited_at)->toBeNull()
        ->and($submission->fresh()->routing_status)->not->toBe(FormSubmission::ROUTING_COMPLETED);
    Mail::assertNotQueued(SigningInvitationMail::class, fn ($mail) => $mail->hasTo('finance@approval.test'));
});

it('keeps the public participant throttle active instead of bypassing it for the synthetic journey', function () {
    configurePurchaseApprovals([
        purchaseApprovalStep(1, 'manager'),
        purchaseApprovalStep(2, 'finance'),
    ])->assertOk();
    $submission = submitPurchaseRequest('throttled');
    purchaseRecipient('manager');
    $url = route('signing.show', purchaseInvitationToken($submission, 'manager'));
    for ($attempt = 0; $attempt < 10; $attempt++) {
        $this->getJson($url)->assertOk();
    }
    $this->getJson($url)->assertStatus(429);
    expect($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS)
        ->and(SigningChainEvidence::chained($submission->fresh()))->toHaveCount(0);
});
