<?php

use App\Models\Forms\Form;

function auditProperty(array $overrides = []): array
{
    return array_merge([
        'id' => 'field_a',
        'name' => 'שם מלא',
        'type' => 'text',
    ], $overrides);
}

function auditNested(int $depth): array
{
    $node = [
        'identifier' => 'field_a',
        'value' => [
            'operator' => 'equals',
            'property_meta' => ['id' => 'field_a', 'type' => 'text'],
            'value' => 'yes',
        ],
    ];
    for ($i = 0; $i < $depth; $i++) {
        $node = ['operatorIdentifier' => 'and', 'children' => [$node]];
    }

    return $node;
}

function makeAuditForm(array $properties): Form
{
    // No login: the audit reads stored definitions and does not care who owns
    // them, and logging in twice in one test trips the login throttle.
    $user = \App\Models\User::factory()->create();
    $workspace = test()->createUserWorkspace($user);
    $form = test()->createForm($user, $workspace, []);
    $form->properties = $properties;
    $form->saveQuietly();

    return $form;
}

it('passes a form with nothing wrong with it', function () {
    $form = makeAuditForm([auditProperty(), auditProperty(['id' => 'field_b', 'name' => 'טלפון'])]);

    $this->artisan('formy:audit-form-definitions', ['--form' => $form->id])
        ->expectsOutputToContain('No form definitions need attention.')
        ->assertExitCode(0);
});

it('names both sides of a duplicate field id', function () {
    // The answers to the second field overwrite the first, and nothing in the
    // product says so -- the owner just gets one column where they expected two.
    $form = makeAuditForm([
        auditProperty(['name' => 'שם מלא']),
        auditProperty(['name' => 'טלפון']),
    ]);

    $this->artisan('formy:audit-form-definitions', ['--form' => $form->id])
        ->expectsOutputToContain('duplicate field id "field_a" on "טלפון"')
        ->assertExitCode(1);
});

it('finds a condition tree too deep to ever fire', function () {
    $form = makeAuditForm([
        auditProperty(['id' => 'field_b', 'logic' => [
            'conditions' => auditNested(14),
            'actions' => ['hide-block'],
        ]]),
    ]);

    $this->artisan('formy:audit-form-definitions', ['--form' => $form->id])
        ->expectsOutputToContain('the logic never fires')
        ->assertExitCode(1);
});

it('finds a pattern that cannot run', function () {
    $form = makeAuditForm([
        auditProperty(['id' => 'field_b', 'logic' => [
            'conditions' => [
                'operatorIdentifier' => 'and',
                'children' => [[
                    'identifier' => 'field_a',
                    'value' => [
                        'operator' => 'matches_regex',
                        'property_meta' => ['id' => 'field_a', 'type' => 'text'],
                        'value' => '^[a-',
                    ],
                ]],
            ],
            'actions' => ['hide-block'],
        ]]),
    ]);

    $this->artisan('formy:audit-form-definitions', ['--form' => $form->id])
        ->expectsOutputToContain('cannot run')
        ->assertExitCode(1);
});

it('does not flag an Israeli date pattern', function () {
    // The pattern that used to be silently broken by the hardcoded delimiter.
    $form = makeAuditForm([
        auditProperty(['id' => 'field_b', 'logic' => [
            'conditions' => [
                'operatorIdentifier' => 'and',
                'children' => [[
                    'identifier' => 'field_a',
                    'value' => [
                        'operator' => 'matches_regex',
                        'property_meta' => ['id' => 'field_a', 'type' => 'text'],
                        'value' => '^\d{2}/\d{2}/\d{4}$',
                    ],
                ]],
            ],
            'actions' => ['hide-block'],
        ]]),
    ]);

    $this->artisan('formy:audit-form-definitions', ['--form' => $form->id])
        ->assertExitCode(0);
});

it('changes nothing it looks at', function () {
    // Rewriting a definition unattended would be a second silent change on top
    // of the first one; this only ever reports.
    $form = makeAuditForm([auditProperty(['name' => 'א']), auditProperty(['name' => 'ב'])]);
    $before = $form->fresh()->properties;

    $this->artisan('formy:audit-form-definitions', ['--form' => $form->id])->assertExitCode(1);

    expect($form->fresh()->properties)->toBe($before);
});

it('survives a definition that is not shaped like a definition', function () {
    $form = makeAuditForm(['not-an-array', ['id' => 'ok', 'name' => 'x', 'logic' => 'nonsense']]);

    $this->artisan('formy:audit-form-definitions', ['--form' => $form->id])->assertExitCode(0);
});

it('scopes the audit to one workspace', function () {
    $form = makeAuditForm([auditProperty(['name' => 'א']), auditProperty(['name' => 'ב'])]);

    $this->artisan('formy:audit-form-definitions', ['--workspace' => $form->workspace_id])
        ->expectsOutputToContain('duplicate field id')
        ->assertExitCode(1);
});

it('stops once it has found the requested number of forms', function () {
    makeAuditForm([auditProperty(['name' => 'א']), auditProperty(['name' => 'ב'])]);
    makeAuditForm([auditProperty(['name' => 'ג']), auditProperty(['name' => 'ד'])]);

    $this->artisan('formy:audit-form-definitions', ['--limit' => 1])
        ->expectsOutputToContain('1 form(s) need attention.')
        ->assertExitCode(1);
});
