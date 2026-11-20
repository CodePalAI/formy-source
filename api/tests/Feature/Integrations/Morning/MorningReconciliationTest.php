<?php

use App\Models\Integration\FormIntegration;
use App\Models\Morning\MorningConnection;
use App\Models\Morning\MorningDocumentIssuance;
use App\Service\Morning\MorningReconciler;
use App\Service\Morning\MorningReconciliationOutcome;
use Illuminate\Support\Facades\Http;

/**
 * Reconciling an uncertain issuance.
 *
 * The single rule this file exists to prove: an unknown outcome is resolved by
 * *looking*, and never by issuing again. Every path below either finds the one
 * document that carries this submission's reference, or leaves the row alone
 * for a human — it must never produce a create call.
 */
beforeEach(function () {
    config(['morning.enabled' => true]);
    cache()->flush();

    $this->searchResponse = Http::response(['items' => []], 200);
    $this->documentResponse = Http::response(['errorMessage' => 'not found'], 404);

    Http::fake([
        '*/oauth/token' => Http::response(morningTokenBody('tok'), 200),
        '*/documents/search' => fn () => $this->searchResponse,
        '*/documents/*' => fn () => $this->documentResponse,
    ]);
});

function morningReconcileFixture(string $state = MorningDocumentIssuance::STATE_UNCERTAIN): array
{
    $user = test()->actingAsTierUser('enterprise');
    $workspace = test()->createUserWorkspace($user);
    $form = test()->createForm($user, $workspace);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);

    $integration = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'morning',
        'status' => FormIntegration::STATUS_ACTIVE,
        'logic' => [],
        'data' => ['connection_id' => $connection->id, 'document_type' => 305],
    ]);

    $submission = $form->submissions()->create(['data' => [], 'status' => 'completed']);

    $issuance = MorningDocumentIssuance::factory()->create([
        'form_integration_id' => $integration->id,
        'form_submission_id' => $submission->id,
        'workspace_id' => $workspace->id,
        'morning_connection_id' => $connection->id,
        'state' => $state,
        'reference' => 'FORMY-' . $integration->id . '-' . $submission->id,
        'document_type' => 305,
        'environment' => $connection->environment,
        'config_snapshot' => [
            'type' => 305,
            'currency' => 'ILS',
            'quantity' => '1.00',
            'unit_price' => '200.00',
            'price_includes_vat' => false,
            'reference' => 'FORMY-' . $integration->id . '-' . $submission->id,
        ],
    ]);

    return [$user, $form, $integration, $submission, $issuance];
}

function morningDocumentFixture(string $reference, array $overrides = []): array
{
    return array_merge([
        'id' => 'doc_found',
        'number' => '7788',
        'type' => 305,
        'currency' => 'ILS',
        'amount' => 234,
        'vat' => 34,
        'description' => 'Consulting ' . $reference,
        'url' => ['origin' => 'https://morning.example/doc_found'],
    ], $overrides);
}

function morningReconcile(MorningDocumentIssuance $issuance)
{
    return app(MorningReconciler::class)->reconcile($issuance);
}

// --- automatic reconciliation --------------------------------------------

it('resolves an uncertain issuance when exactly one document carries the reference', function () {
    [, , , , $issuance] = morningReconcileFixture();

    $this->searchResponse = Http::response([
        'items' => [morningDocumentFixture($issuance->reference)],
    ], 200);

    $result = morningReconcile($issuance);

    expect($result->outcome)->toBe(MorningReconciliationOutcome::RESOLVED)
        ->and($issuance->fresh())
        ->state->toBe(MorningDocumentIssuance::STATE_SUCCEEDED)
        ->document_id->toBe('doc_found')
        ->document_number->toBe('7788')
        ->document_url->toBe('https://morning.example/doc_found')
        ->review_reason->toBe('reconciled')
        ->issued_at->not->toBeNull();
});

it('never asks Morning to create anything while reconciling', function () {
    [, , , , $issuance] = morningReconcileFixture();

    $this->searchResponse = Http::response([
        'items' => [morningDocumentFixture($issuance->reference)],
    ], 200);

    morningReconcile($issuance);

    Http::assertNotSent(fn ($request) => $request->method() === 'POST'
        && str_ends_with($request->url(), '/documents'));
});

it('leaves the row uncertain when nothing matches, because absence is not proof', function () {
    [, , , , $issuance] = morningReconcileFixture();

    $result = morningReconcile($issuance);

    expect($result->outcome)->toBe(MorningReconciliationOutcome::NO_MATCH)
        ->and($result->outcome->isRepeatable())->toBeTrue()
        ->and($issuance->fresh())
        ->state->toBe(MorningDocumentIssuance::STATE_UNCERTAIN)
        ->review_reason->toBe('reconcile_no_match')
        ->and($issuance->fresh()->isRetryable())->toBeFalse();
});

