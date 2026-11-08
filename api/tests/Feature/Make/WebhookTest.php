<?php

use App\Models\Integration\FormIntegration;
use App\Models\User;
use Laravel\Sanctum\Sanctum;

use function Pest\Laravel\assertDatabaseCount;
use function Pest\Laravel\assertSoftDeleted;
use function Pest\Laravel\delete;
use function Pest\Laravel\getJson;
use function Pest\Laravel\post;

test('attaching a hook creates an active make integration', function () {
    $user = User::factory()->create();
    $workspace = createUserWorkspace($user);
    $form = createForm($user, $workspace);

    Sanctum::actingAs($user, ['manage-integrations']);

    $response = post(route('make.webhook.attach'), [
        'form_id' => $form->id,
        'hookUrl' => $hookUrl = 'https://hook.eu1.make.com/abc123',
        'scenario_url' => 'https://eu1.make.com/1/scenarios/99/edit',
    ])->assertOk();

    $integration = FormIntegration::first();

    expect($integration->integration_id)->toBe('make')
        ->and($integration->status)->toBe(FormIntegration::STATUS_ACTIVE)
        ->and($integration->data->webhook_url)->toBe($hookUrl)
        ->and($integration->data->provider_url)->toBe('https://eu1.make.com/1/scenarios/99/edit');

    $response->assertJson([
        'id' => $integration->id,
        'form_id' => $form->id,
        'form_title' => $form->title,
        'hook_url' => $hookUrl,
    ]);
});

test('re-attaching the same hook url updates the row instead of duplicating it', function () {
    $user = User::factory()->create();
    $workspace = createUserWorkspace($user);
    $form = createForm($user, $workspace);

    Sanctum::actingAs($user, ['manage-integrations']);

    $payload = [
        'form_id' => $form->id,
        'hookUrl' => 'https://hook.eu1.make.com/retried',
    ];

    post(route('make.webhook.attach'), $payload)->assertOk();
    post(route('make.webhook.attach'), $payload + [
        'scenario_url' => 'https://eu1.make.com/1/scenarios/7/edit',
    ])->assertOk();

    // A second row here would deliver every submission twice, and the two
    // would be indistinguishable in the integrations list.
    assertDatabaseCount('form_integrations', 1);

    expect(FormIntegration::first()->data->provider_url)
        ->toBe('https://eu1.make.com/1/scenarios/7/edit');
});

test('re-attaching reactivates a subscription that was paused in formy', function () {
    $user = User::factory()->create();
    $workspace = createUserWorkspace($user);
    $form = createForm($user, $workspace);

    FormIntegration::factory()->for($form)->create([
        'integration_id' => 'make',
        'status' => FormIntegration::STATUS_INACTIVE,
        'data' => ['webhook_url' => $hookUrl = 'https://hook.eu1.make.com/paused'],
    ]);

    Sanctum::actingAs($user, ['manage-integrations']);

    post(route('make.webhook.attach'), [
        'form_id' => $form->id,
        'hookUrl' => $hookUrl,
    ])->assertOk();

    assertDatabaseCount('form_integrations', 1);
    expect(FormIntegration::first()->status)->toBe(FormIntegration::STATUS_ACTIVE);
});

test('detaching removes the make row and reports how many went', function () {
    $user = User::factory()->create();
    $workspace = createUserWorkspace($user);
    $form = createForm($user, $workspace);

    $integration = FormIntegration::factory()->for($form)->create([
        'integration_id' => 'make',
        'data' => ['webhook_url' => $hookUrl = 'https://hook.eu1.make.com/going'],
    ]);

    Sanctum::actingAs($user, ['manage-integrations']);

    delete(route('make.webhook.detach'), [
        'form_id' => $form->id,
        'hookUrl' => $hookUrl,
    ])->assertOk()->assertJson(['removed' => 1]);

    // Soft deleted, like every other integration removal, so the delivery
    // history the row already produced keeps pointing at something.
    assertSoftDeleted($integration);
    expect($form->integrations()->count())->toBe(0);
});

test('detaching a hook that is already gone succeeds', function () {
    $user = User::factory()->create();
    $workspace = createUserWorkspace($user);
    $form = createForm($user, $workspace);

    Sanctum::actingAs($user, ['manage-integrations']);

    // Make retries detach. A hook deleted in Make after the owner deleted
    // the row by hand must not fail forever with nothing left to fix.
    delete(route('make.webhook.detach'), [
        'form_id' => $form->id,
        'hookUrl' => 'https://hook.eu1.make.com/never-existed',
    ])->assertOk()->assertJson(['removed' => 0]);
});

