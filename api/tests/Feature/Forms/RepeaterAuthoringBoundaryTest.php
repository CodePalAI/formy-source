<?php

use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;
use App\Service\FeatureFlags\FeatureFlags;
use App\Service\Forms\RepeaterSchema;
use App\Service\Plans\PlanPolicy;
use Illuminate\Support\Facades\Queue;

/**
 * Who is allowed to put an item list on a form, enforced where it actually
 * has to hold: the save endpoint.
 *
 * The editor offers an upgrade when an account cannot have the block, but the
 * editor is not the gate — anything with a session can POST a form, and the
 * assistant writes properties through the same path. A check that only exists
 * in the interface gives the feature away to the first person who notices.
 *
 * The second half matters more than the first. The deployment switch has to be
 * usable in an incident, which means turning it off must stop new groups being
 * authored without stranding the forms that already have one. An owner whose
 * live form cannot be saved — or worse, saves with the group quietly dropped —
 * has lost work over an operational decision that had nothing to do with her.
 */
beforeEach(function () {
    Queue::fake();
});

function authoringPayload($form, array $properties): array
{
    return array_merge(formDefinitionWriteData($form), [
        'workspace_id' => $form->workspace_id,
        'properties' => $properties,
    ]);
}

function budgetGroupProperty(string $id = 'lines'): array
{
    return [
        'id' => $id,
        'name' => 'סעיפים תקציביים',
        'type' => 'repeater',
        'repeater' => [
            'fields' => [
                ['id' => 'budget', 'name' => 'סעיף תקציבי', 'type' => 'text'],
                ['id' => 'amount', 'name' => 'סכום', 'type' => 'number'],
            ],
        ],
    ];
}

it('rejects visibility depending on IDs created after validation before saving the form', function (string $flag, string $operator, string $method) {
    $user = $this->createUserOnTier('pro');
    $this->actingAsUser($user);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $before = $form->properties;
    $group = budgetGroupProperty();
    $group['repeater']['version'] = 2;
    $group['repeater']['fields'][0]['required'] = true;
    $group['repeater']['fields'][0]['show_when'] = [
        'version' => 1,
        'conditions' => ['identifier' => 'generated', 'value' => [
            'property_meta' => ['id' => 'generated', 'type' => 'text', 'scope' => 'form'],
            'operator' => $operator,
        ]],
    ];
    $payload = authoringPayload($form, [
        ['id' => 'generated', 'name' => 'מספר אוטומטי', 'type' => 'text', 'hidden' => true, $flag => true],
        $group,
    ]);
    $payload['repeater_contract_version'] = 2;
    $route = $method === 'POST' ? route('open.forms.store') : route('open.forms.update', $form);
    $this->json($method, $route, $payload)->assertUnprocessable()
        ->assertJsonValidationErrors('properties.1.repeater.fields.0.show_when');
    expect($form->fresh()->properties)->toEqual($before);
})->with(['generates_uuid', 'generates_auto_increment_id'])
    ->with(['is_empty', 'is_not_empty'])
    ->with(['POST', 'PUT']);

it('lets Basic and higher workspaces author item lists without an account flag', function (string $tier, string $method) {
    $user = $this->createUserOnTier($tier);
    $this->actingAsUser($user);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    expect(FeatureFlags::userHas($user, RepeaterSchema::FEATURE))->toBeFalse()
        ->and(PlanPolicy::workspaceFeatures($workspace)[RepeaterSchema::FEATURE])->toBeTrue()
        ->and(GeneratedFormCapabilities::forUser($user)[RepeaterSchema::FEATURE])->toBeTrue()
        ->and(GeneratedFormCapabilities::forWorkspace($workspace)[RepeaterSchema::FEATURE])->toBeTrue();

    $route = $method === 'POST' ? route('open.forms.store') : route('open.forms.update', $form);
    $response = $this->json($method, $route, authoringPayload($form, [
        ['id' => 'supplier', 'name' => 'ספק', 'type' => 'text'],
        budgetGroupProperty(),
    ]))->assertSuccessful();

    expect(RepeaterSchema::repeatersIn($response->json('form.properties')))->toHaveCount(1);
    $saved = $workspace->forms()->findOrFail($response->json('form.id'));
    expect(RepeaterSchema::repeatersIn($saved->properties))->toHaveCount(1);
})->with(['basic', 'pro', 'enterprise'])->with(['POST', 'PUT']);

