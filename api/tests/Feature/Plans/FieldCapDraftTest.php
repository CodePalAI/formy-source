<?php

use App\Http\Resources\FormResource;
use App\Models\Forms\Form;
use Illuminate\Support\Str;

/*
 * A Free form over the plan's question cap is saved as a draft and kept only
 * from going public. Refusing the save lost the author's work at the first
 * save: an AI form that came back with 37 questions, or a template with 51.
 */

function fieldCapQuestions(int $count): array
{
    return array_map(fn (int $i) => [
        'id' => (string) Str::uuid(),
        'name' => 'Question '.$i,
        'type' => 'text',
        'hidden' => false,
        'required' => false,
    ], range(1, $count));
}

function fieldCapStorePayload($user, $workspace, array $properties, string $visibility): array
{
    $skeleton = (new FormResource(test()->makeForm($user, $workspace)))->toArray(request());

    return array_merge($skeleton, [
        'workspace_id' => $workspace->id,
        'properties' => $properties,
        'visibility' => $visibility,
    ]);
}

beforeEach(function () {
    config(['formy.pricing_enabled' => true]);
});

it('saves a new draft with more questions than Free publishes', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $this->postJson(route('open.forms.store'), fieldCapStorePayload($user, $workspace, fieldCapQuestions(37), 'draft'))
        ->assertSuccessful();

    expect(Form::query()->where('workspace_id', $workspace->id)->latest('id')->first())
        ->visibility->toBe('draft')
        ->and(count(Form::query()->where('workspace_id', $workspace->id)->latest('id')->first()->properties))->toBe(37);
});

it('keeps saving that draft, and refuses to publish it until it fits', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'draft', 'properties' => fieldCapQuestions(37)]);

    $this->putJson(route('open.forms.update', $form), array_replace(formDefinitionWriteData($form), ['title' => 'Still a draft']))
        ->assertSuccessful();

    $form->refresh();
    $this->putJson(route('open.forms.update', $form), array_replace(formDefinitionWriteData($form), ['visibility' => 'public']))
        ->assertStatus(403)
        ->assertJsonPath('code', 'fields_per_form')
        ->assertJsonPath('current', 37)
        ->assertJsonPath('limit', 30)
        ->assertJsonPath('target_plan', 'lite');

    expect($form->fresh()->visibility)->toBe('draft');

    $form->refresh();
    $this->putJson(route('open.forms.update', $form), array_replace(formDefinitionWriteData($form), [
        'visibility' => 'public',
        'properties' => array_slice($form->properties, 0, 30),
    ]))->assertSuccessful();

    expect($form->fresh()->visibility)->toBe('public');
});

it('refuses the dashboard and bulk publish of a draft over the cap', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'draft', 'properties' => fieldCapQuestions(31)]);

    $this->patchJson(route('open.dashboard.forms.visibility', $form), [
        'expected_revision' => $form->definition_revision,
        'visibility' => 'public',
    ])->assertStatus(403)
        ->assertJsonPath('code', 'fields_per_form')
        ->assertJsonPath('context.action', 'publish');

    $this->postJson(route('open.forms.bulk', $workspace), [
        'action' => 'publish',
        'ids' => [$form->id],
        'expected_revisions' => [$form->id => $form->fresh()->definition_revision],
    ])->assertJsonPath('updated', 0)->assertJsonPath('failed.0', $form->id);

    expect($form->fresh()->visibility)->toBe('draft');

    $fits = $this->createForm($user, $workspace, ['visibility' => 'draft', 'properties' => fieldCapQuestions(30)]);
    $this->patchJson(route('open.dashboard.forms.visibility', $fits), [
        'expected_revision' => $fits->definition_revision,
        'visibility' => 'public',
    ])->assertSuccessful();
});

it('still refuses growing a public form past the cap', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => fieldCapQuestions(30)]);

    $this->putJson(route('open.forms.update', $form), array_replace(formDefinitionWriteData($form), [
        'properties' => [...$form->properties, ...fieldCapQuestions(1)],
    ]))->assertStatus(403)->assertJsonPath('code', 'fields_per_form');
});

it('publishes any number of questions on a paid plan', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    config(['pricing.test.lite.product_id' => 'prod_test_lite']);
    $subscription = $user->subscriptions()->create(['type' => 'default', 'paddle_id' => 'sub_'.Str::lower(Str::random(26)), 'status' => 'active']);
    $subscription->items()->create(['product_id' => 'prod_test_lite', 'price_id' => 'pri_test_lite', 'status' => 'active', 'quantity' => 1]);
    $user->flushCache();
    $form = $this->createForm($user, $workspace, ['visibility' => 'draft', 'properties' => fieldCapQuestions(45)]);

    $this->putJson(route('open.forms.update', $form), array_replace(formDefinitionWriteData($form), ['visibility' => 'public']))
        ->assertSuccessful();
});
