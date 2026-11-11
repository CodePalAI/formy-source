<?php

use App\Models\User;
use Laravel\Sanctum\Sanctum;

use function Pest\Laravel\getJson;

test('the field list is what an automation dropdown needs', function () {
    $user = User::factory()->create();
    $workspace = createUserWorkspace($user);
    $form = createForm($user, $workspace, [
        'properties' => [
            ['id' => 'name_field', 'name' => 'שם מלא', 'type' => 'text', 'required' => true],
            ['id' => 'email_field', 'name' => 'אימייל', 'type' => 'email', 'hidden' => true],
        ],
    ]);

    Sanctum::actingAs($user, ['forms-read']);

    getJson(route('forms.fields', $form))
        ->assertOk()
        ->assertExactJson([
            [
                'value' => 'name_field',
                'label' => 'שם מלא',
                'id' => 'name_field',
                'name' => 'שם מלא',
                'type' => 'text',
                'required' => true,
                'hidden' => false,
            ],
            [
                'value' => 'email_field',
                'label' => 'אימייל',
                'id' => 'email_field',
                'name' => 'אימייל',
                'type' => 'email',
                'required' => false,
                'hidden' => true,
            ],
        ]);
});

test('layout blocks are not offered as mappable fields', function () {
    $user = User::factory()->create();
    $workspace = createUserWorkspace($user);
    $form = createForm($user, $workspace, [
        'properties' => [
            ['id' => 'heading', 'name' => 'ברוכים הבאים', 'type' => 'nf-text'],
            ['id' => 'divider', 'name' => 'קו', 'type' => 'nf-divider'],
            ['id' => 'answer', 'name' => 'תשובה', 'type' => 'text'],
        ],
    ]);

    Sanctum::actingAs($user, ['forms-read']);

    // A heading holds no answer, so mapping one produces a field that is
    // always empty.
    getJson(route('forms.fields', $form))
        ->assertOk()
        ->assertJsonCount(1)
        ->assertJsonPath('0.value', 'answer');
});

test('a form in another workspace is concealed rather than refused', function () {
    $owner = User::factory()->create();
    $form = createForm($owner, createUserWorkspace($owner));

    $outsider = User::factory()->create();
    createUserWorkspace($outsider);
    Sanctum::actingAs($outsider, ['forms-read']);

    // 404, not 403: a token must not be usable to find out which form ids
    // exist in workspaces it cannot read.
    getJson(route('forms.fields', $form))->assertNotFound();
});

test('a token without forms-read cannot list fields', function () {
    $user = User::factory()->create();
    $form = createForm($user, createUserWorkspace($user));

    Sanctum::actingAs($user, ['workspaces-read']);

    getJson(route('forms.fields', $form))->assertForbidden();
});
