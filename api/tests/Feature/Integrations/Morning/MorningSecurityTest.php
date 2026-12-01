<?php

use App\Models\Morning\MorningConnection;
use App\Service\Morning\MorningEnvironment;
use App\Service\Morning\MorningTokenProvider;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * The boundaries that must hold even when everything else is wrong.
 *
 * Encryption at rest and admin-only policies are covered elsewhere. What is
 * proven here is the set of guarantees that only break under conditions nobody
 * reproduces by hand: a rotated key still serving the old token, a production
 * credential reaching a sandbox host, or a secret arriving in a log aggregator
 * that a dozen people can read.
 */
beforeEach(function () {
    config(['morning.enabled' => true]);
    cache()->flush();

    $this->user = test()->actingAsTierUser('enterprise');
    $this->workspace = test()->createUserWorkspace($this->user);
});

function morningSecurityConnection(string $environment = 'production', array $attributes = []): MorningConnection
{
    return MorningConnection::factory()->verified()->create(array_merge([
        'workspace_id' => test()->workspace->id,
        'environment' => $environment,
        'api_key_id' => 'key-abcdef123456',
        // Obviously fake and low-entropy on purpose. A random-looking literal
        // here trips gitleaks' `generic-api-key` heuristic in the public
        // source-archive scan, which fails the production deploy. The value
        // still has to be distinctive, because the leak assertions below
        // search serialized output for it.
        'api_key_secret' => 'secret-not-a-real-credential',
    ], $attributes));
}

// --- environment isolation -----------------------------------------------

it('never sends a production credential to a sandbox host', function () {
    Http::fake(['*' => Http::response(morningTokenBody('tok'), 200)]);

    app(MorningTokenProvider::class)->token(morningSecurityConnection('production'));

    $hosts = collect(Http::recorded())->map(fn ($pair) => parse_url($pair[0]->url(), PHP_URL_HOST));

    // A sandbox document is not a document. Issuing one against production
    // credentials — or the reverse — is silent, and the customer only finds out
    // when their accountant cannot locate an invoice.
    expect($hosts)->not->toBeEmpty();
    expect($hosts->every(fn ($host) => !str_contains($host, 'sandbox')))->toBeTrue();
});

it('never sends a sandbox credential to a production host', function () {
    Http::fake(['*' => Http::response(morningTokenBody('tok'), 200)]);

    app(MorningTokenProvider::class)->token(morningSecurityConnection('sandbox'));

    $hosts = collect(Http::recorded())->map(fn ($pair) => parse_url($pair[0]->url(), PHP_URL_HOST));

    expect($hosts)->not->toBeEmpty();
    expect($hosts->every(fn ($host) => str_contains($host, 'sandbox')))->toBeTrue();
});

it('refuses to build an environment the deployment does not define', function () {
    // Reached only if a connection row is edited directly. Failing loudly beats
    // falling back to a default, because the default would be production.
    expect(fn () => MorningEnvironment::named('staging'))
        ->toThrow(App\Service\Morning\MorningApiException::class);
});

it('keeps every provider host out of user control', function () {
    $urls = collect(config('morning.environments'))
        ->flatMap(fn ($env) => [$env['token_url'], $env['base_url']])
        ->push(config('morning.currency_url'));

    // A customer-supplied host would turn a credentialed server-side client
    // into an SSRF primitive pointed at whatever they like. Morning serves its
    // IdP from a different apex than its resource API, so both are pinned
    // rather than one suffix being assumed to cover everything.
    $allowed = ['greeninvoice.co.il', 'morning.co', 'morning.dev'];

    foreach ($urls as $url) {
        expect($url)->toStartWith('https://');

        $host = parse_url($url, PHP_URL_HOST);

        expect(collect($allowed)->contains(fn ($apex) => str_ends_with($host, '.' . $apex)))
            ->toBeTrue("Unexpected provider host: {$host}");
    }
});

// --- token cache ---------------------------------------------------------

it('stops serving the old token once the credential version moves', function () {
    $connection = morningSecurityConnection();

    $tokens = ['first', 'second'];
    Http::fake(['*/oauth/token' => function () use (&$tokens) {
        return Http::response(morningTokenBody(array_shift($tokens)), 200);
    }]);

    $provider = app(MorningTokenProvider::class);

    expect($provider->token($connection))->toBe('first');

    $connection->forceFill(['api_key_id' => 'key-new', 'api_key_secret' => 'secret-new', 'credential_version' => 2])->save();

    // Keyed by credential version rather than cleared on write: a token minted
    // for a replaced key would otherwise keep working until its TTL expired.
    expect($provider->token($connection->fresh()))->toBe('second');
});

