<?php

use App\Integrations\Handlers\WebhookIntegration;
use App\Service\Forms\RepeaterSchema;
use Illuminate\Support\Facades\Queue;

/**
 * What an automation receives when one response carries a list.
 *
 * The audience for item lists overlaps almost exactly with the audience for
 * Make and Zapier: someone whose invoice has to reach a bookkeeping system,
 * not just a spreadsheet. That scenario is built once against whatever shape
 * arrives, and then runs unattended for months — so a change to this payload
 * does not produce a bug report, it produces silently wrong accounting.
 *
 * Two properties, and both matter:
 *  - the group arrives as structured data, not as a rendered sentence, because
 *    a scenario has to iterate the lines;
 *  - the child names and types travel with it, because `budget` and `amount`
 *    tell a receiver nothing, and an automation author should not have to open
 *    the form editor to find out what a column means.
 */
beforeEach(function () {
    Queue::fake();
});

function webhookShapeForm($test)
{
    /** @var \App\Models\User $user */
    $user = $test->createUser();
    $workspace = $test->createUserWorkspace($user);
    $form = $test->createForm($user, $workspace);

    $form->update([
        'properties' => [
            ['id' => 'supplier', 'name' => 'ספק', 'type' => 'text'],
            [
                'id' => 'lines',
                'name' => 'סעיפים תקציביים',
                'type' => 'repeater',
                'repeater' => [
                    'fields' => [
                        ['id' => 'budget', 'name' => 'סעיף תקציבי', 'type' => 'text'],
                        ['id' => 'amount', 'name' => 'סכום', 'type' => 'number'],
                    ],
                ],
            ],
        ],
    ]);

    return $form->fresh();
}

function webhookShapePayload($form): array
{
    return WebhookIntegration::formatWebhookData($form, [
        'supplier' => 'מרכז החינוך',
        'lines' => [
            ['budget' => 'סעיף א', 'amount' => 100],
            ['budget' => 'סעיף ב', 'amount' => 100],
            ['budget' => 'סעיף ג', 'amount' => 100],
        ],
    ]);
}

it('sends the lines as data an automation can iterate', function () {
    $payload = webhookShapePayload(webhookShapeForm($this));

    $group = $payload['data']['lines'];

    expect($group['type'])->toBe('repeater');
    expect($group['value'])->toBeArray()->toHaveCount(3);
    expect($group['value'][0]['budget'])->toBe('סעיף א');
    expect($group['value'][2]['amount'])->toBe(100);
});

it('carries the child names and types so the ids mean something', function () {
    $payload = webhookShapePayload(webhookShapeForm($this));

    $fields = collect($payload['data']['lines']['fields'])->keyBy('id');

    expect($fields->keys()->all())->toBe(['budget', 'amount']);
    expect($fields['budget']['name'])->toBe('סעיף תקציבי');
    expect($fields['amount']['type'])->toBe('number');
});

it('sends one webhook for the whole response, not one per line', function () {
    $payload = webhookShapePayload(webhookShapeForm($this));

    // A payload per line would deliver the shared answers three times and give
    // the receiving system no way to know they are one invoice.
    expect($payload['data']['supplier']['value'])->toBe('מרכז החינוך');
    expect($payload)->toHaveKeys(['form_id', 'form_title', 'data', 'submission']);
});

/**
 * The deprecated name-keyed block predates structured answers entirely, and
 * its consumers parse strings. Handing them an array of objects there breaks
 * integrations that have nothing to do with this feature.
 */
it('keeps the legacy block readable rather than nesting a structure into it', function () {
    $payload = webhookShapePayload(webhookShapeForm($this));

    $legacy = $payload['submission']['סעיפים תקציביים'];

    expect($legacy)->toBeString();
    expect($legacy)->toContain('סעיף א');
    expect($legacy)->toContain('100');
});

it('survives a response whose list is empty', function () {
    $form = webhookShapeForm($this);

    $payload = WebhookIntegration::formatWebhookData($form, [
        'supplier' => 'מרכז החינוך',
        'lines' => [],
    ]);

    expect($payload['data']['lines']['value'])->toBe([]);
    expect($payload['data']['lines']['fields'])->toHaveCount(2);
});

it('stays valid JSON with Hebrew answers intact', function () {
    $payload = webhookShapePayload(webhookShapeForm($this));

    $encoded = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    $decoded = json_decode($encoded, true, 512, JSON_THROW_ON_ERROR);

    expect($decoded['data']['lines']['value'][1]['budget'])->toBe('סעיף ב');
});

it('describes every group on the form, not only the first', function () {
    $form = webhookShapeForm($this);

    $properties = $form->properties;
    $properties[] = [
        'id' => 'people',
        'name' => 'משתתפים',
        'type' => 'repeater',
        'repeater' => ['fields' => [['id' => 'name', 'name' => 'שם מלא', 'type' => 'text']]],
    ];
    $form->update(['properties' => $properties]);

    $payload = WebhookIntegration::formatWebhookData($form->fresh(), [
        'lines' => [['budget' => 'סעיף א', 'amount' => 100]],
        'people' => [['name' => 'דנה'], ['name' => 'יוסי']],
    ]);

    expect($payload['data']['lines']['value'])->toHaveCount(1);
    expect($payload['data']['people']['value'])->toHaveCount(2);
    expect($payload['data']['people']['fields'][0]['name'])->toBe('שם מלא');

    // Two groups on one response describe two independent lists. Nothing here
    // multiplies them together.
    expect(RepeaterSchema::repeatersIn($form->fresh()->properties))->toHaveCount(2);
});
