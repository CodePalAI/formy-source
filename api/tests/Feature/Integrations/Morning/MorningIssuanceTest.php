<?php

use App\Events\Forms\FormSubmitted;
use App\Http\Resources\Morning\MorningDocumentIssuanceResource;
use App\Jobs\Morning\IssueMorningDocumentJob;
use App\Listeners\Forms\IssueMorningDocuments;
use App\Listeners\Forms\NotifyFormSubmission;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\Morning\MorningConnection;
use App\Models\Morning\MorningDocumentIssuance;
use App\Notifications\Morning\MorningUncertainIssuanceNotification;
use App\Service\FeatureFlags\FeatureFlags;
use App\Service\Morning\Config\MorningIntegrationSettings;
use App\Service\Morning\MorningPauseNotifier;
use App\Service\Morning\MorningPayloadBuilder;
use App\Service\Morning\MorningReconciler;
use App\Service\Morning\MorningReconciliationOutcome;
use App\Service\Morning\MorningTelemetry;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Queue;

/**
 * The idempotent issuance path.
 *
 * A Morning document cannot be edited or deleted once issued, so the only
 * acceptable failure mode is "no document"; "two documents" is not recoverable
 * by any amount of retry logic. Everything here exists to make the second one
 * impossible.
 */
beforeEach(function () {
    config(['morning.enabled' => true]);
    cache()->flush();
    Http::preventStrayRequests();
    Notification::fake();

    // Http::fake() appends stubs and the first match wins, so a second
    // Http::fake() inside a test can never override one registered here. Every
    // response a test needs to vary is therefore held in a property and served
    // through a closure.
    $this->documentResponse = Http::response([
        'id' => 'doc_1',
        'number' => '4021',
        'url' => ['origin' => 'https://morning.example/doc_1'],
    ], 200);

    $this->clientSearchResponse = Http::response(['items' => []], 200);

    Http::fake([
        'cache.greeninvoice.co.il/*' => Http::response(morningCurrencyBody(['USD']), 200),
        '*/oauth/token' => Http::response(morningTokenBody('tok'), 200),
        '*/clients/search' => fn () => $this->clientSearchResponse,
        '*/clients' => Http::response(['id' => 'cli_1'], 200),
        '*/documents' => fn () => $this->documentResponse,
    ]);
});

/**
 * How many times Formy asked Morning to create a document. This is the only
 * number that really matters in this file.
 */
function morningCreateCalls(): int
{
    return collect(Http::recorded())
        ->filter(fn ($pair) => $pair[0]->method() === 'POST' && str_ends_with($pair[0]->url(), '/documents'))
        ->count();
}

/**
 * A form with an active Morning integration and one completed submission.
 */
