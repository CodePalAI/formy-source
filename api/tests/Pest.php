<?php

/*
|--------------------------------------------------------------------------
| Test Case
|--------------------------------------------------------------------------
|
| The closure you provide to your test functions is always bound to a specific PHPUnit test
| case class. By default, that class is "PHPUnit\Framework\TestCase". Of course, you may
| need to change it using the "uses()" function to bind a different classes or traits.
|
*/

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;

uses(\Tests\TestCase::class)->in('Feature');

/*
|--------------------------------------------------------------------------
| Expectations
|--------------------------------------------------------------------------
|
| When you're writing tests, you often need to check that values meet certain conditions. The
| "expect()" function gives you access to a set of "expectations" methods that you can use
| to assert different things. Of course, you may extend the Expectation API at any time.
|
*/

expect()->extend('toBeOne', function () {
    return $this->toBe(1);
});

/*
|--------------------------------------------------------------------------
| Functions
|--------------------------------------------------------------------------
|
| While Pest is very powerful out-of-the-box, you may have some testing code specific to your
| project that you don't want to repeat in every file. Here you can also expose helpers as
| global functions to help you to reduce the number of lines of code in your test files.
|
*/

function createUserWorkspace(User $user): Workspace
{
    return test()->createUserWorkspace($user);
}

function createForm(User $user, Workspace $workspace, array $data = []): Form
{
    return test()->createForm($user, $workspace, $data);
}

function formDefinitionWriteData(Form $observed): array
{
    // An explicit observed snapshot, never a hidden refresh or a request override.
    return [...$observed->toArray(), 'expected_revision' => \App\Service\Forms\FormRevision::parse($observed->definition_revision)];
}

/*
| Morning provider fixtures.
|
| These mirror the shapes Morning's published API actually returns, and exist
| so that a test can never again pass against a body the provider does not
| send. The integration's first version was faked against invented shapes —
| a `token` key that is really `accessToken`, a base-keyed rate map that is
| really a list — and every one of those fakes agreed with the code while
| disagreeing with the provider.
*/

/**
 * `POST /idp/v1/oauth/token` — OAuth 2.0 client credentials.
 *
 * @return array<string, mixed>
 */
function morningTokenBody(string $token = 'token-abc', ?int $expiresAt = null): array
{
    return [
        'accessToken' => $token,
        'tokenType' => 'Bearer',
        'expiresAt' => $expiresAt ?? (time() + 3600),
    ];
}

/**
 * The currency feed: one record per supported currency, not a rate map.
 *
 * @param list<string> $codes
 * @return list<array<string, mixed>>
 */
function morningCurrencyBody(array $codes = ['USD', 'EUR']): array
{
    return array_map(static fn (string $code) => [
        'base' => 'ILS',
        'code' => $code,
        'symbol' => $code,
        'updatedAt' => now()->toIso8601String(),
        'rates' => ['spot' => ['rate' => 1], 'closing' => ['rate' => 1]],
    ], array_merge(['ILS'], $codes));
}

/**
 * `GET /documents/info` — the business's fiscal defaults, which is the closest
 * thing the API offers to a business profile.
 *
 * @return array<string, mixed>
 */
function morningDocumentInfoBody(array $overrides = []): array
{
    return array_merge([
        'type' => 305,
        'number' => 50041,
        'used' => true,
        'vatRate' => 0.18,
        'exemption' => false,
        'vatTypes' => [0, 1, 2],
        'hasTaxAuthorityConfirmation' => false,
        'settings' => [
            'documentCurrency' => 'ILS',
            'documentLang' => 'he',
            'taxAuthorityConnected' => true,
        ],
    ], $overrides);
}

/*
|--------------------------------------------------------------------------
| Morning Partners API fixtures (connecting by approval)
|--------------------------------------------------------------------------
|
| Fake partner codes only. They have the real code's shape — Base64 of
| `id:secret` — because the callback signature is keyed with that exact
| string, and a test that used a different shape would prove nothing.
*/

function morningPartnerCode(string $environment = 'sandbox'): string
{
    return base64_encode("fake-{$environment}-partner-id:fake-{$environment}-partner-secret");
}

/**
 * Both partner codes configured, customers still switched off, and a public
 * HTTPS callback base — the state production is in during the sandbox test.
 */
function morningPartnerConfigure(array $overrides = []): void
{
    config(array_merge([
        'morning.enabled' => true,
        'morning.partner.auth_codes.sandbox' => morningPartnerCode('sandbox'),
        'morning.partner.auth_codes.production' => morningPartnerCode('production'),
        'morning.partner.customers_enabled' => false,
        'morning.partner.sandbox_user_ids' => [],
        'morning.partner.callback_base_url' => 'https://formy.test/api',
    ], $overrides));
}

/**
 * The observed approval callback body:
 * `{bid, email, id, key: {creationDate, description, id, lastUpdateDate, name, secret}}`.
 *
 * @return array<string, mixed>
 */
function morningPartnerCallbackPayload(array $overrides = []): array
{
    return array_replace_recursive([
        'bid' => 'business-123',
        'id' => 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4',
        'email' => 'owner@example.com',
        'key' => [
            'creationDate' => '2026-10-13T06:00:00.000Z',
            'description' => 'Formy',
            'id' => 'partner-key-id-1234',
            'lastUpdateDate' => '2026-10-13T06:00:00.000Z',
            'name' => 'Formy',
            'secret' => 'partner-key-secret-value',
        ],
    ], $overrides);
}

/**
 * `X-Data-Signature`: HMAC-SHA256 of the raw body, keyed with the partner code
 * string exactly as delivered, Base64-encoded (pinned by the live sandbox test).
 */
function morningPartnerSign(string $rawBody, string $environment = 'sandbox'): string
{
    return base64_encode(hash_hmac('sha256', $rawBody, morningPartnerCode($environment), true));
}
