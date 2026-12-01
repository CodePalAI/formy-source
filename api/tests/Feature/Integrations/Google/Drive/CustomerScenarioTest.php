<?php

use App\Integrations\Google\Drive\FolderPath;

it('builds the exact tree the customer asked for', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            ['id' => 'invoice_date', 'name' => 'תאריך החשבונית', 'type' => 'date'],
            ['id' => 'method', 'name' => 'אופן התשלום', 'type' => 'select',
             'select' => ['options' => [
                 ['id' => 'credit', 'name' => 'אשראי'],
                 ['id' => 'cash', 'name' => 'מזומן'],
                 ['id' => 'transfer', 'name' => 'העברה'],
             ]]],
        ],
    ]);

    $m = fn (string $id, string $name, ?string $part = null) =>
        '<span mention="true" mention-field-id="' . $id . '" mention-field-name="' . $name
        . '" mention-fallback=""' . ($part ? ' mention-date-part="' . $part . '"' : '')
        . ' contenteditable="false" class="mention-item">' . $name . '</span>';

    // "07.2026 / אשראי" — month.year, then how it was paid.
    $template = $m('invoice_date', 'תאריך החשבונית', 'month')
        . '.' . $m('invoice_date', 'תאריך החשבונית', 'year')
        . '/' . $m('method', 'אופן התשלום');

    $resolved = FolderPath::resolve($template, $form, [
        'invoice_date' => '2026-07-12',
        'method' => 'אשראי',
    ]);

    expect($resolved)->toBe(['07.2026', 'אשראי']);
});

it('files a January invoice under January, whatever month it is filed in', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [['id' => 'd', 'name' => 'תאריך', 'type' => 'date']],
    ]);

    $m = '<span mention="true" mention-field-id="d" mention-field-name="תאריך" mention-fallback="" mention-date-part="month" contenteditable="false" class="mention-item">תאריך</span>';

    // The 31st is a day where a wall-clock reading and the answer disagree for
    // most of the year, which is what the original bug did.
    expect(FolderPath::resolve($m, $form, ['d' => '2026-01-31']))->toBe(['01']);
});
