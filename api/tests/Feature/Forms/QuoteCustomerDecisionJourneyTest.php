<?php

use App\Mail\Forms\SigningInvitationMail;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Service\Plans\PlanPolicy;
use App\Services\Signing\SigningFlowService;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Tests\Support\RepoTemplates;

// The shipped price quote: the business fills one quote per submission, the
// server computes VAT and the total, and the customer only decides through a
// signing round the owner adds to their copy. The template carries no round.

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'formy.computed_fields' => true,
        'queue.default' => 'sync',
    ]);
    Mail::fake();
    Storage::fake('local');
    Http::preventStrayRequests();
    $this->quoteOwner = $this->actingAsUser();
    $this->quoteWorkspace = $this->createUserWorkspace($this->quoteOwner);
    $this->quoteTemplate = RepoTemplates::record('price-quote-form-template');
});

function quoteDecisionField(string $id): array
{
    $field = collect(test()->quoteTemplate['structure']['properties'])->firstWhere('id', $id);
    expect($field)->not->toBeNull();

    return $field;
}

function quoteDecisionOption(string $fieldId, string $optionId): string
{
    $option = collect(quoteDecisionField($fieldId)['select']['options'])->firstWhere('id', $optionId);
    expect($option)->not->toBeNull();

    return $option['name'];
}

function saveQuoteCopy(): Form
{
    $draft = test()->makeForm(test()->quoteOwner, test()->quoteWorkspace, [
        ...test()->quoteTemplate['structure'],
        'workspace_id' => test()->quoteWorkspace->id,
        'visibility' => 'public',
    ]);
    $response = test()->postJson(route('open.forms.store'), [
        ...$draft->toArray(),
        'workspace_id' => test()->quoteWorkspace->id,
    ])->assertSuccessful();

    return Form::findOrFail($response->json('form.id'));
}

function quoteAnswers(
    string $customer = 'Customer A',
    ?string $email = 'quote-a@example.test',
    string $terms = 'First quote terms',
    string $clientType = 'pq-client-type-business',
    int|float $amount = 10000,
    string $vatRate = 'pq-vat-rate-standard',
): array {
    return [
        'pq-supplier' => quoteDecisionField('pq-supplier')['prefill'],
        'pq-number' => 'Q-'.$customer,
        'pq-date' => '2026-10-01',
        'pq-client-type' => quoteDecisionOption('pq-client-type', $clientType),
        'pq-client-name' => $customer,
        'pq-client-email' => $email,
        'pq-subject' => 'Synthetic service for '.$customer,
        'pq-scope' => 'Synthetic scope for '.$customer,
        'pq-amount' => $amount,
        'pq-vat-rate' => quoteDecisionOption('pq-vat-rate', $vatRate),
        'pq-valid-until' => now()->addMonth()->toDateString(),
        'pq-terms' => $terms,
    ];
}

function configureQuoteDecision(Form $form, string $action, string $field = 'pq-client-email')
{
    return test()->putJson(route('open.forms.signing-steps.update', $form->id), [
        'expected_revision' => $form->definition_revision,
        'signing_flow_enabled' => true,
        'steps' => [[
            'routing_order' => 1,
            'label' => 'Customer decision',
            'action' => $action,
            'assignment_mode' => 'from_field',
            'assigned_field_id' => $field,
            'delivery_channel' => 'email',
            'require_identity_verification' => false,
        ]],
    ]);
}

it('saves a quote copy with no signing round and no ink of its own, and invites nobody', function () {
    $form = saveQuoteCopy();
    expect($form->properties)->toHaveCount(count($this->quoteTemplate['structure']['properties']))
        ->and(collect($form->properties)->where('type', 'signature'))->toBeEmpty()
        ->and($form->signing_flow_enabled)->toBeFalse()
        ->and($form->signingSteps()->count())->toBe(0);

    $this->postJson(route('forms.answer', $form->slug), quoteAnswers() + ['expected_form_revision' => $form->definition_revision])->assertSuccessful();
    $submission = $form->submissions()->sole();
    expect($submission->is_signed)->toBeFalse()
        ->and($submission->participants()->count())->toBe(0)
        ->and(PlanPolicy::signedSubmissionsUsed($this->quoteWorkspace))->toBe(0);
    Mail::assertNotQueued(SigningInvitationMail::class);
});