it('does not let one workspace ride another workspace token', function () {
    $mine = morningSecurityConnection();

    $otherWorkspace = test()->createUserWorkspace(test()->createUser());
    $theirs = MorningConnection::factory()->verified()->create([
        'workspace_id' => $otherWorkspace->id,
        'environment' => 'production',
    ]);

    $tokens = ['mine', 'theirs'];
    Http::fake(['*/oauth/token' => function () use (&$tokens) {
        return Http::response(morningTokenBody(array_shift($tokens)), 200);
    }]);

    $provider = app(MorningTokenProvider::class);

    expect($provider->token($mine))->toBe('mine');
    expect($provider->token($theirs))->toBe('theirs');
});

it('caches a token for less time than the provider honours it', function () {
    // A cache that outlives the token turns every request into a 401 the caller
    // has to recover from; the margin is what keeps that path cold.
    expect((int) config('morning.token_ttl_seconds'))->toBeLessThan(3600);
});

it('never writes a bearer token to the database', function () {
    $connection = morningSecurityConnection();
    Http::fake(['*/oauth/token' => Http::response(morningTokenBody('bearer-secret'), 200)]);

    app(MorningTokenProvider::class)->token($connection);

    $row = json_encode(
        DB::table('morning_connections')->where('id', $connection->id)->first(),
    );

    expect($row)->not->toContain('bearer-secret');
});

// --- redaction -----------------------------------------------------------

it('keeps credentials out of the log pipeline when the provider rejects them', function () {
    $connection = morningSecurityConnection('production', [
        'api_key_id' => 'key-loud-identifier',
        'api_key_secret' => 'secret-loud-identifier',
    ]);

    $written = [];
    Log::listen(function ($message) use (&$written) {
        $written[] = $message->message . ' ' . json_encode($message->context);
    });

    Http::fake(['*/oauth/token' => Http::response(['error' => 'invalid_client', 'error_description' => 'bad key'], 401)]);

    try {
        app(MorningTokenProvider::class)->token($connection);
    } catch (Throwable) {
        // The failure is the point; the logging it produced is what is asserted.
    }

    expect($written)->not->toBeEmpty();

    // An auth failure is exactly when someone is tempted to log "the key we
    // sent", and exactly when those logs get shared with support.
    foreach ($written as $line) {
        expect($line)->not->toContain('key-loud-identifier');
        expect($line)->not->toContain('secret-loud-identifier');
    }
});

it('logs a path rather than a URL carrying query parameters', function () {
    $connection = morningSecurityConnection();

    $written = [];
    Log::listen(function ($message) use (&$written) {
        $written[] = json_encode($message->context);
    });

    Http::fake([
        '*/oauth/token' => Http::response(morningTokenBody('tok'), 200),
        '*' => Http::response(['errorMessage' => 'nope'], 422),
    ]);

    try {
        app(App\Service\Morning\MorningClient::class)
            ->get($connection, '/clients/search', ['email' => 'buyer@example.com']);
    } catch (Throwable) {
        // Same as above: the log line is the subject under test.
    }

    // Client emails travel in query strings. Logging a full URL puts customer
    // identities in the aggregator without anyone deciding to.
    foreach ($written as $line) {
        expect($line)->not->toContain('buyer@example.com');
    }
});

it('hides the secret from every serialization of a connection', function () {
    $connection = morningSecurityConnection();

    // Belt and braces alongside the model-level test: a resource added later
    // that forgets `makeHidden` would be caught here.
    $serialized = json_encode([$connection->toArray(), $connection->fresh()->toArray()]);

    expect($serialized)->not->toContain('secret-not-a-real-credential');
    expect($serialized)->not->toContain('key-abcdef123456');
});

// --- cross-workspace access ----------------------------------------------

it('refuses to issue through a connection that belongs to someone else', function () {
    // Configuration-time validation already rejects a foreign connection id.
    // This is the same check at write time, which is what still holds if a row
    // is edited directly or a workspace is restructured after saving.
    Http::fake(['*' => Http::response([], 200)]);

    $form = test()->createForm($this->user, $this->workspace);
    $foreign = MorningConnection::factory()->verified()->create();

    $integration = App\Models\Integration\FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'morning',
        'status' => App\Models\Integration\FormIntegration::STATUS_ACTIVE,
        'logic' => [],
        'data' => ['connection_id' => $foreign->id],
    ]);

    $submission = $form->submissions()->create([
        'data' => [],
        'status' => App\Models\Forms\FormSubmission::STATUS_COMPLETED,
    ]);

    $issuance = App\Models\Morning\MorningDocumentIssuance::create([
        'form_integration_id' => $integration->id,
        'form_submission_id' => $submission->id,
        'workspace_id' => $this->workspace->id,
    ]);

    app()->call([new App\Jobs\Morning\IssueMorningDocumentJob($issuance->id), 'handle']);

    expect($issuance->fresh()->state)
        ->toBe(App\Models\Morning\MorningDocumentIssuance::STATE_FAILED_SAFE);

    // Not one request left the process: no token was minted with a stranger's
    // key, and no document was created in their name.
    expect(Http::recorded())->toBeEmpty();
});
