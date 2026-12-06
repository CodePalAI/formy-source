<?php

use App\Integrations\Handlers\MorningIntegration;
use App\Models\Morning\MorningConnection;
use App\Service\Morning\Config\MorningFieldMapping;
use App\Service\Morning\Config\MorningIntegrationSettings;
use App\Service\Morning\MorningConfigurationValidator;
use App\Service\Morning\MorningCurrencyService;
use App\Service\Morning\MorningPayloadBuilder;
use App\Service\Morning\MorningValueException;
use Illuminate\Support\Facades\Http;

/**
 * Turning a submission into a document body.
 *
 * These are the tests that stand between a mis-mapped field and a permanent,
 * wrong invoice in a customer's books.
 */
beforeEach(function () {
    config(['morning.enabled' => true]);

    cache()->flush();

    Http::fake([
        'cache.greeninvoice.co.il/*' => Http::response(morningCurrencyBody(['USD', 'EUR']), 200),
    ]);

    $this->builder = new MorningPayloadBuilder(new MorningCurrencyService());
});

function morningSettings(array $overrides = []): MorningIntegrationSettings
{
    return MorningIntegrationSettings::fromArray(array_replace_recursive([
        'connection_id' => 1,
        'document_type' => 305,
        'language' => 'he',
        'currency' => 'ILS',
        'currency_source' => 'fixed',
        'rate_strategy' => 'provider',
        'vat_type' => 0,
        'price_includes_vat' => false,
        'client' => [
            'email' => ['source' => 'field', 'field_id' => 'f-email'],
            'name' => ['source' => 'field', 'field_id' => 'f-name'],
        ],
        'income' => [
            'description' => ['source' => 'fixed', 'value' => 'Consulting'],
            'quantity' => ['source' => 'fixed', 'value' => '1'],
            'unit_price' => ['source' => 'field', 'field_id' => 'f-price'],
        ],
        'send_email' => false,
    ], $overrides));
}

function morningSubmission(array $overrides = []): array
{
    return array_merge([
        'f-email' => 'Buyer@Example.COM',
        'f-name' => 'Buyer Ltd',
        'f-price' => '199.90',
    ], $overrides);
}

it('builds a shekel document with no exchange rate', function () {
    $payload = $this->builder->build(morningSettings(), morningSubmission(), 'Formy-1-2');

    expect($payload->body['type'])->toBe(305)
        ->and($payload->body['currency'])->toBe('ILS')
        ->and($payload->body)->not->toHaveKey('rate')
        ->and($payload->body['income'][0]['price'])->toBe('199.90')
        ->and($payload->body['income'][0]['quantity'])->toBe('1.00')
        ->and($payload->clientEmail)->toBe('buyer@example.com')
        ->and($payload->body['remarks'])->toContain('Formy-1-2');
});

it('normalizes the client email but does not fold gmail dots or plus tags', function () {
    $payload = $this->builder->build(
        morningSettings(),
        morningSubmission(['f-email' => '  First.Last+tag@Gmail.com ']),
        'Formy-1-2',
    );

    expect($payload->clientEmail)->toBe('first.last+tag@gmail.com');
});

it('refuses a submission with no email', function () {
    expect(fn () => $this->builder->build(morningSettings(), morningSubmission(['f-email' => '']), 'r'))
        ->toThrow(MorningValueException::class);
});

it('refuses a malformed email rather than inventing a client', function () {
    expect(fn () => $this->builder->build(morningSettings(), morningSubmission(['f-email' => 'not-an-email']), 'r'))
        ->toThrow(MorningValueException::class);
});

it('falls back to the email as client name when the name field is blank', function () {
    $payload = $this->builder->build(morningSettings(), morningSubmission(['f-name' => '']), 'r');

    expect($payload->body['client']['name'])->toBe('buyer@example.com');
});

it('refuses a missing unit price', function () {
    expect(fn () => $this->builder->build(morningSettings(), morningSubmission(['f-price' => null]), 'r'))
        ->toThrow(MorningValueException::class);
});

