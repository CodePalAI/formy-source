<?php

use App\Models\Mcp\Clients\McpClientIdentity;
use App\Models\Mcp\Clients\McpClientMetadataVersion;
use App\Models\Mcp\McpAccessToken;
use App\Models\Mcp\McpConsent;
use App\Models\Mcp\McpOAuthClient;
use App\Models\Mcp\McpOAuthPolicyState;
use App\Models\Mcp\McpRefreshFamily;
use App\Service\Mcp\Auth\McpClientRepository;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpCredentialReads;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpOAuthPolicyLifecycle;
use App\Service\Mcp\Clients\McpClientProfile;
use App\Service\Mcp\Clients\McpClientProfiles;
use App\Service\Mcp\Clients\McpClientRegistrationMode;
use App\Service\Mcp\Clients\McpProfileClientRegistration;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpReadRuntime;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

// One validation of a managed client with no workspace grants. Before the
// read-once pass it was 24 queries: policy state 5, clients 6, metadata 4,
// identities 2.
const READ_ONCE_EXPECTED_TABLES = [
    'mcp_client_identities' => 1,
    'mcp_client_metadata_versions' => 1,
    'mcp_connections' => 1,
    'mcp_consents' => 1,
    'mcp_oauth_access_tokens' => 1,
    'mcp_oauth_clients' => 1,
    'mcp_oauth_policy_state' => 1,
    'mcp_oauth_principals' => 1,
    'mcp_refresh_families' => 1,
    'two_factor_authentications' => 1,
    'users' => 1,
];

beforeEach(function () {
    McpReadRuntime::configure();
    app()->instance(McpClientProfiles::class, new McpClientProfiles([
        new McpClientProfile('read-once', 'web', ['https://client.example.com/callback'], dynamic: true),
    ]));
    McpOAuth::publishProfiles();
});

function readOnceFixture(): array
{
    [$user, $browser] = McpOAuth::login();
    $profile = app(McpClientProfiles::class)->get('read-once');
    $client = app(McpProfileClientRegistration::class)->register((object) [
        'client_name' => 'Synthetic read-once client',
        'redirect_uris' => $profile->redirectUris,
        'token_endpoint_auth_method' => $profile->tokenEndpointAuthMethod,
        'grant_types' => ['authorization_code', 'refresh_token'],
        'response_types' => ['code'],
    ], McpClientRegistrationMode::PreRegistered, 'read-once');
    $tokens = McpOAuth::tokens($client, $browser, ['account_grants' => ['context.read'], 'workspaces' => []], [
        'scope' => 'mcp:use context.read',
    ]);

    return ['user' => $user, 'client' => $client, 'context' => McpOAuth::context($tokens['access_token'])];
}

function readOnceRefusal(Closure $validate): array
{
    try {
        $validate();
    } catch (McpOAuthException $exception) {
        return [$exception->error, $exception->status];
    }

    return ['accepted', 0];
}

function readOnceQueries(Closure $run): array
{
    $tables = [];
    DB::listen(function (QueryExecuted $query) use (&$tables): void {
        if (preg_match('/\bfrom\s+"?([a-z_]+)"?/i', $query->sql, $match) === 1) {
            $tables[$match[1]] = ($tables[$match[1]] ?? 0) + 1;
        }
    });
    $run();
    ksort($tables);

    return $tables;
}

function readOnceIdentity(McpCredentialContext $context): McpClientIdentity
{
    return McpClientIdentity::query()->where('current_client_id', $context->identifiers()['client_id'])->firstOrFail();
}