it('refuses to choose when several documents carry the reference', function () {
    [, , , , $issuance] = morningReconcileFixture();

    $this->searchResponse = Http::response(['items' => [
        morningDocumentFixture($issuance->reference, ['id' => 'doc_a']),
        morningDocumentFixture($issuance->reference, ['id' => 'doc_b']),
    ]], 200);

    $result = morningReconcile($issuance);

    expect($result->outcome)->toBe(MorningReconciliationOutcome::MULTIPLE_MATCHES)
        ->and($result->outcome->isRepeatable())->toBeFalse()
        ->and($result->toArray()['candidate_count'])->toBe(2)
        ->and($issuance->fresh())
        ->state->toBe(MorningDocumentIssuance::STATE_UNCERTAIN)
        ->review_reason->toBe('reconcile_multiple_matches');
});

it('does not mistake a longer reference for this one', function () {
    [, , , , $issuance] = morningReconcileFixture();

    // FORMY-1-1 must not match FORMY-1-11: submission 11's document belongs to
    // a different sale.
    $this->searchResponse = Http::response(['items' => [
        morningDocumentFixture($issuance->reference . '1'),
    ]], 200);

    expect(morningReconcile($issuance)->outcome)
        ->toBe(MorningReconciliationOutcome::NO_MATCH);
});

it('rejects a candidate of the wrong document type', function () {
    [, , , , $issuance] = morningReconcileFixture();

    $this->searchResponse = Http::response(['items' => [
        morningDocumentFixture($issuance->reference, ['type' => 300]),
    ]], 200);

    expect(morningReconcile($issuance)->outcome)
        ->toBe(MorningReconciliationOutcome::NO_MATCH);
});

it('rejects a candidate in a different currency', function () {
    [, , , , $issuance] = morningReconcileFixture();

    $this->searchResponse = Http::response(['items' => [
        morningDocumentFixture($issuance->reference, ['currency' => 'USD']),
    ]], 200);

    expect(morningReconcile($issuance)->outcome)
        ->toBe(MorningReconciliationOutcome::NO_MATCH);
});

it('asks Morning to filter by the reference before falling back to a broad scan', function () {
    // We only ever read page 1, so a busy business could have the target
    // document sitting on page 2. Narrowing server-side avoids that.
    [, , , , $issuance] = morningReconcileFixture();

    $this->searchResponse = Http::response(['items' => [
        morningDocumentFixture($issuance->reference),
    ]], 200);

    expect(morningReconcile($issuance)->outcome)
        ->toBe(MorningReconciliationOutcome::RESOLVED);

    $searches = collect(Http::recorded())
        ->filter(fn ($pair) => str_contains($pair[0]->url(), 'documents/search'));

    // Found on the narrowed search, so the broad one is never issued.
    expect($searches)->toHaveCount(1);
    expect($searches->first()[0]->data()['description'] ?? null)->toBe($issuance->reference);
});

it('still finds the document when Morning ignores the description filter', function () {
    // Whether that filter is a substring match is undocumented. A miss must not
    // be read as absence, or reconcile would get worse than it was.
    [, , , , $issuance] = morningReconcileFixture();

    $this->searchResponse = Http::response(['items' => []], 200);

    expect(morningReconcile($issuance)->outcome)
        ->toBe(MorningReconciliationOutcome::NO_MATCH);

    $searches = collect(Http::recorded())
        ->filter(fn ($pair) => str_contains($pair[0]->url(), 'documents/search'))
        ->values();

    expect($searches)->toHaveCount(2);
    expect($searches[0][0]->data())->toHaveKey('description');
    expect($searches[1][0]->data())->not->toHaveKey('description');
});

it('attaches a document whose total was rounded by the business, and says so', function () {
    // Morning's `amount` is the total "including the VAT, Discount & Rounding".
    // A business with total-rounding configured reports a figure that cannot
    // equal our raw line total, and rejecting on that used to strand the row
    // in `uncertain` with no way out.
    [, , , , $issuance] = morningReconcileFixture();

    $this->searchResponse = Http::response(['items' => [
        morningDocumentFixture($issuance->reference, ['amount' => 235, 'vat' => 0]),
    ]], 200);

    expect(morningReconcile($issuance)->outcome)
        ->toBe(MorningReconciliationOutcome::RESOLVED);

    expect($issuance->refresh())
        ->state->toBe(MorningDocumentIssuance::STATE_SUCCEEDED)
        ->review_reason->toBe('reconciled_amount_differs');
});