it('refuses a negative unit price because a credit is a different document', function () {
    expect(fn () => $this->builder->build(morningSettings(), morningSubmission(['f-price' => '-5']), 'r'))
        ->toThrow(MorningValueException::class);
});

it('allows a zero unit price', function () {
    $payload = $this->builder->build(morningSettings(), morningSubmission(['f-price' => '0']), 'r');

    expect($payload->body['income'][0]['price'])->toBe('0.00');
});

it('refuses a quantity above the configured cap', function () {
    config(['morning.line_limits.max_quantity' => '10']);

    $settings = morningSettings(['income' => ['quantity' => ['source' => 'fixed', 'value' => '11']]]);

    expect(fn () => $this->builder->build($settings, morningSubmission(), 'r'))
        ->toThrow(MorningValueException::class);
});

it('refuses an ambiguous decimal comma rather than guessing the separator', function () {
    // "1,5" is 1.5 in Hebrew/European input and 15 in English. There is no
    // safe reading, and on an invoice the wrong one is a tenfold error.
    expect(fn () => $this->builder->build(morningSettings(), morningSubmission(['f-price' => '1,5']), 'r'))
        ->toThrow(MorningValueException::class);
});

it('accepts an unambiguous thousands separator', function () {
    $payload = $this->builder->build(morningSettings(), morningSubmission(['f-price' => '1,299.00']), 'r');

    expect($payload->body['income'][0]['price'])->toBe('1299.00');
});

it('refuses a multi-value answer on a document line', function () {
    expect(fn () => $this->builder->build(morningSettings(), morningSubmission(['f-name' => ['a', 'b']]), 'r'))
        ->toThrow(MorningValueException::class);
});

it('requires a rate for a foreign currency when the strategy is fixed but the value is blank', function () {
    $settings = morningSettings([
        'currency' => 'USD',
        'rate_strategy' => 'fixed',
        'rate_value' => null,
    ]);

    expect(fn () => $this->builder->build($settings, morningSubmission(), 'r'))
        ->toThrow(MorningValueException::class);
});

it('sends a fixed rate at six decimal places', function () {
    $settings = morningSettings([
        'currency' => 'USD',
        'rate_strategy' => 'fixed',
        'rate_value' => '3.7412',
    ]);

    $payload = $this->builder->build($settings, morningSubmission(), 'r');

    // The rate lives on the income row: it converts *that row's* currency.
    expect($payload->body['income'][0]['currencyRate'])->toBe('3.741200')
        ->and($payload->body)->not->toHaveKey('rate')
        ->and($payload->body['currency'])->toBe('USD');
});

it('omits the rate when the provider is asked to supply it', function () {
    $settings = morningSettings(['currency' => 'USD', 'rate_strategy' => 'provider']);

    $payload = $this->builder->build($settings, morningSubmission(), 'r');

    expect($payload->body)->not->toHaveKey('rate');
});

it('reads the rate from a mapped submission field', function () {
    $settings = morningSettings([
        'currency' => 'EUR',
        'rate_strategy' => 'field',
        'rate_field_id' => 'f-rate',
    ]);

    $payload = $this->builder->build($settings, morningSubmission(['f-rate' => '4.05']), 'r');

    expect($payload->body['income'][0]['currencyRate'])->toBe('4.050000');
});

it('refuses an out-of-range rate that is more likely a typo than a quote', function () {
    $settings = morningSettings([
        'currency' => 'USD',
        'rate_strategy' => 'fixed',
        'rate_value' => '99999999',
    ]);

    expect(fn () => $this->builder->build($settings, morningSubmission(), 'r'))
        ->toThrow(MorningValueException::class);
});

it('refuses an unsupported currency', function () {
    $settings = morningSettings(['currency' => 'XYZ']);

    expect(fn () => $this->builder->build($settings, morningSubmission(), 'r'))
        ->toThrow(MorningValueException::class);
});