dataset('refusals', [
    'kill switch' => [fn (McpCredentialContext $context) => app(McpOAuthPolicyLifecycle::class)->quiesce(), ['temporarily_unavailable', 503], 'temporarily_unavailable'],
    'policy profile fingerprints' => [fn () => McpOAuthPolicyState::query()->update(['profile_fingerprints' => json_encode(['read-once' => str_repeat('0', 64)])]), ['temporarily_unavailable', 503], 'temporarily_unavailable'],
    'policy version' => [fn () => McpOAuthPolicyState::query()->update(['policy_version' => 2]), ['temporarily_unavailable', 503], 'temporarily_unavailable'],
    'revoked client' => [fn (McpCredentialContext $context) => McpOAuthClient::query()->whereKey($context->identifiers()['client_id'])->update(['revoked' => true]), ['invalid_token', 401], null],
    'foreign provider client' => [fn (McpCredentialContext $context) => McpOAuthClient::query()->whereKey($context->identifiers()['client_id'])->update(['provider' => 'users']), ['invalid_token', 401], null],
    'identity not active' => [fn (McpCredentialContext $context) => readOnceIdentity($context)->forceFill(['state' => 'retired'])->save(), ['invalid_token', 401], null],
    'identity version rotated' => [fn (McpCredentialContext $context) => readOnceIdentity($context)->forceFill(['version' => readOnceIdentity($context)->version + 1])->save(), ['invalid_token', 401], null],
    'consent policy version' => [fn () => McpConsent::query()->update(['policy_version' => 2]), ['invalid_token', 401], 'live'],
    'consent expired' => [fn () => McpConsent::query()->update(['expires_at' => now()->subSecond()]), ['invalid_token', 401], 'live'],
    'token revoked' => [fn (McpCredentialContext $context) => McpAccessToken::query()->whereKey($context->tokenId)->update(['revoked' => true]), ['invalid_token', 401], 'live'],
    'family revoked' => [fn (McpCredentialContext $context) => McpRefreshFamily::query()->whereKey($context->familyId)->update(['revoked_at' => now()]), ['invalid_token', 401], 'live'],
]);

it('keeps the error and status of each refusal and of findActive', function (Closure $mutate, array $expected, ?string $findActive) {
    $fixture = readOnceFixture();
    $context = $fixture['context'];
    $validator = app(McpCredentialValidator::class);
    expect(readOnceRefusal(fn () => $validator->revalidate($context)))->toBe(['accepted', 0]);
    $mutate($context);
    expect(readOnceRefusal(fn () => $validator->revalidate($context)))->toBe($expected);
    $clientId = $context->identifiers()['client_id'];
    $found = readOnceRefusal(function () use ($clientId, &$client): void {
        $client = app(McpClientRepository::class)->findActive($clientId);
    });
    match ($findActive) {
        'temporarily_unavailable' => expect($found)->toBe(['temporarily_unavailable', 503]),
        null => expect($found)->toBe(['accepted', 0])->and($client)->toBeNull(),
        'live' => expect($found)->toBe(['accepted', 0])->and($client?->id)->toBe($clientId),
    };
})->with('refusals');

it('refuses the second validation in one request after a committed mutation', function (Closure $mutate, array $expected) {
    $fixture = readOnceFixture();
    $validator = app(McpCredentialValidator::class);
    $first = $validator->revalidate($fixture['context']);
    expect($first->identifiers())->toBe($fixture['context']->identifiers());
    $mutate($fixture['context']);
    expect(readOnceRefusal(fn () => $validator->revalidate($first)))->toBe($expected);
})->with([
    'kill switch' => [fn () => app(McpOAuthPolicyLifecycle::class)->quiesce(), ['temporarily_unavailable', 503]],
    'client deactivation' => [fn (McpCredentialContext $context) => McpOAuthClient::query()->whereKey($context->identifiers()['client_id'])->update(['revoked' => true]), ['invalid_token', 401]],
    'metadata rotation' => [fn (McpCredentialContext $context) => readOnceIdentity($context)->forceFill(['version' => readOnceIdentity($context)->version + 1])->save(), ['invalid_token', 401]],
    'token revoke' => [fn (McpCredentialContext $context) => McpAccessToken::query()->whereKey($context->tokenId)->update(['revoked' => true]), ['invalid_token', 401]],
]);

it('reads every row live when findActive runs twice outside a validation', function () {
    $clientId = readOnceFixture()['context']->identifiers()['client_id'];
    $repository = app(McpClientRepository::class);
    $once = readOnceQueries(fn () => $repository->findActive($clientId));
    $twice = readOnceQueries(function () use ($repository, $clientId): void {
        $repository->findActive($clientId);
        $repository->findActive($clientId);
    });
    expect($twice)->toBe(array_map(fn (int $count): int => $count * 2, $once))
        ->and($once['mcp_oauth_policy_state'])->toBeGreaterThanOrEqual(1)
        ->and($once['mcp_oauth_clients'])->toBeGreaterThanOrEqual(1);
});