it('does not flag a discrepancy when the amount reconciles exactly', function () {
    [, , , , $issuance] = morningReconcileFixture();

    $this->searchResponse = Http::response(['items' => [
        morningDocumentFixture($issuance->reference),
    ]], 200);

    expect(morningReconcile($issuance)->outcome)
        ->toBe(MorningReconciliationOutcome::RESOLVED);

    expect($issuance->refresh()->review_reason)->toBe('reconciled');
});

it('accepts a candidate whose VAT-inclusive total matches a gross configuration', function () {
    [, , , , $issuance] = morningReconcileFixture();

    $issuance->forceFill(['config_snapshot' => array_merge($issuance->config_snapshot, [
        'price_includes_vat' => true,
    ])])->save();

    $this->searchResponse = Http::response(['items' => [
        morningDocumentFixture($issuance->reference, ['amount' => 200, 'vat' => 29.06]),
    ]], 200);

    expect(morningReconcile($issuance)->outcome)
        ->toBe(MorningReconciliationOutcome::RESOLVED);
});

it('changes nothing when Morning cannot be reached', function () {
    [, , , , $issuance] = morningReconcileFixture();

    $this->searchResponse = Http::response('', 503);

    $result = morningReconcile($issuance);

    expect($result->outcome)->toBe(MorningReconciliationOutcome::UNAVAILABLE)
        ->and($result->outcome->isRepeatable())->toBeTrue()
        ->and($issuance->fresh())
        ->state->toBe(MorningDocumentIssuance::STATE_UNCERTAIN)
        ->review_reason->toBeNull();
});

it('refuses to reconcile a row that already succeeded', function () {
    [, , , , $issuance] = morningReconcileFixture(MorningDocumentIssuance::STATE_SUCCEEDED);

    expect(morningReconcile($issuance)->outcome)
        ->toBe(MorningReconciliationOutcome::NOT_APPLICABLE);

    Http::assertNothingSent();
});

it('refuses to reconcile a failed-safe row, which has nothing to find', function () {
    [, , , , $issuance] = morningReconcileFixture(MorningDocumentIssuance::STATE_FAILED_SAFE);

    expect(morningReconcile($issuance)->outcome)
        ->toBe(MorningReconciliationOutcome::NOT_APPLICABLE);
});

it('refuses to reconcile a row that never got a reference', function () {
    [, , , , $issuance] = morningReconcileFixture();
    $issuance->forceFill(['reference' => null])->save();

    expect(morningReconcile($issuance)->outcome)
        ->toBe(MorningReconciliationOutcome::NOT_APPLICABLE);
});

// --- endpoints ------------------------------------------------------------

it('lists issuance history with per-state counts', function () {
    [, $form, $integration, $submission] = morningReconcileFixture();

    MorningDocumentIssuance::factory()->failedSafe()->create([
        'form_integration_id' => $integration->id,
        'form_submission_id' => $form->submissions()->create(['data' => [], 'status' => 'completed'])->id,
        'workspace_id' => $form->workspace_id,
    ]);

    $response = $this->getJson(route('open.forms.integrations.morning.issuances.index', $form));

    $response->assertSuccessful();

    expect($response->json('data'))->toHaveCount(2)
        ->and($response->json('counts.uncertain'))->toBe(1)
        ->and($response->json('counts.failed_safe'))->toBe(1);
});

it('tells the client which actions a state allows', function () {
    [, $form, , , $issuance] = morningReconcileFixture();

    $row = collect($this->getJson(route('open.forms.integrations.morning.issuances.index', $form))->json('data'))
        ->firstWhere('id', $issuance->id);

    // The single most important thing this API says: an uncertain row offers
    // reconciliation, never a retry.
    expect($row['can_retry'])->toBeFalse()
        ->and($row['can_reconcile'])->toBeTrue()
        ->and($row['needs_review'])->toBeTrue();
});

it('keeps customer data out of the history payload', function () {
    [, $form, , , $issuance] = morningReconcileFixture();

    $body = $this->getJson(route('open.forms.integrations.morning.issuances.index', $form))->getContent();

    // The snapshot carries amounts and flags; nothing that identifies a buyer
    // or a credential may ride along with them.
    expect($body)->not->toContain('api_key')
        ->and($body)->not->toContain('clientEmail')
        ->and($body)->not->toContain('@')
        ->and($body)->not->toContain('claim_token')
        ->and($body)->toContain('FORMY-');
});