it('refuses Free and Lite workspaces authoring item lists through the API', function (string $tier, string $method) {
    $user = $tier === 'free' ? $this->createUser() : $this->createUserOnTier($tier);
    $this->actingAsUser($user);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    expect(PlanPolicy::workspaceFeatures($workspace)[RepeaterSchema::FEATURE])->toBeFalse()
        ->and(GeneratedFormCapabilities::forUser($user)[RepeaterSchema::FEATURE])->toBeFalse()
        ->and(GeneratedFormCapabilities::forWorkspace($workspace)[RepeaterSchema::FEATURE])->toBeFalse();

    $route = $method === 'POST' ? route('open.forms.store') : route('open.forms.update', $form);
    $this->json($method, $route, authoringPayload($form, [
        ['id' => 'supplier', 'name' => 'ספק', 'type' => 'text'],
        budgetGroupProperty(),
    ]))->assertStatus(403)
        ->assertJsonPath('code', 'repeatable_groups')
        ->assertJsonPath('target_plan', 'basic');

    // And nothing was half-saved on the way to the refusal.
    expect(RepeaterSchema::repeatersIn($form->fresh()->properties))->toBe([]);
})->with(['free', 'lite'])->with(['POST', 'PUT']);

it('still grants item lists to Free and Lite accounts with an enabled flag', function (string $tier) {
    $user = $tier === 'free' ? $this->createUser() : $this->createUserOnTier($tier);
    FeatureFlags::set($user, RepeaterSchema::FEATURE, true);
    $this->actingAsUser($user);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    expect(PlanPolicy::workspaceFeatures($workspace)[RepeaterSchema::FEATURE])->toBeTrue()
        ->and(GeneratedFormCapabilities::forUser($user)[RepeaterSchema::FEATURE])->toBeTrue()
        ->and(GeneratedFormCapabilities::forWorkspace($workspace)[RepeaterSchema::FEATURE])->toBeTrue();

    $this->putJson(route('open.forms.update', $form), authoringPayload($form, [
        budgetGroupProperty(),
    ]))->assertSuccessful();

    expect(RepeaterSchema::repeatersIn($form->fresh()->properties))->toHaveCount(1);
})->with(['free', 'lite']);

it('does not require the account flag system for Basic plan access', function () {
    $user = $this->createUserOnTier('basic');
    FeatureFlags::set($user, RepeaterSchema::FEATURE, false);
    config(['feature-flags.enabled' => false]);
    $this->actingAsUser($user);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->putJson(route('open.forms.update', $form), authoringPayload($form, [
        budgetGroupProperty(),
    ]))->assertSuccessful();

    expect(RepeaterSchema::repeatersIn($form->fresh()->properties))->toHaveCount(1);
});

it('refuses everyone once the deployment switch is off', function () {
    config(['formy.repeatable_groups.enabled' => false]);

    $user = $this->createUserOnTier('pro');
    $this->actingAsUser($user);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->putJson(route('open.forms.update', $form), authoringPayload($form, [
        budgetGroupProperty(),
    ]))->assertStatus(403)
        ->assertJsonPath('code', 'repeatable_groups')
        ->assertJsonPath('target_plan', null)
        ->assertJsonPath('context.reason', 'feature_unavailable')
        ->assertJsonPath('message', trans('messages.plan_limit.repeatable_groups_unavailable'));
});

/**
 * The reason the check compares against the form's existing groups rather than
 * simply rejecting every payload that contains one.
 */
it('still saves a form that already had a group after the switch goes off', function () {
    $user = $this->createUserOnTier('pro');
    $this->actingAsUser($user);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $form->update(['properties' => [
        ['id' => 'supplier', 'name' => 'ספק', 'type' => 'text'],
        budgetGroupProperty(),
    ]]);

    config(['formy.repeatable_groups.enabled' => false]);

    $edited = $form->fresh();
    $properties = $edited->properties;
    $properties[0]['name'] = 'שם הספק';

    $this->putJson(route('open.forms.update', $edited), authoringPayload($edited, $properties))
        ->assertSuccessful();

    $saved = $edited->fresh();

    // The unrelated edit landed and the group is still there, unaltered. A save
    // that silently dropped it would take the form's data collection with it.
    expect($saved->properties[0]['name'])->toBe('שם הספק');
    expect(RepeaterSchema::repeatersIn($saved->properties))->toHaveCount(1);
});

it('still refuses a second group on a form that already has one', function () {
    $user = $this->createUser();
    $this->actingAsUser($user);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $form->update(['properties' => [budgetGroupProperty('lines')]]);

    $edited = $form->fresh();

    $this->putJson(route('open.forms.update', $edited), authoringPayload($edited, [
        budgetGroupProperty('lines'),
        budgetGroupProperty('extra'),
    ]))->assertStatus(403);

    expect(RepeaterSchema::repeatersIn($edited->fresh()->properties))->toHaveCount(1);
});

it('keeps existing item lists editable on Free and Lite without an account flag', function (string $tier) {
    $user = $tier === 'free' ? $this->createUser() : $this->createUserOnTier($tier);
    $this->actingAsUser($user);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['properties' => [budgetGroupProperty()]]);
    $properties = $form->properties;
    $properties[0]['name'] = 'Updated item list';

    $this->putJson(route('open.forms.update', $form), authoringPayload($form, $properties))
        ->assertSuccessful();

    expect($form->fresh()->properties[0]['name'])->toBe('Updated item list')
        ->and(RepeaterSchema::repeatersIn($form->fresh()->properties))->toHaveCount(1);
})->with(['free', 'lite']);
