<?php

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

/*
 * Until 2026-10-23 the API proxied the bill payment authorization and the ATM
 * card activation from the upstream catalog, whose records ask for the card
 * number, its expiry, the CVV and, on the ATM form, the PIN. No `templates`
 * row has these slugs, so formy:apply-template-content could not reach them.
 * Both became Formy-owned content files, and the API serves the file for the
 * slug, on its own and in the list, whatever upstream still says.
 *
 * The ATM card activation retired on 2026-11-05
 * (docs/seo/decision-log/2026-11-05-helpful-content-template-noindex-retire.md).
 * Its file is gone, so the API serves the slug neither from a file nor from
 * the upstream record that asks for the card number, the CVV and the PIN.
 */

const CARD_DATA_TEMPLATES = ['bill-payment-authorization-form-template'];

const RETIRED_CARD_DATA_TEMPLATE = 'atm-card-activation-form-template';

/** A field label or placeholder that asks for card data, as upstream's and the old overlays' did. */
const CARD_DATA_FIELD = '/card number|cvv|\\bpin\\b|expir|מספר כרטיס|קוד אבטחה|קוד סודי|תוקף הכרטיס|תאריך תפוגה|\\d{13,19}/iu';

/** What the field labels and placeholders of a record ask for, as one string. */
function cardDataTemplateFieldText(array $record): string
{
    $structure = is_string($record['structure'] ?? null) ? json_decode($record['structure'], true) : ($record['structure'] ?? []);

    return collect($structure['properties'] ?? [])
        ->map(fn (array $field) => ($field['name'] ?? '') . ' | ' . ($field['placeholder'] ?? ''))
        ->implode("\n");
}

/** The two upstream records as production proxied them, field names and placeholders included. */
function cardDataUpstreamCatalog(): array
{
    $field = fn (string $id, string $type, string $name, ?string $placeholder = null) => compact('id', 'type', 'name', 'placeholder');

    return [
        [
            'id' => 62, 'slug' => 'bill-payment-authorization-form-template', 'name' => 'Bill Payment Authorization Form Template',
            'publicly_listed' => true, 'types' => ['payment_forms'], 'industries' => ['banking_forms'], 'questions' => [],
            'structure' => ['properties' => [
                $field('a0607a76', 'text', 'Account Holder Name', 'John Doe'),
                $field('4969f43c', 'number', 'Card Number', '1234567890123456'),
                $field('5b1ddb39', 'date', 'Expiration Date', 'yyyy-mm'),
                $field('14b16941', 'number', 'CVV', '123'),
            ]],
        ],
        [
            'id' => 68, 'slug' => 'atm-card-activation-form-template', 'name' => 'ATM Card Activation Form Template',
            'publicly_listed' => true, 'types' => ['application_forms'], 'industries' => ['banking_forms'], 'questions' => [],
            'structure' => ['properties' => [
                $field('660d6c5d', 'text', 'Card Number', 'Enter your card number'),
                $field('2fb4e78e', 'number', 'PIN', 'Enter your PIN'),
                $field('4fb92204', 'number', 'CVV', 'Enter the CVV code'),
            ]],
        ],
    ];
}

beforeEach(function () {
    config(['app.self_hosted' => true, 'opnform.show_official_templates' => true]);
    Cache::forget('prod_templates');
    Cache::forget('illuminate:cache:flexible:created:prod_templates');
    Http::preventStrayRequests();
    Http::fake(['https://api.opnform.com/templates' => Http::response(cardDataUpstreamCatalog())]);
});

it('serves each template from its own file instead of the upstream record', function (string $slug) {
    $record = $this->getJson(route('templates.show', $slug))->assertSuccessful()->json();

    expect($record['provenance'])->toMatchArray(['origin' => 'formy', 'replaced' => 'upstream_proxy'])
        ->and($record['id'])->toBeNull()
        ->and($record['name'])->toStartWith('תבנית לטופס')
        ->and(cardDataTemplateFieldText($record))->not->toMatch(CARD_DATA_FIELD)
        ->and(json_encode($record, JSON_UNESCAPED_UNICODE))->not->toContain('4580')
        ->and(json_encode($record, JSON_UNESCAPED_UNICODE))->not->toContain('1234567890123456');
})->with(CARD_DATA_TEMPLATES);

it('lists each template once, from its own file, in the full list and the summary', function (bool $summary) {
    // Every entry with the slug, so an upstream duplicate beside the owned record cannot hide.
    $listed = collect($this->getJson(route('templates.index', ['summary' => $summary]))->assertSuccessful()->json())
        ->whereIn('slug', CARD_DATA_TEMPLATES);

    expect($listed->pluck('slug')->sort()->values()->all())->toBe(collect(CARD_DATA_TEMPLATES)->sort()->values()->all());
    foreach ($listed as $record) {
        expect($record['provenance']['origin'] ?? null)->toBe('formy', $record['slug']);
        if (! $summary) {
            expect(cardDataTemplateFieldText($record))->not->toMatch(CARD_DATA_FIELD);
        }
    }
})->with([false, true]);

it('serves the retired ATM card activation neither on its own nor in the list, though upstream still has it', function () {
    $this->getJson(route('templates.show', RETIRED_CARD_DATA_TEMPLATE))->assertNotFound();

    foreach ([false, true] as $summary) {
        $slugs = collect($this->getJson(route('templates.index', ['summary' => $summary]))->assertSuccessful()->json())->pluck('slug');

        expect($slugs)->not->toContain(RETIRED_CARD_DATA_TEMPLATE)
            ->and($slugs)->toContain('bill-payment-authorization-form-template');
    }
});