it('reconciles through the endpoint', function () {
    [, $form, , , $issuance] = morningReconcileFixture();

    $this->searchResponse = Http::response([
        'items' => [morningDocumentFixture($issuance->reference)],
    ], 200);

    $response = $this->postJson(
        route('open.forms.integrations.morning.issuances.reconcile', [$form, $issuance->id])
    );

    $response->assertSuccessful();

    expect($response->json('result.outcome'))->toBe('resolved')
        ->and($response->json('issuance.state'))->toBe('succeeded');
});

it('refuses to retry an uncertain row through the endpoint', function () {
    [, $form, , , $issuance] = morningReconcileFixture();

    $this->postJson(route('open.forms.integrations.morning.issuances.retry', [$form, $issuance->id]))
        ->assertStatus(422);

    expect($issuance->fresh()->state)->toBe(MorningDocumentIssuance::STATE_UNCERTAIN);
});

it('retries a failed-safe row through the endpoint', function () {
    [, $form, , , $issuance] = morningReconcileFixture(MorningDocumentIssuance::STATE_FAILED_SAFE);

    Illuminate\Support\Facades\Queue::fake();

    $this->postJson(route('open.forms.integrations.morning.issuances.retry', [$form, $issuance->id]))
        ->assertSuccessful();

    Illuminate\Support\Facades\Queue::assertPushed(App\Jobs\Morning\IssueMorningDocumentJob::class);
});

it('links a document an admin found, after verifying it', function () {
    [, $form, , , $issuance] = morningReconcileFixture();

    $this->documentResponse = Http::response(morningDocumentFixture($issuance->reference), 200);

    $this->postJson(
        route('open.forms.integrations.morning.issuances.link', [$form, $issuance->id]),
        ['document_id' => 'doc_found']
    )->assertSuccessful();

    expect($issuance->fresh())
        ->state->toBe(MorningDocumentIssuance::STATE_SUCCEEDED)
        ->review_reason->toBe('manually_linked')
        ->reviewed_by->not->toBeNull();
});

it('lets an admin link a document whose total was rounded, instead of stranding the row', function () {
    // The manual path is the last exit from `uncertain`: retry needs
    // failed_safe and reprocess needs skipped_plan. Refusing the very document
    // the admin located left the row unclearable outside the database.
    [, $form, , , $issuance] = morningReconcileFixture();

    $this->documentResponse = Http::response(
        morningDocumentFixture($issuance->reference, ['amount' => 235, 'vat' => 0]),
        200
    );

    $this->postJson(
        route('open.forms.integrations.morning.issuances.link', [$form, $issuance->id]),
        ['document_id' => 'doc_rounded']
    )->assertSuccessful();

    expect($issuance->fresh())
        ->state->toBe(MorningDocumentIssuance::STATE_SUCCEEDED)
        ->review_reason->toBe('manually_linked_amount_differs');
});

it('refuses to link a document that does not match the submission', function () {
    [, $form, , , $issuance] = morningReconcileFixture();

    $this->documentResponse = Http::response(
        morningDocumentFixture('FORMY-999-999'),
        200
    );

    $this->postJson(
        route('open.forms.integrations.morning.issuances.link', [$form, $issuance->id]),
        ['document_id' => 'doc_other']
    )->assertStatus(422);

    expect($issuance->fresh()->state)->toBe(MorningDocumentIssuance::STATE_UNCERTAIN);
});

it('hides issuances belonging to another form', function () {
    [$user, $form, , , $issuance] = morningReconcileFixture();
    $otherForm = $this->createForm($user, $form->workspace);

    $this->postJson(
        route('open.forms.integrations.morning.issuances.reconcile', [$otherForm, $issuance->id])
    )->assertStatus(404);
});

it('hides the history from someone outside the workspace', function () {
    [, $form] = morningReconcileFixture();

    auth()->logout();
    $stranger = $this->createUser();
    $this->createUserWorkspace($stranger);
    $this->actingAs($stranger);

    $this->getJson(route('open.forms.integrations.morning.issuances.index', $form))
        ->assertStatus(403);
});

it('still shows the history when the deployment flag is off', function () {
    // This test used to assert the opposite, and it was asserting a bug. The
    // kill switch is the documented incident lever and the rollback path; it
    // stops writes. It must not hide the ledger, because this endpoint is the
    // only read path for `morning_document_issuances` anywhere, and those rows
    // are the only local evidence that an unrevokable tax document exists.
    // Ownership is still enforced — see the 403 above.
    [, $form] = morningReconcileFixture();

    config(['morning.enabled' => false]);

    $this->getJson(route('open.forms.integrations.morning.issuances.index', $form))
        ->assertSuccessful();
});
