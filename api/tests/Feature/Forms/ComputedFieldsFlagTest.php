<?php

use App\Models\Forms\Form;
use App\Service\Forms\Computed\ArithmeticExpressionEvaluator;
use App\Service\Forms\Computed\ComputedFieldResolver;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Config;

/**
 * Phase 5 — Rollout flag for computed fields.
 *
 * The flag is `formy.computed_fields` (env: `FORMY_COMPUTED_FIELDS`). Off
 * by default in production; phpunit.xml sets it on so the rest of the
 * suite exercises the real engine. These tests pin the contract:
 *
 *   - When the flag is off, `resolveForForm()` short-circuits even on a
 *     well-formed computed-bearing form. No values are written.
 *   - The feature flags endpoint advertises the current value so the FE
 *     can stage UX (e.g. show "coming soon" copy) without a redeploy.
 */

function makeComputedForm(): Form
{
    $form = new Form();
    $form->id = 0;
    $form->properties = [
        ['id' => 'a', 'type' => 'number'],
        ['id' => 'total', 'type' => 'computed', 'formula' => '{a} + 1'],
    ];
    return $form;
}

it('short-circuits the resolver when computed_fields is disabled', function () {
    Config::set('formy.computed_fields', false);

    $resolver = new ComputedFieldResolver(new ArithmeticExpressionEvaluator());

    expect($resolver->resolveForForm(makeComputedForm(), ['a' => 5]))->toBe([]);
});

it('evaluates the resolver normally when computed_fields is enabled', function () {
    Config::set('formy.computed_fields', true);

    $resolver = new ComputedFieldResolver(new ArithmeticExpressionEvaluator());

    expect($resolver->resolveForForm(makeComputedForm(), ['a' => 5]))
        ->toBe(['total' => 6.0]);
});

it('exposes the computed_fields flag through the feature flags endpoint', function () {
    Cache::flush();
    Config::set('formy.computed_fields', true);

    $this->getJson(route('content.feature-flags'))
        ->assertStatus(200)
        ->assertJsonPath('computed_fields', true);

    Cache::flush();
    Config::set('formy.computed_fields', false);

    $this->getJson(route('content.feature-flags'))
        ->assertStatus(200)
        ->assertJsonPath('computed_fields', false);
});

it('does not persist computed snapshot metadata when computed_fields is disabled', function () {
    Config::set('formy.computed_fields', false);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'subtotal',
                'name' => 'Subtotal',
                'type' => 'number',
                'hidden' => false,
                'required' => true,
            ],
            [
                'id' => 'total',
                'name' => 'Total',
                'type' => 'computed',
                'hidden' => false,
                'required' => false,
                'formula' => '{subtotal} + 3',
            ],
        ],
    ]);

    $this->postJson(route('forms.answer', $form->slug), [
        'subtotal' => 17, 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $submission = $form->submissions()->latest('id')->first();
    expect($submission)->not->toBeNull()
        ->and(($submission->meta ?? []))->not->toHaveKey('computed')
        ->and($submission->data)->not->toHaveKey('total');
});