test('detaching does not touch a webhook integration sharing the same url', function () {
    $user = User::factory()->create();
    $workspace = createUserWorkspace($user);
    $form = createForm($user, $workspace);

    $sharedUrl = 'https://hook.eu1.make.com/shared';

    // What someone does today while waiting for the Make app: point the plain
    // Webhook integration at a Make hook URL by hand.
    $handMade = FormIntegration::factory()->for($form)->create([
        'integration_id' => 'webhook',
        'data' => ['webhook_url' => $sharedUrl],
    ]);

    FormIntegration::factory()->for($form)->create([
        'integration_id' => 'make',
        'data' => ['webhook_url' => $sharedUrl],
    ]);

    Sanctum::actingAs($user, ['manage-integrations']);

    delete(route('make.webhook.detach'), [
        'form_id' => $form->id,
        'hookUrl' => $sharedUrl,
    ])->assertOk()->assertJson(['removed' => 1]);

    expect(FormIntegration::find($handMade->id))->not->toBeNull()
        ->and(FormIntegration::where('integration_id', 'make')->count())->toBe(0);
});

test('a private hook url is rejected on attach but still removable on detach', function () {
    $user = User::factory()->create();
    $workspace = createUserWorkspace($user);
    $form = createForm($user, $workspace);

    Sanctum::actingAs($user, ['manage-integrations']);

    post(route('make.webhook.attach'), [
        'form_id' => $form->id,
        'hookUrl' => 'http://127.0.0.1/hook',
    ])->assertStatus(422);

    FormIntegration::factory()->for($form)->create([
        'integration_id' => 'make',
        'data' => ['webhook_url' => 'http://127.0.0.1/hook'],
    ]);

    // A URL that stopped resolving publicly would otherwise strand the row.
    delete(route('make.webhook.detach'), [
        'form_id' => $form->id,
        'hookUrl' => 'http://127.0.0.1/hook',
    ])->assertOk()->assertJson(['removed' => 1]);
});

test('the sample carries the same keys a real delivery carries', function () {
    $user = User::factory()->create();
    $workspace = createUserWorkspace($user);
    $form = createForm($user, $workspace);

    Sanctum::actingAs($user, ['manage-integrations']);

    $sample = getJson(route('make.submissions.recent', ['form_id' => $form->id]))
        ->assertOk()
        ->json();

    expect($sample)->toHaveCount(1);

    // `submission` and `message` are stripped from every automation delivery.
    // A sample that still advertised them would let an author build a mapping
    // against keys that never arrive.
    expect($sample[0])->toHaveKeys(['form_id', 'form_title', 'form_slug', 'data'])
        ->and($sample[0])->not->toHaveKey('submission')
        ->and($sample[0])->not->toHaveKey('message');
});

test('a token without manage-integrations cannot attach', function () {
    $user = User::factory()->create();
    $workspace = createUserWorkspace($user);
    $form = createForm($user, $workspace);

    Sanctum::actingAs($user, ['forms-read']);

    post(route('make.webhook.attach'), [
        'form_id' => $form->id,
        'hookUrl' => 'https://hook.eu1.make.com/nope',
    ])->assertForbidden();

    assertDatabaseCount('form_integrations', 0);
});

test('a form in another workspace is not attachable', function () {
    $owner = User::factory()->create();
    $form = createForm($owner, createUserWorkspace($owner));

    $outsider = User::factory()->create();
    createUserWorkspace($outsider);
    Sanctum::actingAs($outsider, ['manage-integrations']);

    post(route('make.webhook.attach'), [
        'form_id' => $form->id,
        'hookUrl' => 'https://hook.eu1.make.com/outsider',
    ])->assertNotFound();

    assertDatabaseCount('form_integrations', 0);
});

test('readonly workspace members cannot attach', function () {
    $owner = User::factory()->create();
    $workspace = createUserWorkspace($owner);
    $form = createForm($owner, $workspace);

    $readonly = User::factory()->create();
    $readonly->workspaces()->sync([$workspace->id => ['role' => 'readonly']], false);
    Sanctum::actingAs($readonly, ['manage-integrations']);

    post(route('make.webhook.attach'), [
        'form_id' => $form->id,
        'hookUrl' => 'https://hook.eu1.make.com/readonly',
    ])->assertForbidden();

    assertDatabaseCount('form_integrations', 0);
});