it('refuses to build when the currency list cannot be verified', function () {
    // Point at a host the beforeEach fake does not cover: Http::fake() appends
    // stubs, so a second fake for the same URL would never win.
    cache()->flush();
    config(['morning.currency_url' => 'https://currency.example.invalid/latest']);
    Http::fake(['currency.example.invalid/*' => Http::response('', 500)]);

    $settings = morningSettings(['currency' => 'USD']);

    expect(fn () => $this->builder->build($settings, morningSubmission(), 'r'))
        ->toThrow(MorningValueException::class);
});

it('resolves the currency from a mapped field', function () {
    $settings = morningSettings([
        'currency_source' => 'field',
        'currency_field_id' => 'f-currency',
        'rate_strategy' => 'fixed',
        'rate_value' => '3.7',
    ]);

    $payload = $this->builder->build($settings, morningSubmission(['f-currency' => 'usd']), 'r');

    expect($payload->body['currency'])->toBe('USD')
        ->and($payload->body['income'][0]['currencyRate'])->toBe('3.700000');
});

it('adds only enrichment fields that the submission actually answered', function () {
    $settings = morningSettings([
        'client' => [
            'enrichment' => [
                'phone' => ['source' => 'field', 'field_id' => 'f-phone'],
                'city' => ['source' => 'field', 'field_id' => 'f-city'],
            ],
        ],
    ]);

    $payload = $this->builder->build($settings, morningSubmission(['f-phone' => '050-1111111']), 'r');

    expect($payload->body['client']['phone'])->toBe('050-1111111')
        ->and($payload->body['client'])->not->toHaveKey('city');
});

it('carries the recipient only when the document should be emailed', function () {
    $off = $this->builder->build(morningSettings(), morningSubmission(), 'r');
    $on = $this->builder->build(morningSettings(['send_email' => true]), morningSubmission(), 'r');

    // Morning has no "email this" flag: it mails the addresses on the request.
    // Suppressing delivery therefore means omitting the address from the
    // document — while still carrying it for client resolution, which needs
    // it either way.
    expect($off->body['client'])->not->toHaveKey('emails')
        ->and($off->clientLookup['emails'])->toBe(['buyer@example.com'])
        ->and($off->clientLookup['send'])->toBeFalse()
        ->and($on->body['client']['emails'])->toBe(['buyer@example.com'])
        ->and($on->clientLookup['send'])->toBeTrue()
        // `send` governs the client record, not the document.
        ->and($on->body['client'])->not->toHaveKey('send');
});

it('translates the document VAT type into the row VAT type', function () {
    // These are two different enumerations that share small integers, so
    // copying one onto the other silently mis-prices every row.
    $added = $this->builder->build(morningSettings(['vat_type' => 0]), morningSubmission(), 'r');
    $included = $this->builder->build(
        morningSettings(['vat_type' => 0, 'price_includes_vat' => true]),
        morningSubmission(),
        'r',
    );
    $exempt = $this->builder->build(
        morningSettings(['vat_type' => 1, 'price_includes_vat' => true]),
        morningSubmission(),
        'r',
    );

    expect($added->body['income'][0]['vatType'])->toBe(0)
        ->and($included->body['income'][0]['vatType'])->toBe(1)
        // An exempt document stays exempt regardless of the price setting.
        ->and($exempt->body['income'][0]['vatType'])->toBe(2)
        ->and($added->body['income'][0])->not->toHaveKey('priceIncludesVat');
});

it('appends the stable reference to admin remarks instead of replacing them', function () {
    $payload = $this->builder->build(morningSettings(['remarks' => 'Thanks!']), morningSubmission(), 'Formy-9-8');

    expect($payload->body['remarks'])->toBe("Thanks!\nFormy-9-8");
});

it('produces the same request hash for the same inputs regardless of key order', function () {
    $a = $this->builder->build(morningSettings(), morningSubmission(), 'r');
    $b = $this->builder->build(morningSettings(), array_reverse(morningSubmission(), true), 'r');

    expect($a->requestHash)->toBe($b->requestHash);
});