it('reads each credential row once per validation', function () {
    $context = readOnceFixture()['context'];
    $tables = readOnceQueries(fn () => app(McpCredentialValidator::class)->revalidate($context));
    expect($tables)->toBe(READ_ONCE_EXPECTED_TABLES);
    $twice = readOnceQueries(function () use ($context): void {
        app(McpCredentialValidator::class)->revalidate($context);
        app(McpCredentialValidator::class)->revalidate($context);
    });
    expect($twice)->toBe(array_map(fn (int $count): int => $count * 2, READ_ONCE_EXPECTED_TABLES));
});

it('reads a legacy client, which has no metadata or identity, once per validation as well', function () {
    [, $browser] = McpOAuth::login();
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser, ['account_grants' => ['context.read'], 'workspaces' => []], [
        'scope' => 'mcp:use context.read',
    ]);
    $context = McpOAuth::context($tokens['access_token']);
    $tables = readOnceQueries(fn () => app(McpCredentialValidator::class)->revalidate($context));

    expect(array_intersect_key($tables, array_flip(['mcp_client_identities', 'mcp_client_metadata_versions', 'mcp_oauth_clients', 'mcp_oauth_policy_state'])))
        ->toBe(['mcp_client_metadata_versions' => 1, 'mcp_oauth_clients' => 1, 'mcp_oauth_policy_state' => 1]);
});

it('refuses a row that is not the one the callee would have loaded', function () {
    $context = readOnceFixture()['context'];
    $clientId = $context->identifiers()['client_id'];
    $client = McpOAuthClient::query()->findOrFail($clientId);
    $other = (string) Str::uuid();

    $reads = new McpCredentialReads();
    $reads->client($clientId, fn () => $client);
    expect(fn () => app(McpClientRepository::class)->findActive($other, $reads))->toThrow(LogicException::class);

    $reads = new McpCredentialReads();
    expect(fn () => $reads->client($other, fn () => $client))->toThrow(LogicException::class);

    $reads = new McpCredentialReads();
    expect(fn () => $reads->policy(fn () => (new McpOAuthPolicyState())->forceFill(['id' => 'other'])))->toThrow(LogicException::class);

    $reads = new McpCredentialReads();
    expect(fn () => $reads->metadata($clientId, fn () => null))->toThrow(LogicException::class, 'only after its client');

    $reads = new McpCredentialReads();
    $reads->client($clientId, fn () => $client);
    $version = McpClientMetadataVersion::query()->findOrFail($clientId);
    expect(fn () => $reads->metadata($clientId, fn () => (clone $version)->forceFill(['client_id' => $other])))->toThrow(LogicException::class);

    $identity = readOnceIdentity($context);
    $reads = new McpCredentialReads();
    $reads->identity($identity->getKey(), fn () => $identity);
    expect(fn () => $reads->identity(str_repeat('0', 64), fn () => $identity))->toThrow(LogicException::class);
});

it('keeps the reads on the stack: never serialised, copied, stored or built outside validateRecords', function () {
    $reads = new McpCredentialReads();
    expect(fn () => serialize($reads))->toThrow(LogicException::class)
        ->and(fn () => clone $reads)->toThrow(LogicException::class);

    $files = collect(File::allFiles(app_path()))->filter(fn ($file) => $file->getExtension() === 'php');
    $creators = $files->filter(fn ($file) => str_contains($file->getContents(), 'new McpCredentialReads'))
        ->map(fn ($file) => $file->getRelativePathname())->values()->all();
    expect($creators)->toBe(['Service/Mcp/Auth/McpCredentialValidator.php'])
        ->and(substr_count(File::get(app_path('Service/Mcp/Auth/McpCredentialValidator.php')), 'new McpCredentialReads'))->toBe(1);
    $validator = File::get(app_path('Service/Mcp/Auth/McpCredentialValidator.php'));
    preg_match('/function validateRecords\(.*?\n    }\n/s', $validator, $body);
    expect($body[0] ?? '')->toContain('$reads = new McpCredentialReads();');

    foreach ($files as $file) {
        $class = 'App\\'.str_replace(['/', '.php'], ['\\', ''], $file->getRelativePathname());
        if (! class_exists($class) && ! trait_exists($class)) {
            continue;
        }
        foreach ((new ReflectionClass($class))->getProperties() as $property) {
            expect((string) $property->getType())->not->toContain('McpCredentialReads', "{$class}::\${$property->getName()}");
        }
    }
    foreach ((new ReflectionClass(McpCredentialReads::class))->getProperties() as $property) {
        expect($property->isStatic())->toBeFalse();
    }
});
