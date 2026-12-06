<?php

use App\Models\Fireberry\FireberryTemplate;
use App\Models\Forms\Form;
use App\Service\Fireberry\Templates\MappingResolver;
use App\Service\Fireberry\Templates\StarterTemplates;

/*
| The starter templates against a real organization's field list (the
| founder's Fireberry org, 18.10.2026): standard fields resolve by name, the
| deal total by name, label and type, and anything that does not fit is
| reported rather than guessed.
*/

function fbAccountFields(): array
{
    return [
        ['name' => 'accountname', 'label' => 'שם לקוח', 'type' => 'text'],
        ['name' => 'idnumber', 'label' => 'ת.ז./ח.פ.', 'type' => 'text'],
        ['name' => 'telephone1', 'label' => 'טלפון ראשי', 'type' => 'telephone'],
        ['name' => 'emailaddress1', 'label' => 'דואר אלקטרוני', 'type' => 'emailAddress'],
        ['name' => 'billingstreet', 'label' => 'רחוב', 'type' => 'text'],
        ['name' => 'billingcity', 'label' => 'עיר', 'type' => 'text'],
        ['name' => 'billingzipcode', 'label' => 'מיקוד', 'type' => 'text'],
        ['name' => 'birthdaydate', 'label' => 'תאריך יום הולדת', 'type' => 'date'],
        ['name' => 'needs', 'label' => 'צרכים', 'type' => 'textArea'],
        ['name' => 'isvalidforemailcode', 'label' => 'שליחת דואר אלקטרוני', 'type' => 'picklist', 'options' => [
            ['value' => 1, 'textValue' => 'כן'], ['value' => 2, 'textValue' => 'לא'],
        ]],
        ['name' => 'createdon', 'label' => 'נוצר בתאריך', 'type' => 'dateTime', 'readonly' => true],
    ];
}

function fbStarter(string $key): array
{
    $starter = StarterTemplates::find($key);
    $form = new Form(['properties' => $starter['form']['properties']]);
    $template = new FireberryTemplate(['object_type' => $starter['object_type'], 'mapping' => $starter['mapping']]);

    return [$template, $form];
}

it('resolves the details-and-consent starter against a standard organization', function () {
    [$template, $form] = fbStarter('details_consent');

    $resolved = (new MappingResolver())->resolve($template, $form, [1 => fbAccountFields()]);
    $entries = collect($resolved['mapping']['entries'])->keyBy('field');

    expect($resolved['health'])->toBe('ok')
        ->and($resolved['issues'])->toBe([])
        ->and($entries['fb-mobile']['fb_type'])->toBe('telephone')
        ->and($entries['fb-email-updates']['fb_options'])->toBe([['value' => 1, 'label' => 'כן'], ['value' => 2, 'label' => 'לא']]);
});

it('finds the deal total by name, label and type, and refuses a field labelled unused', function () {
    [$template, $form] = fbStarter('agreement');
    $opportunity = [
        ['name' => 'name', 'label' => 'שם העסקה', 'type' => 'text'],
        ['name' => 'pcfsystemfield101', 'label' => 'סה״כ שווי עסקה', 'type' => 'number'],
        ['name' => 'estimatedvalue', 'label' => 'שדה מספר - ללא שימוש', 'type' => 'number'],
    ];

    $resolved = (new MappingResolver())->resolve($template, $form, [4 => $opportunity, 1 => fbAccountFields()]);
    expect(collect($resolved['mapping']['entries'])->firstWhere('field', 'fb-deal-amount')['fb_field'])->toBe('pcfsystemfield101')
        ->and($resolved['health'])->toBe('ok');

    // An organization without that system field, whose spare number field is
    // labelled unused: nothing safe to lock the amount to.
    $without = array_values(array_filter($opportunity, fn ($f) => $f['name'] !== 'pcfsystemfield101'));
    $broken = (new MappingResolver())->resolve($template, $form, [4 => $without, 1 => fbAccountFields()]);
    expect($broken['health'])->toBe('broken')
        ->and(collect($broken['issues'])->firstWhere('field', 'fb-deal-amount')['code'])->toBe('fireberry_field_missing');
});

it('never maps across incompatible types, and drops optional fields with a warning', function () {
    [$template, $form] = fbStarter('onboarding');
    $fields = array_map(fn ($f) => $f['name'] === 'birthdaydate' ? array_merge($f, ['type' => 'text']) : $f, fbAccountFields());
    $fields = array_values(array_filter($fields, fn ($f) => $f['name'] !== 'needs'));

    $resolved = (new MappingResolver())->resolve($template, $form, [1 => $fields]);
    $issues = collect($resolved['issues'])->keyBy('field');

    expect($issues['fb-birthdate']['severity'])->toBe('blocking')
        ->and($issues['fb-needs']['severity'])->toBe('warning')
        ->and($resolved['health'])->toBe('broken');
});