it('produces a different request hash when the money changes', function () {
    $a = $this->builder->build(morningSettings(), morningSubmission(), 'r');
    $b = $this->builder->build(morningSettings(), morningSubmission(['f-price' => '199.91']), 'r');

    expect($a->requestHash)->not->toBe($b->requestHash);
});

it('keeps customer contact details out of the redacted snapshot', function () {
    $payload = $this->builder->build(morningSettings(), morningSubmission(), 'Formy-1-2');

    $encoded = json_encode($payload->redacted());

    expect($encoded)->not->toContain('buyer@example.com')
        ->and($encoded)->not->toContain('Buyer Ltd')
        ->and($payload->redacted()['unit_price'])->toBe('199.90');
});

it('builds a stable reference from the integration and submission ids', function () {
    config(['morning.reference_prefix' => 'Formy']);

    expect(MorningPayloadBuilder::buildReference(12, 34))->toBe('Formy-12-34');
});

// --- settings and mapping -------------------------------------------------

it('reads field ids and never labels from a mapping', function () {
    $mapping = MorningFieldMapping::fromArray(['source' => 'field', 'field_id' => 'abc']);

    expect($mapping->isField())->toBeTrue()
        ->and($mapping->fieldIds())->toBe(['abc'])
        ->and($mapping->resolve(['abc' => ' hello ']))->toBe('hello');
});

it('treats an unanswered field as null rather than an empty string', function () {
    $mapping = MorningFieldMapping::fromArray(['source' => 'field', 'field_id' => 'abc']);

    expect($mapping->resolve([]))->toBeNull()
        ->and($mapping->resolve(['abc' => '   ']))->toBeNull();
});

it('collects every referenced field id for change detection', function () {
    $settings = morningSettings([
        'currency_source' => 'field',
        'currency_field_id' => 'f-currency',
        'rate_strategy' => 'field',
        'rate_field_id' => 'f-rate',
        'client' => ['enrichment' => ['phone' => ['source' => 'field', 'field_id' => 'f-phone']]],
    ]);

    expect($settings->referencedFieldIds())
        ->toContain('f-email', 'f-name', 'f-price', 'f-currency', 'f-rate', 'f-phone');
});

it('normalizes saved data into a stable shape', function () {
    $formatted = MorningIntegration::formatData([
        'status' => 'inactive',
        'integration_id' => 'morning',
        'logic' => [],
        'data' => [
            'connection_id' => '7',
            'document_type' => '305',
            'currency' => 'usd',
            'send_email' => '1',
            'client' => ['email' => ['source' => 'field', 'field_id' => 'f-email']],
            'income' => ['unit_price' => ['source' => 'field', 'field_id' => 'f-price']],
            'unexpected_key' => 'dropped',
        ],
    ]);

    expect($formatted['status'])->toBe('inactive')
        ->and($formatted['data']['connection_id'])->toBe(7)
        ->and($formatted['data']['document_type'])->toBe(305)
        ->and($formatted['data']['currency'])->toBe('USD')
        ->and($formatted['data']['send_email'])->toBeTrue()
        ->and($formatted['data'])->not->toHaveKey('unexpected_key');
});

it('defaults email delivery to off when the key is absent', function () {
    $formatted = MorningIntegration::formatData(['data' => []]);

    expect($formatted['data']['send_email'])->toBeFalse();
});

// --- configuration validation --------------------------------------------

it('blocks activation when the connection is missing', function () {
    $validator = new MorningConfigurationValidator();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $problems = $validator->problems($form, morningSettings(), null);

    expect(collect($problems)->pluck('code'))->toContain('connection_missing')
        ->and($validator->hasBlockingProblem($problems))->toBeTrue();
});

it('blocks activation when the connection belongs to another workspace', function () {
    $validator = new MorningConfigurationValidator();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $other = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $other->id]);

    $problems = $validator->problems($form, morningSettings(), $connection);

    expect(collect($problems)->pluck('code'))->toContain('connection_foreign');
});

