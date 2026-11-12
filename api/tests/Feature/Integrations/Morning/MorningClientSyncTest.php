<?php

use App\Models\Morning\MorningConnection;
use App\Service\Morning\MorningClient;
use App\Service\Morning\MorningClientIdentity;
use App\Service\Morning\MorningClientMatch;
use App\Service\Morning\MorningClientSynchronizer;
use App\Service\Morning\MorningTokenProvider;
use App\Service\Morning\MorningValueException;
use Illuminate\Support\Facades\Http;

/**
 * Matching a submission's customer to a Morning client record.
 *
 * Every rule tested here exists because the alternative silently corrupts a
 * customer's accounting data: a fuzzy match bills the wrong person, an
 * overwriting update deletes contact details nobody asked us to touch.
 */
beforeEach(function () {
    config(['morning.enabled' => true]);
    cache()->flush();

    $this->connection = MorningConnection::factory()->verified()->make(['id' => 1]);
    $this->sync = new MorningClientSynchronizer(new MorningClient(new MorningTokenProvider()));

    $this->payload = [
        'name' => 'Buyer Ltd',
        'emails' => ['buyer@example.com'],
        'phone' => '050-1111111',
    ];
});

function morningClientFakes(array $stubs): void
{
    Http::fake(array_merge([
        '*/oauth/token' => Http::response(morningTokenBody('tok'), 200),
    ], $stubs));
}

it('creates a client when nothing matches', function () {
    morningClientFakes([
        '*/clients/search' => Http::response(['items' => []], 200),
        '*/clients' => Http::response(['id' => 'cli_1'], 200),
    ]);

    $resolution = $this->sync->resolve($this->connection, $this->payload);

    expect($resolution->match)->toBe(MorningClientMatch::CREATED)
        ->and($resolution->clientId)->toBe('cli_1')
        ->and($resolution->needsReview())->toBeFalse();
});

it('ignores search results whose email is merely similar', function () {
    // A partial search can return "buyer@example.com.au" for "buyer@example.com".
    // Treating that as a match would invoice a different company.
    morningClientFakes([
        '*/clients/search' => Http::response(['items' => [
            ['id' => 'cli_x', 'emails' => ['buyer@example.com.au']],
            ['id' => 'cli_y', 'emails' => ['notbuyer@example.com']],
        ]], 200),
        '*/clients' => Http::response(['id' => 'cli_new'], 200),
    ]);

    $resolution = $this->sync->resolve($this->connection, $this->payload);

    expect($resolution->match)->toBe(MorningClientMatch::CREATED)
        ->and($resolution->clientId)->toBe('cli_new');
});

it('matches a record whose email differs only in case or spacing', function () {
    morningClientFakes([
        '*/clients/search' => Http::response(['items' => [
            ['id' => 'cli_1', 'emails' => [' Buyer@Example.COM '], 'phone' => '03-000'],
        ]], 200),
    ]);

    $resolution = $this->sync->resolve($this->connection, $this->payload);

    expect($resolution->match)->toBe(MorningClientMatch::MATCHED)
        ->and($resolution->clientId)->toBe('cli_1');
});

it('refuses to touch anything when several records share the email', function () {
    morningClientFakes([
        '*/clients/search' => Http::response(['items' => [
            ['id' => 'cli_1', 'emails' => ['buyer@example.com']],
            ['id' => 'cli_2', 'emails' => ['buyer@example.com']],
        ]], 200),
    ]);

    $resolution = $this->sync->resolve($this->connection, $this->payload);

    expect($resolution->match)->toBe(MorningClientMatch::AMBIGUOUS)
        ->and($resolution->clientId)->toBeNull()
        ->and($resolution->candidateCount)->toBe(2)
        ->and($resolution->needsReview())->toBeTrue();

    Http::assertNotSent(fn ($request) => $request->method() !== 'POST'
        || str_contains($request->url(), '/clients/cli_'));
});

it('fills a blank field on an existing record', function () {
    morningClientFakes([
        '*/clients/search' => Http::response(['items' => [
            ['id' => 'cli_1', 'name' => 'Buyer Ltd', 'emails' => ['buyer@example.com'], 'phone' => ''],
        ]], 200),
        '*/clients/cli_1' => Http::response(['id' => 'cli_1'], 200),
    ]);

    $resolution = $this->sync->resolve($this->connection, $this->payload);

    expect($resolution->match)->toBe(MorningClientMatch::ENRICHED)
        ->and($resolution->enrichedFields)->toBe(['phone']);

    Http::assertSent(fn ($request) => str_contains($request->url(), '/clients/cli_1')
        && $request->method() === 'PUT'
        && $request['phone'] === '050-1111111');
});