it('computes VAT and the total on the server for :dataset, whatever the browser sends', function (string $clientType, string $vatRate, int|float $amount, int|float $vat, int|float $total) {
    $form = saveQuoteCopy();
    $answers = quoteAnswers(clientType: $clientType, amount: $amount, vatRate: $vatRate);

    $this->postJson(route('forms.answer', $form->slug), $answers + [
        'pq-vat' => 1,
        'pq-total' => 1,
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $data = $form->submissions()->sole()->data;
    expect($data['pq-vat'])->toEqual($vat)
        ->and($data['pq-total'])->toEqual($total)
        ->and($data['pq-amount'])->toEqual($amount);
})->with([
    'a business, price before VAT' => ['pq-client-type-business', 'pq-vat-rate-standard', 10000, 1800, 11800],
    'a private customer, price including VAT' => ['pq-client-type-private', 'pq-vat-rate-standard', 11800, 1800, 11800],
    'a private customer, a smaller price' => ['pq-client-type-private', 'pq-vat-rate-standard', 2360, 360, 2360],
    'an exempt dealer quoting a business' => ['pq-client-type-business', 'pq-vat-rate-exempt', 5000, 0, 5000],
    'an exempt dealer quoting a private customer' => ['pq-client-type-private', 'pq-vat-rate-exempt', 5000, 0, 5000],
]);

it('routes the decision only from the customer email field and rejects a missing or invalid customer email', function () {
    $form = saveQuoteCopy();
    expect(collect($form->properties)->where('type', 'email')->pluck('id')->all())->toBe(['pq-client-email'])
        ->and(quoteDecisionField('pq-client-email')['required'])->toBeTrue();

    foreach (['pq-client-name', 'pq-client-phone', 'pq-total', 'pq-supplier'] as $notAnEmail) {
        configureQuoteDecision($form, 'sign', $notAnEmail)
            ->assertUnprocessable()->assertJsonValidationErrors('steps.0.assigned_field_id');
    }
    configureQuoteDecision($form, 'sign')->assertOk();
    $form->refresh();

    foreach ([null, 'not-an-email'] as $email) {
        $this->postJson(route('forms.answer', $form->slug), quoteAnswers(email: $email) + ['expected_form_revision' => $form->definition_revision])
            ->assertUnprocessable()->assertJsonValidationErrors('pq-client-email');
    }
    expect($form->submissions()->count())->toBe(0);
    Mail::assertNotQueued(SigningInvitationMail::class);
});

it('routes two fresh quotes to separate customers and records the configured decision on the computed total', function (string $action) {
    $form = saveQuoteCopy();
    configureQuoteDecision($form, $action)->assertOk();
    $form->refresh();
    $this->getJson(route('open.forms.signing-steps.index', $form->id))
        ->assertOk()
        ->assertJsonPath('steps.0.assigned_field_id', 'pq-client-email')
        ->assertJsonPath('steps.0.action', $action);

    $submissions = [];
    foreach ([
        ['A', 'pq-client-type-business', 10000, 1800, 11800],
        ['B', 'pq-client-type-private', 2360, 360, 2360],
    ] as [$customer, $clientType, $amount, $vat, $total]) {
        $email = 'quote-'.strtolower($customer).'@example.test';
        $answers = quoteAnswers('Customer '.$customer, $email, 'Terms '.$customer, $clientType, $amount);
        $this->postJson(route('forms.answer', $form->slug), $answers + ['expected_form_revision' => $form->definition_revision])->assertSuccessful();
        $submission = $form->submissions()->latest('id')->firstOrFail();
        $participant = $submission->participants()->sole();
        expect($submission->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS)
            ->and($submission->is_signed)->toBeFalse()
            ->and($participant->email)->toBe($email)
            ->and($participant->action)->toBe($action);
        Mail::assertQueued(SigningInvitationMail::class, fn ($mail) => $mail->hasTo($email));

        $token = SigningFlowService::make()->issueTokenFor($participant);
        $view = $this->getJson(route('signing.show', $token))->assertOk()
            ->assertJsonPath('state', 'actionable')
            ->assertJsonPath('document.answers.pq-client-email', $email)
            ->assertJsonPath('document.answers.pq-terms', 'Terms '.$customer)
            ->assertJsonPath('document.answers.pq-supplier', quoteDecisionField('pq-supplier')['prefill']);
        expect($view->json('document.answers.pq-vat'))->toEqual($vat)
            ->and($view->json('document.answers.pq-total'))->toEqual($total);

        $decision = ['decision' => 'approved'];
        if ($action === 'sign') {
            $this->postJson(route('signing.submit', $token), $decision)->assertUnprocessable();
            $decision['signature'] = 'data:image/png;base64,AAAA';
            $decision['consent'] = ['accepted' => true, 'disclosure_version' => 'he-v1'];
        }
        $this->postJson(route('signing.submit', $token), $decision)->assertOk();
        expect($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_COMPLETED)
            ->and($participant->fresh()->decision)->toBe('approved')
            ->and((bool) $participant->fresh()->signature)->toBe($action === 'sign')
            ->and($submission->fresh()->data['pq-total'])->toEqual($total);
        $submissions[] = $submission->fresh();
    }
    expect($submissions[0]->id)->not->toBe($submissions[1]->id)
        ->and($submissions[0]->data['pq-client-email'])->toBe('quote-a@example.test')
        ->and($submissions[1]->data['pq-client-email'])->toBe('quote-b@example.test')
        ->and($submissions[0]->fresh()->data['pq-total'])->toEqual(11800)
        ->and(PlanPolicy::signedSubmissionsUsed($this->quoteWorkspace))->toBe($action === 'sign' ? 2 : 0);
})->with(['approve', 'sign']);