function morningIssuanceFixture(array $settingsOverrides = [], array $answers = []): array
{
    $user = test()->actingAsTierUser('enterprise');
    $workspace = test()->createUserWorkspace($user);
    $form = test()->createForm($user, $workspace);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);

    $emailField = collect($form->properties)->firstWhere('type', 'email');
    $numberField = collect($form->properties)->firstWhere('type', 'number');

    $integration = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'morning',
        'status' => FormIntegration::STATUS_ACTIVE,
        'logic' => [],
        'data' => array_replace_recursive([
            'connection_id' => $connection->id,
            'document_type' => 305,
            'language' => 'he',
            'currency' => 'ILS',
            'currency_source' => 'fixed',
            'rate_strategy' => 'provider',
            'vat_type' => 0,
            'price_includes_vat' => false,
            'send_email' => false,
            'client' => ['email' => ['source' => 'field', 'field_id' => $emailField['id']]],
            'income' => [
                'description' => ['source' => 'fixed', 'value' => 'Consulting'],
                'quantity' => ['source' => 'fixed', 'value' => '1'],
                'unit_price' => ['source' => 'field', 'field_id' => $numberField['id']],
            ],
        ], $settingsOverrides),
    ]);

    $data = array_merge([
        $emailField['id'] => 'buyer@example.com',
        $numberField['id'] => '200',
    ], $answers);

    $submission = $form->submissions()->create([
        'data' => $data,
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    return [$form, $integration, $submission, $connection, $data];
}

function morningDispatchSubmitted($form, $submission, array $data): void
{
    (new IssueMorningDocuments())->handle(
        new FormSubmitted($form, array_merge($data, ['submission_id' => $submission->id])),
    );
}

// --- recording -----------------------------------------------------------

it('records exactly one issuance row per submission', function () {
    Queue::fake();
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();

    morningDispatchSubmitted($form, $submission, $data);
    morningDispatchSubmitted($form, $submission, $data);
    morningDispatchSubmitted($form, $submission, $data);

    expect(MorningDocumentIssuance::count())->toBe(1);

    // Re-dispatch of the *job* is harmless and deliberate — a stranded pending
    // row must be recoverable — because the claim, not the dispatch, is what
    // grants the right to issue. All of them point at the same row.
    expect(Queue::pushed(IssueMorningDocumentJob::class)->pluck('issuanceId')->unique())
        ->toHaveCount(1);
});

it('creates one document even when the event is delivered three times', function () {
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();

    morningDispatchSubmitted($form, $submission, $data);
    morningDispatchSubmitted($form, $submission, $data);
    morningDispatchSubmitted($form, $submission, $data);

    expect(MorningDocumentIssuance::count())->toBe(1)
        ->and(MorningDocumentIssuance::first()->state)->toBe(MorningDocumentIssuance::STATE_SUCCEEDED)
        ->and(morningCreateCalls())->toBe(1);
});

it('refuses a second row for the same integration and submission at the database level', function () {
    [$form, $integration, $submission] = morningIssuanceFixture();

    MorningDocumentIssuance::create([
        'form_integration_id' => $integration->id,
        'form_submission_id' => $submission->id,
        'workspace_id' => $form->workspace_id,
    ]);

    expect(fn () => MorningDocumentIssuance::create([
        'form_integration_id' => $integration->id,
        'form_submission_id' => $submission->id,
        'workspace_id' => $form->workspace_id,
    ]))->toThrow(Illuminate\Database\QueryException::class);
});

it('records a logic skip instead of silently dropping the submission', function () {
    Queue::fake();
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();

    $emailField = collect($form->properties)->firstWhere('type', 'email');
    $integration->update(['logic' => [
        'operatorIdentifier' => 'and',
        'children' => [[
            'identifier' => $emailField['id'],
            'value' => ['operator' => 'equals', 'property_meta' => ['id' => $emailField['id'], 'type' => 'email'], 'value' => 'nobody@example.com'],
        ]],
    ]]);

    morningDispatchSubmitted($form, $submission, $data);

    expect(MorningDocumentIssuance::first()->state)
        ->toBe(MorningDocumentIssuance::STATE_SKIPPED_LOGIC);
    Queue::assertNotPushed(IssueMorningDocumentJob::class);
});

it('records plan-paused work without touching the provider', function () {
    Queue::fake();
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();

    config(['morning.workspace_allowlist' => [999999]]);

    morningDispatchSubmitted($form, $submission, $data);

    expect(MorningDocumentIssuance::first())
        ->state->toBe(MorningDocumentIssuance::STATE_SKIPPED_PLAN)
        ->review_reason->toBe('plan_paused');
    Queue::assertNotPushed(IssueMorningDocumentJob::class);
});

it('records nothing at all when the deployment flag is off', function () {
    Queue::fake();
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();

    config(['morning.enabled' => false]);

    morningDispatchSubmitted($form, $submission, $data);

    expect(MorningDocumentIssuance::count())->toBe(0);
});

it('still issues for a flagged workspace while the deployment flag is off', function () {
    // The whole point of the account flag: Morning is sold to one customer on
    // an install where it is switched off. Every earlier gate — the registry,
    // the connection controller, the integration save — already lets a flagged
    // account through, so if this listener bailed on the raw switch the
    // customer would configure an active integration and then never be
    // invoiced, with no issuance row to reprocess and nothing in the logs.
    Queue::fake();
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();

    config(['morning.enabled' => false]);
    cache()->flush();

    FeatureFlags::set($form->workspace->owners()->first(), 'morning_integration', true);

    morningDispatchSubmitted($form, $submission, $data);

    expect(MorningDocumentIssuance::count())->toBe(1)
        ->and(MorningDocumentIssuance::first()->state)->toBe(MorningDocumentIssuance::STATE_PENDING);
    Queue::assertPushed(IssueMorningDocumentJob::class);
});

it('keeps issuing nothing for an unflagged workspace on the same switched-off install', function () {
    // The mirror of the test above: one account holding the flag must not
    // reopen the integration for everyone else on the install.
    Queue::fake();
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();

    config(['morning.enabled' => false]);
    cache()->flush();

    $stranger = \App\Models\User::factory()->create();
    FeatureFlags::set($stranger, 'morning_integration', true);

    morningDispatchSubmitted($form, $submission, $data);

    expect(MorningDocumentIssuance::count())->toBe(0);
    Queue::assertNotPushed(IssueMorningDocumentJob::class);
});

it('ignores an inactive integration', function () {
    Queue::fake();
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();

    $integration->update(['status' => FormIntegration::STATUS_INACTIVE]);

    morningDispatchSubmitted($form, $submission, $data);

    expect(MorningDocumentIssuance::count())->toBe(0);
});

it('never runs Morning through the generic integration listener', function () {
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();

    (new NotifyFormSubmission())->handle(
        new FormSubmitted($form, array_merge($data, ['submission_id' => $submission->id])),
    );

    Http::assertNotSent(fn ($request) => str_contains($request->url(), 'greeninvoice'));
});

// --- issuing --------------------------------------------------------------

it('issues one document and records the provider identifiers', function () {
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();

    morningDispatchSubmitted($form, $submission, $data);

    $issuance = MorningDocumentIssuance::first();

    expect($issuance->state)->toBe(MorningDocumentIssuance::STATE_SUCCEEDED)
        ->and($issuance->document_id)->toBe('doc_1')
        ->and($issuance->document_number)->toBe('4021')
        ->and($issuance->document_url)->toBe('https://morning.example/doc_1')
        ->and($issuance->reference)->toBe('FORMY-' . $integration->id . '-' . $submission->id)
        ->and($issuance->request_hash)->not->toBeNull()
        ->and($issuance->issued_at)->not->toBeNull()
        ->and(morningCreateCalls())->toBe(1);
});

it('does not issue a second document when the job runs again', function () {
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();

    morningDispatchSubmitted($form, $submission, $data);
    $issuance = MorningDocumentIssuance::first();

    (new IssueMorningDocumentJob($issuance->id))->handle(
        app(App\Service\Morning\MorningPayloadBuilder::class),
        app(App\Service\Morning\MorningClientSynchronizer::class),
        app(App\Service\Morning\MorningClient::class),
        app(App\Service\Morning\MorningConfigurationValidator::class),
    );

    expect(MorningDocumentIssuance::count())->toBe(1)
        ->and(morningCreateCalls())->toBe(1);
});

it('lets only one of two concurrent workers claim the row', function () {
    [$form, $integration, $submission] = morningIssuanceFixture();

    $issuance = MorningDocumentIssuance::create([
        'form_integration_id' => $integration->id,
        'form_submission_id' => $submission->id,
        'workspace_id' => $form->workspace_id,
    ]);

    $first = $issuance->claim();
    $second = (MorningDocumentIssuance::find($issuance->id))->claim();

    expect($first)->not->toBeNull()
        ->and($second)->toBeNull()
        ->and($issuance->fresh()->attempts)->toBe(1);
});

it('refuses a result written by a worker that lost its claim', function () {
    [$form, $integration, $submission] = morningIssuanceFixture();

    $issuance = MorningDocumentIssuance::create([
        'form_integration_id' => $integration->id,
        'form_submission_id' => $submission->id,
        'workspace_id' => $form->workspace_id,
    ]);

    $issuance->claim();

    expect($issuance->finish('a-stale-token', MorningDocumentIssuance::STATE_SUCCEEDED))->toBeFalse()
        ->and($issuance->fresh()->state)->toBe(MorningDocumentIssuance::STATE_PROCESSING);
});

it('marks a definitive rejection as failed-safe', function () {
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();

    $this->documentResponse = Http::response(['errorCode' => 1001, 'errorMessage' => 'bad vat'], 422);

    morningDispatchSubmitted($form, $submission, $data);

    $issuance = MorningDocumentIssuance::first();

    expect($issuance->state)->toBe(MorningDocumentIssuance::STATE_FAILED_SAFE)
        ->and($issuance->isRetryable())->toBeTrue()
        ->and($issuance->document_id)->toBeNull();
});

it('marks a rate limit as failed-safe because nothing was created', function () {
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();

    $this->documentResponse = Http::response(['errorMessage' => 'slow down'], 429);

    morningDispatchSubmitted($form, $submission, $data);

    expect(MorningDocumentIssuance::first()->state)
        ->toBe(MorningDocumentIssuance::STATE_FAILED_SAFE);
});

it('marks a server error as uncertain rather than retrying it', function () {
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();

    $this->documentResponse = Http::response('', 500);

    morningDispatchSubmitted($form, $submission, $data);

    $issuance = MorningDocumentIssuance::first();

    expect($issuance->state)->toBe(MorningDocumentIssuance::STATE_UNCERTAIN)
        ->and($issuance->review_reason)->toBe('uncertain_outcome')
        ->and($issuance->isRetryable())->toBeFalse()
        ->and($issuance->needsReview())->toBeTrue();
});

it('marks an unreadable success as uncertain', function () {
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();

    $this->documentResponse = Http::response('not json at all', 200, ['Content-Type' => 'text/plain']);

    morningDispatchSubmitted($form, $submission, $data);

    expect(MorningDocumentIssuance::first()->state)
        ->toBe(MorningDocumentIssuance::STATE_UNCERTAIN);
});

it('keeps a malformed provider document identity uncertain without retrying', function (array|string $response) {
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();
    $reference = MorningPayloadBuilder::buildReference($integration->id, $submission->id);
    $payload = app(MorningPayloadBuilder::class)->build(
        MorningIntegrationSettings::fromArray($integration->data),
        $data,
        $reference,
    );
    $telemetry = $this->spy(MorningTelemetry::class);
    $pauseNotifier = $this->spy(MorningPauseNotifier::class);
    $this->documentResponse = Http::response($response, 200, ['Content-Type' => 'application/json']);

    morningDispatchSubmitted($form, $submission, $data);

    $issuance = MorningDocumentIssuance::first();

    expect($issuance)
        ->state->toBe(MorningDocumentIssuance::STATE_UNCERTAIN)
        ->error_code->toBe('malformed_success_response')
        ->error_message->toBe(trans('messages.morning.uncertain_outcome'))
        ->review_reason->toBe('uncertain_outcome')
        ->issued_at->toBeNull()
        ->document_id->toBeNull()
        ->document_number->toBeNull()
        ->document_url->toBeNull()
        ->reference->toBe($reference)
        ->request_hash->toBe($payload->requestHash)
        ->config_snapshot->toBe($payload->redacted())
        ->environment->toBe($connection->environment)
        ->credential_version->toBe($connection->credential_version)
        ->morning_connection_id->toBe($connection->id)
        ->claim_token->toBeNull()
        ->attempts->toBe(1);
    expect($issuance->isRetryable())->toBeFalse()
        ->and($issuance->requeue())->toBeFalse();
    expect((new MorningDocumentIssuanceResource($issuance))->resolve())
        ->toMatchArray(['can_retry' => false, 'can_reconcile' => true, 'needs_review' => true]);

    $this->postJson(route('open.forms.integrations.morning.issuances.retry', [$form, $issuance]))
        ->assertStatus(422);
    morningDispatchSubmitted($form, $submission, $data);
    app()->call([new IssueMorningDocumentJob($issuance->id), 'handle']);

    expect(MorningDocumentIssuance::count())->toBe(1)
        ->and($issuance->fresh()->state)->toBe(MorningDocumentIssuance::STATE_UNCERTAIN)
        ->and($issuance->fresh()->attempts)->toBe(1)
        ->and(morningCreateCalls())->toBe(1);
    Notification::assertSentTo($form->workspace->owners()->first(), MorningUncertainIssuanceNotification::class);
    Notification::assertSentTimes(MorningUncertainIssuanceNotification::class, 1);
    $telemetry->shouldHaveReceived('issuance')->with(
        MorningTelemetry::UNCERTAIN,
        Mockery::on(fn ($row) => $row->id === $issuance->id),
        ['code' => 'malformed_success_response'],
    )->once();
    foreach ([MorningTelemetry::ISSUED, MorningTelemetry::REVIEW_REQUIRED, MorningTelemetry::FAILED_SAFE] as $event) {
        $telemetry->shouldNotHaveReceived('issuance', [$event, Mockery::any(), Mockery::any()]);
    }
    $pauseNotifier->shouldNotHaveReceived('clear');
})->with([
    'empty object' => ['{}'],
    'empty list' => ['[]'],
    'number and url without id' => [['number' => '4021', 'url' => ['origin' => 'https://morning.example/unconfirmed']]],
    'null id' => [['id' => null]],
    'empty id' => [['id' => '']],
    'whitespace id' => [['id' => " \t\r\n"]],
    'true id' => [['id' => true]],
    'false id' => [['id' => false]],
    'zero integer id' => [['id' => 0]],
    'integer id' => [['id' => 123]],
    'float id' => [['id' => 1.5]],
    'array id' => [['id' => ['doc_1']]],
    'object id' => ['{"id":{"value":"doc_1"}}'],
]);

it('accepts a nonblank opaque provider document identity without requiring optional metadata', function (string $id, bool $withMetadata) {
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();
    $metadata = $withMetadata ? ['number' => '4021', 'url' => ['origin' => 'https://morning.example/confirmed']] : [];
    $this->documentResponse = Http::response(['id' => $id] + $metadata, 200);

    morningDispatchSubmitted($form, $submission, $data);

    expect(MorningDocumentIssuance::first())
        ->state->toBe(MorningDocumentIssuance::STATE_SUCCEEDED)
        ->document_id->toBe($id)
        ->document_number->toBe($metadata['number'] ?? null)
        ->document_url->toBe($metadata['url']['origin'] ?? null)
        ->issued_at->not->toBeNull()
        ->error_code->toBeNull();
    expect(morningCreateCalls())->toBe(1);
    Notification::assertNothingSent();
})->with(['non-UUID' => ['opaque-document_2026-7'], 'numeric string' => ['0']])
    ->with(['without optional metadata' => [false], 'with optional metadata' => [true]]);

it('keeps a malformed provider document identity uncertain even with ambiguous clients', function () {
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();
    $this->clientSearchResponse = Http::response(['items' => [
        ['id' => 'cli_1', 'emails' => ['buyer@example.com']],
        ['id' => 'cli_2', 'emails' => ['buyer@example.com']],
    ]], 200);
    $this->documentResponse = Http::response(['number' => '4021'], 200);

    morningDispatchSubmitted($form, $submission, $data);

    expect(MorningDocumentIssuance::first())
        ->state->toBe(MorningDocumentIssuance::STATE_UNCERTAIN)
        ->review_reason->toBe('uncertain_outcome')
        ->client_match->toBe('ambiguous')
        ->morning_client_id->toBeNull()
        ->document_id->toBeNull()
        ->issued_at->toBeNull();
    expect(morningCreateCalls())->toBe(1);
    Notification::assertSentTimes(MorningUncertainIssuanceNotification::class, 1);
    Http::assertNotSent(fn ($request) => $request->method() === 'PUT'
        || str_ends_with($request->url(), '/clients'));
});

it('looks up a malformed provider document identity without creating another document', function (bool $found) {
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();
    $this->documentResponse = Http::response('{}', 200);
    Http::fake(['*/documents/search' => Http::response(['items' => $found ? [[
        'id' => 'opaque-found_2026',
        'number' => '7788',
        'type' => 305,
        'currency' => 'ILS',
        'amount' => 234,
        'vat' => 34,
        'description' => 'Consulting ' . MorningPayloadBuilder::buildReference($integration->id, $submission->id),
    ]] : []], 200)]);

    morningDispatchSubmitted($form, $submission, $data);

    $issuance = MorningDocumentIssuance::first();
    expect($issuance->state)->toBe(MorningDocumentIssuance::STATE_UNCERTAIN)
        ->and(morningCreateCalls())->toBe(1);

    $result = app(MorningReconciler::class)->reconcile($issuance);

    expect($result->outcome)->toBe($found ? MorningReconciliationOutcome::RESOLVED : MorningReconciliationOutcome::NO_MATCH)
        ->and($issuance->fresh()->state)->toBe($found ? MorningDocumentIssuance::STATE_SUCCEEDED : MorningDocumentIssuance::STATE_UNCERTAIN)
        ->and($issuance->fresh()->document_id)->toBe($found ? 'opaque-found_2026' : null)
        ->and($issuance->fresh()->isRetryable())->toBeFalse()
        ->and(morningCreateCalls())->toBe(1);
    Http::assertSent(fn ($request) => str_ends_with($request->url(), '/documents/search'));
})->with(['no match' => [false], 'matching fake record' => [true]]);

it('refuses to requeue an uncertain row', function () {
    [$form, $integration, $submission] = morningIssuanceFixture();

    $issuance = MorningDocumentIssuance::factory()->uncertain()->create([
        'form_integration_id' => $integration->id,
        'form_submission_id' => $submission->id,
        'workspace_id' => $form->workspace_id,
    ]);

    expect($issuance->requeue())->toBeFalse()
        ->and($issuance->fresh()->state)->toBe(MorningDocumentIssuance::STATE_UNCERTAIN);
});

it('refuses to requeue a succeeded row', function () {
    [$form, $integration, $submission] = morningIssuanceFixture();

    $issuance = MorningDocumentIssuance::factory()->succeeded()->create([
        'form_integration_id' => $integration->id,
        'form_submission_id' => $submission->id,
        'workspace_id' => $form->workspace_id,
    ]);

    expect($issuance->requeue())->toBeFalse()
        ->and($issuance->fresh()->state)->toBe(MorningDocumentIssuance::STATE_SUCCEEDED);
});

it('allows requeueing a failed-safe row', function () {
    [$form, $integration, $submission] = morningIssuanceFixture();

    $issuance = MorningDocumentIssuance::factory()->failedSafe()->create([
        'form_integration_id' => $integration->id,
        'form_submission_id' => $submission->id,
        'workspace_id' => $form->workspace_id,
    ]);

    expect($issuance->requeue())->toBeTrue()
        ->and($issuance->fresh())
        ->state->toBe(MorningDocumentIssuance::STATE_PENDING)
        ->error_code->toBeNull();
});

it('stops before the provider when entitlement lapsed while queued', function () {
    Queue::fake();
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();

    morningDispatchSubmitted($form, $submission, $data);
    $issuance = MorningDocumentIssuance::first();

    config(['morning.enabled' => false]);

    (new IssueMorningDocumentJob($issuance->id))->handle(
        app(App\Service\Morning\MorningPayloadBuilder::class),
        app(App\Service\Morning\MorningClientSynchronizer::class),
        app(App\Service\Morning\MorningClient::class),
        app(App\Service\Morning\MorningConfigurationValidator::class),
    );

    expect($issuance->fresh()->state)->toBe(MorningDocumentIssuance::STATE_SKIPPED_PLAN);
    Http::assertNotSent(fn ($request) => str_contains($request->url(), '/documents'));
});

it('fails safe when a mapped value is unusable, without calling the provider', function () {
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture(answers: []);

    $numberField = collect($form->properties)->firstWhere('type', 'number');
    $submission->update(['data' => array_merge($submission->data, [$numberField['id'] => 'abc'])]);

    morningDispatchSubmitted($form, $submission, $data);

    expect(MorningDocumentIssuance::first())
        ->state->toBe(MorningDocumentIssuance::STATE_FAILED_SAFE)
        ->error_code->toBe('not_numeric');

    Http::assertNotSent(fn ($request) => str_contains($request->url(), '/documents'));
});

it('issues but flags for review when several clients share the email', function () {
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();

    $this->clientSearchResponse = Http::response(['items' => [
        ['id' => 'cli_1', 'emails' => ['buyer@example.com']],
        ['id' => 'cli_2', 'emails' => ['buyer@example.com']],
    ]], 200);
    $this->documentResponse = Http::response(['id' => 'doc_9', 'number' => '5'], 200);

    morningDispatchSubmitted($form, $submission, $data);

    expect(MorningDocumentIssuance::first())
        ->state->toBe(MorningDocumentIssuance::STATE_REVIEW_REQUIRED)
        ->client_match->toBe('ambiguous')
        ->morning_client_id->toBeNull()
        ->document_id->toBe('doc_9');

    // Nothing was written to the customer's client list while it is ambiguous.
    Http::assertNotSent(fn ($request) => $request->method() === 'PUT');
});

it('keeps customer details out of the stored snapshot', function () {
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();

    morningDispatchSubmitted($form, $submission, $data);

    $snapshot = json_encode(MorningDocumentIssuance::first()->config_snapshot);

    expect($snapshot)->not->toContain('buyer@example.com')
        ->and($snapshot)->toContain('200.00');
});

it('stamps the credential version and environment that were actually used', function () {
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();

    morningDispatchSubmitted($form, $submission, $data);

    expect(MorningDocumentIssuance::first())
        ->credential_version->toBe($connection->credential_version)
        ->environment->toBe($connection->environment);
});

it('treats an unexpected crash as uncertain, because a crash is not proof of nothing', function () {
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();

    // A throw from inside the client could have happened either side of the
    // wire — a serializer bug, an OOM, a killed worker. The row must not be
    // left claimable on the assumption that nothing was created.
    app()->bind(App\Service\Morning\MorningClient::class, fn () => new class () extends App\Service\Morning\MorningClient {
        public function postCreatingDocument($connection, string $path, array $payload): array
        {
            throw new RuntimeException('boom');
        }
    });

    expect(fn () => morningDispatchSubmitted($form, $submission, $data))
        ->toThrow(RuntimeException::class);

    $issuance = MorningDocumentIssuance::first();

    expect($issuance->state)->toBe(MorningDocumentIssuance::STATE_UNCERTAIN)
        ->and($issuance->isRetryable())->toBeFalse()
        ->and($issuance->reference)->not->toBeNull()
        ->and($issuance->request_hash)->not->toBeNull();
});

it('keeps the audit trail even when the outcome is unknown', function () {
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();

    $this->documentResponse = Http::response('', 500);

    morningDispatchSubmitted($form, $submission, $data);

    // Without these three, an uncertain row cannot be reconciled at all: the
    // reference is how the document is found and the hash is how it is proven.
    expect(MorningDocumentIssuance::first())
        ->reference->toBe('FORMY-' . $integration->id . '-' . $submission->id)
        ->request_hash->not->toBeNull()
        ->config_snapshot->not->toBeNull();
});

it('does not issue for an integration that was switched off before the job ran', function () {
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();

    Queue::fake();
    morningDispatchSubmitted($form, $submission, $data);
    $issuance = MorningDocumentIssuance::first();

    // Turning the integration off is the documented way to stop issuing. The
    // listener honours it, but a retry or a paused-work reprocess reaches the
    // job directly, so a stale history screen could otherwise create a
    // permanent document from an integration the customer disabled.
    $integration->update(['status' => FormIntegration::STATUS_INACTIVE]);

    app()->call([new IssueMorningDocumentJob($issuance->id), 'handle']);

    expect($issuance->fresh()->state)->toBe(MorningDocumentIssuance::STATE_FAILED_SAFE)
        ->and($issuance->fresh()->error_code)->toBe('integration_inactive')
        ->and(morningCreateCalls())->toBe(0);
});

it('does not issue for an integration that was deleted before the job ran', function () {
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();

    Queue::fake();
    morningDispatchSubmitted($form, $submission, $data);
    $issuance = MorningDocumentIssuance::first();

    // The relation is `withTrashed()` so history survives a deleted
    // integration; that must not also mean a deleted one can still issue.
    $integration->delete();

    app()->call([new IssueMorningDocumentJob($issuance->id), 'handle']);

    expect($issuance->fresh()->state)->toBe(MorningDocumentIssuance::STATE_FAILED_SAFE)
        ->and($issuance->fresh()->error_code)->toBe('integration_inactive')
        ->and(morningCreateCalls())->toBe(0);
});

// --- Tax Authority allocation numbers ---------------------------------------

it('records what Morning says about a tax invoice\'s allocation number', function () {
    $this->documentResponse = Http::response([
        'id' => 'doc_1',
        'number' => '4021',
        'url' => ['origin' => 'https://morning.example/doc_1'],
        'taxAuthorityConfirmationInitiated' => true,
        'taxAuthorityConfirmationLastError' => 0,
        'allocationNumber' => '20261012163314614014050888',
    ], 200);
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();

    morningDispatchSubmitted($form, $submission, $data);

    $issuance = MorningDocumentIssuance::firstOrFail();
    expect($issuance->state)->toBe(MorningDocumentIssuance::STATE_SUCCEEDED)
        ->and($issuance->tax_authority_initiated)->toBeTrue()
        ->and($issuance->tax_authority_last_error)->toBe(0)
        ->and($issuance->allocation_number)->toBe('20261012163314614014050888');

    $resource = (new MorningDocumentIssuanceResource($issuance))->toArray(request());
    expect($resource['allocation_number'])->toBe('20261012163314614014050888');
});

it('asks for review, not a retry, when the allocation-number request failed', function () {
    $this->documentResponse = Http::response([
        'id' => 'doc_1',
        'number' => '4021',
        'taxAuthorityConfirmationInitiated' => true,
        'taxAuthorityConfirmationLastError' => 406,
    ], 200);
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();

    morningDispatchSubmitted($form, $submission, $data);

    $issuance = MorningDocumentIssuance::firstOrFail();
    expect($issuance->state)->toBe(MorningDocumentIssuance::STATE_REVIEW_REQUIRED)
        ->and($issuance->review_reason)->toBe('tax_authority_allocation_failed')
        ->and($issuance->tax_authority_last_error)->toBe(406)
        ->and($issuance->document_id)->toBe('doc_1')
        ->and($issuance->isRetryable())->toBeFalse()
        ->and(morningCreateCalls())->toBe(1);
});

it('ignores allocation fields on document types that never carry an allocation number', function () {
    $this->documentResponse = Http::response([
        'id' => 'doc_1',
        'number' => '17',
        'taxAuthorityConfirmationLastError' => 406,
        'allocationNumber' => '123',
    ], 200);
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture(['document_type' => 10]);

    morningDispatchSubmitted($form, $submission, $data);

    $issuance = MorningDocumentIssuance::firstOrFail();
    expect($issuance->state)->toBe(MorningDocumentIssuance::STATE_SUCCEEDED)
        ->and($issuance->allocation_number)->toBeNull()
        ->and($issuance->tax_authority_last_error)->toBeNull();
});

it('tells the owner what to fix in Morning when Morning refuses for a reason only Morning can fix', function (int $code, string $errorCode) {
    app()->setLocale('he');
    $this->documentResponse = Http::response(['errorCode' => $code, 'errorMessage' => 'טקסט ממורנינג'], 400);
    [$form, $integration, $submission, $connection, $data] = morningIssuanceFixture();

    morningDispatchSubmitted($form, $submission, $data);

    $issuance = MorningDocumentIssuance::firstOrFail();
    expect($issuance->state)->toBe(MorningDocumentIssuance::STATE_FAILED_SAFE)
        ->and($issuance->error_code)->toBe($errorCode)
        ->and($issuance->error_message)->toStartWith('מורנינג לא הפיקה את המסמך')
        ->and($issuance->error_message)->not->toContain('API');
})->with([
    'monthly document maximum' => [1112, 'monthly_document_limit'],
    'renew the subscription' => [1006, 'subscription_renewal'],
    'debt on the account' => [1015, 'account_debt'],
    'higher plan required' => [1012, 'plan_too_low'],
    'no active business' => [1003, 'no_active_business'],
    'key invalid' => [2700, 'key_invalid'],
    'key state' => [2701, 'key_state_invalid'],
    'extra authentication' => [2702, 'key_extra_authentication'],
]);