it('never overwrites a field the customer already filled in', function () {
    morningClientFakes([
        '*/clients/search' => Http::response(['items' => [
            ['id' => 'cli_1', 'name' => 'Buyer Ltd', 'emails' => ['buyer@example.com'], 'phone' => '03-9999999'],
        ]], 200),
    ]);

    $resolution = $this->sync->resolve($this->connection, $this->payload);

    expect($resolution->match)->toBe(MorningClientMatch::MATCHED)
        ->and($resolution->enrichedFields)->toBe([]);

    Http::assertNotSent(fn ($request) => $request->method() === 'PUT');
});

it('carries existing values through an update so a replacing endpoint cannot drop them', function () {
    morningClientFakes([
        '*/clients/search' => Http::response(['items' => [[
            'id' => 'cli_1',
            'name' => 'Buyer Ltd',
            'emails' => ['buyer@example.com', 'billing@example.com'],
            'phone' => '',
            'address' => 'Herzl 1',
        ]]], 200),
        '*/clients/cli_1' => Http::response(['id' => 'cli_1'], 200),
    ]);

    $this->sync->resolve($this->connection, $this->payload);

    Http::assertSent(function ($request) {
        if (!str_contains($request->url(), '/clients/cli_1')) {
            return false;
        }

        // The second address must survive: Morning's update semantics are
        // unproven, and the pessimistic reading is that arrays are replaced.
        return $request['emails'] === ['buyer@example.com', 'billing@example.com']
            && $request['address'] === 'Herzl 1'
            && $request['phone'] === '050-1111111';
    });
});

it('does not send the client name as an enrichment value', function () {
    morningClientFakes([
        '*/clients/search' => Http::response(['items' => [
            ['id' => 'cli_1', 'name' => 'Existing Name', 'emails' => ['buyer@example.com'], 'phone' => ''],
        ]], 200),
        '*/clients/cli_1' => Http::response(['id' => 'cli_1'], 200),
    ]);

    $resolution = $this->sync->resolve($this->connection, $this->payload);

    expect($resolution->enrichedFields)->not->toContain('name');

    Http::assertSent(fn ($request) => !str_contains($request->url(), '/clients/cli_1')
        || $request['name'] === 'Existing Name');
});

it('treats a matched record with no id as unusable rather than guessing', function () {
    morningClientFakes([
        '*/clients/search' => Http::response(['items' => [
            ['emails' => ['buyer@example.com']],
        ]], 200),
    ]);

    $resolution = $this->sync->resolve($this->connection, $this->payload);

    expect($resolution->match)->toBe(MorningClientMatch::MATCHED)
        ->and($resolution->clientId)->toBeNull();
});

it('falls back to inline details when a create returns no id', function () {
    morningClientFakes([
        '*/clients/search' => Http::response(['items' => []], 200),
        '*/clients' => Http::response(['ok' => true], 200),
    ]);

    $resolution = $this->sync->resolve($this->connection, $this->payload);

    expect($resolution->match)->toBe(MorningClientMatch::CREATED)
        ->and($resolution->clientId)->toBeNull();
});

it('refuses a payload with no usable email', function () {
    morningClientFakes(['*/clients/search' => Http::response(['items' => []], 200)]);

    expect(fn () => $this->sync->resolve($this->connection, ['name' => 'X', 'emails' => ['nope']]))
        ->toThrow(MorningValueException::class);
});

it('reads every email on a record, not just the first', function () {
    expect(MorningClientIdentity::matches(
        ['emails' => ['other@example.com', 'Buyer@Example.com']],
        'buyer@example.com',
    ))->toBeTrue();
});

it('tolerates a record whose emails field is a bare string', function () {
    expect(MorningClientIdentity::matches(['emails' => 'buyer@example.com'], 'buyer@example.com'))
        ->toBeTrue();
});

it('does not fold gmail dots or plus tags when comparing', function () {
    expect(MorningClientIdentity::matches(
        ['emails' => ['first.last@gmail.com']],
        'firstlast@gmail.com',
    ))->toBeFalse();
});