it('blocks activation when a mapped field was deleted from the form', function () {
    $validator = new MorningConfigurationValidator();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);

    $problems = $validator->problems($form, morningSettings(), $connection);

    expect(collect($problems)->where('code', 'field_missing'))->not->toBeEmpty()
        ->and($validator->hasBlockingProblem($problems))->toBeTrue();
});

it('accepts a complete configuration built from real form fields', function () {
    $validator = new MorningConfigurationValidator();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);

    $emailField = collect($form->properties)->firstWhere('type', 'email');
    $numberField = collect($form->properties)->firstWhere('type', 'number');
    $textField = collect($form->properties)->firstWhere('type', 'text');

    $settings = morningSettings([
        'client' => [
            'email' => ['source' => 'field', 'field_id' => $emailField['id']],
            'name' => ['source' => 'field', 'field_id' => $textField['id']],
        ],
        'income' => [
            'unit_price' => ['source' => 'field', 'field_id' => $numberField['id']],
        ],
    ]);

    $problems = $validator->problems($form, $settings, $connection);

    expect($validator->hasBlockingProblem($problems))->toBeFalse();
});

it('blocks a price mapped to a field that cannot hold a number', function () {
    $validator = new MorningConfigurationValidator();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);

    $emailField = collect($form->properties)->firstWhere('type', 'email');
    $dateField = collect($form->properties)->firstWhere('type', 'date');

    $settings = morningSettings([
        'client' => ['email' => ['source' => 'field', 'field_id' => $emailField['id']], 'name' => null],
        'income' => ['unit_price' => ['source' => 'field', 'field_id' => $dateField['id']]],
    ]);

    $problems = $validator->problems($form, $settings, $connection);

    expect(collect($problems)->pluck('code'))->toContain('field_not_numeric');
});

it('blocks a mapping that points at a multi-value field', function () {
    $validator = new MorningConfigurationValidator();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);

    $filesField = collect($form->properties)->firstWhere('type', 'files');
    $emailField = collect($form->properties)->firstWhere('type', 'email');

    $settings = morningSettings([
        'client' => [
            'email' => ['source' => 'field', 'field_id' => $emailField['id']],
            'name' => ['source' => 'field', 'field_id' => $filesField['id']],
        ],
        'income' => ['unit_price' => ['source' => 'fixed', 'value' => '10']],
    ]);

    $problems = $validator->problems($form, $settings, $connection);

    expect(collect($problems)->pluck('code'))->toContain('field_multi_value');
});

it('warns rather than blocks when email delivery or production is selected', function () {
    $validator = new MorningConfigurationValidator();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $connection = MorningConnection::factory()->verified()->production()->create(['workspace_id' => $workspace->id]);

    $emailField = collect($form->properties)->firstWhere('type', 'email');
    $numberField = collect($form->properties)->firstWhere('type', 'number');

    $settings = morningSettings([
        'send_email' => true,
        'client' => ['email' => ['source' => 'field', 'field_id' => $emailField['id']], 'name' => null],
        'income' => ['unit_price' => ['source' => 'field', 'field_id' => $numberField['id']]],
    ]);

    $problems = $validator->problems($form, $settings, $connection);
    $codes = collect($problems)->pluck('code');

    expect($codes)->toContain('email_delivery_enabled')
        ->and($codes)->toContain('production_connection')
        ->and($validator->hasBlockingProblem($problems))->toBeFalse();
});

it('changes the preview fingerprint when the credential version changes', function () {
    $validator = new MorningConfigurationValidator();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);

    $before = $validator->previewFingerprint($form, morningSettings(), $connection);
    $connection->forceFill(['api_key_id' => 'new-key', 'api_key_secret' => 'new-secret', 'credential_version' => 2])->save();
    $after = $validator->previewFingerprint($form, morningSettings(), $connection->fresh());

    expect($before)->not->toBe($after);
});

it('changes the preview fingerprint when a mapping changes', function () {
    $validator = new MorningConfigurationValidator();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);

    $before = $validator->previewFingerprint($form, morningSettings(), $connection);
    $after = $validator->previewFingerprint($form, morningSettings(['document_type' => 300]), $connection);

    expect($before)->not->toBe($after);
});
