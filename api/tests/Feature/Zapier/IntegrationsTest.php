<?php

use App\Models\Integration\FormIntegration;
use App\Models\User;
use Laravel\Sanctum\Sanctum;

use function Pest\Laravel\assertDatabaseCount;
use function Pest\Laravel\assertSoftDeleted;
use function Pest\Laravel\delete;
use function Pest\Laravel\post;
use function PHPUnit\Framework\assertEquals;

// These cases describe the integration as it behaves once Formy's Zapier app is
// public. Who may use it before then - the pilot list - is PilotGateTest.
beforeEach(function () {
    config(['services.zapier.enabled' => true]);
});

test('writable workspace members can create integrations with manage-integrations ability', function () {
    $owner = User::factory()->create();
    $workspace = createUserWorkspace($owner);
    $form = createForm($owner, $workspace, ['title' => 'First form']);

    $member = User::factory()->create();
    $member->workspaces()->sync([$workspace->id => ['role' => 'user']], false);
    Sanctum::actingAs($member, ['manage-integrations']);

    post(route('zapier.webhooks.store'), [
        'form_id' => $form->id,
        'hookUrl' => 'https://zapier.com/hook/member',
    ])->assertOk();

    assertDatabaseCount('form_integrations', 1);
});

test('readonly workspace members cannot create integrations', function () {
    $owner = User::factory()->create();
    $workspace = createUserWorkspace($owner);
    $form = createForm($owner, $workspace, ['title' => 'First form']);

    $readonlyUser = User::factory()->create();
    $readonlyUser->workspaces()->sync([$workspace->id => ['role' => 'readonly']], false);
    Sanctum::actingAs($readonlyUser, ['forms-write', 'manage-integrations']);

    post(route('zapier.webhooks.store'), [
        'form_id' => $form->id,
        'hookUrl' => 'https://zapier.com/hook/readonly',
    ])->assertForbidden();

    assertDatabaseCount('form_integrations', 0);
});

test('readonly workspace members cannot delete integrations', function () {
    $owner = User::factory()->create();
    $workspace = createUserWorkspace($owner);
    $form = createForm($owner, $workspace, ['title' => 'First form']);
    FormIntegration::factory()->for($form)->create([
        'integration_id' => 'zapier',
        'data' => ['hook_url' => $hookUrl = 'https://zapier.com/hook/readonly'],
    ]);

    $readonlyUser = User::factory()->create();
    $readonlyUser->workspaces()->sync([$workspace->id => ['role' => 'readonly']], false);
    Sanctum::actingAs($readonlyUser, ['manage-integrations']);

    delete(route('zapier.webhooks.destroy'), [
        'form_id' => $form->id,
        'hookUrl' => $hookUrl,
    ])->assertForbidden();

    assertDatabaseCount('form_integrations', 1);
});

test('readonly workspace members cannot poll submissions', function () {
    $owner = User::factory()->create();
    $workspace = createUserWorkspace($owner);
    $form = createForm($owner, $workspace, ['title' => 'First form']);

    $readonlyUser = User::factory()->create();
    $readonlyUser->workspaces()->sync([$workspace->id => ['role' => 'readonly']], false);
    Sanctum::actingAs($readonlyUser, ['manage-integrations']);

    $this->getJson(route('zapier.webhooks.poll', ['form_id' => $form->id]))
        ->assertForbidden();
});

test('create an integration', function () {
    $user = User::factory()->create();
    $workspace = createUserWorkspace($user);

    $form = createForm($user, $workspace, ['title' => 'First form']);

    Sanctum::actingAs(
        $user,
        ['manage-integrations']
    );

    $this->withoutExceptionHandling();
    $response = post(route('zapier.webhooks.store'), [
        'form_id' => $form->id,
        'hookUrl' => $hookUrl = 'https://zapier.com/hook/test'
    ])
        ->assertOk();

    assertDatabaseCount('form_integrations', 1);

    $integration = FormIntegration::first();

    assertEquals($form->id, $integration->form_id);
    assertEquals($hookUrl, $integration->data->hook_url);

    // The Zap keeps the row it owns, as Make's attach does.
    $response->assertExactJson([
        'id' => $integration->id,
        'form_id' => $form->id,
        'form_title' => 'First form',
        'hook_url' => $hookUrl,
    ]);
});

test('cannot create an integration without a corresponding ability', function () {
    $user = User::factory()->create();
    $workspace = createUserWorkspace($user);

    $form = createForm($user, $workspace, ['title' => 'First form']);

    Sanctum::actingAs($user);

    post(route('zapier.webhooks.store'), [

        'form_id' => $form->id,
        'hookUrl' => 'https://zapier.com/hook/test'
    ])
        ->assertForbidden();

    assertDatabaseCount('form_integrations', 0);
});

test('cannot create an integration with a private hook url', function () {
    $user = User::factory()->create();
    $workspace = createUserWorkspace($user);
    $form = createForm($user, $workspace, ['title' => 'First form']);

    Sanctum::actingAs($user, ['manage-integrations']);

    post(route('zapier.webhooks.store'), [
        'form_id' => $form->id,
        'hookUrl' => 'https://127.0.0.1/hook',
    ])->assertUnprocessable();

    assertDatabaseCount('form_integrations', 0);
});

test('cannot create an integration for another workspace with a valid ability', function () {
    $user = User::factory()->create();

    $user2 = User::factory()->create();
    $workspace = createUserWorkspace($user2);

    $form = createForm($user2, $workspace, ['title' => 'First form']);

    Sanctum::actingAs($user, ['manage-integrations']);

    // The token has the required ability, but the form belongs to a
    // different tenant. Per the 401/403/404 contract (403 = valid token,
    // wrong scope; 404 = cross-tenant concealment) this must be a 404, not
    // a 403 — the token must not be able to distinguish "form exists but
    // isn't yours" from "form doesn't exist".
    post(route('zapier.webhooks.store'), [

        'form_id' => $form->id,
        'hookUrl' => 'https://zapier.com/hook/test'
    ])
        ->assertNotFound();

    assertDatabaseCount('form_integrations', 0);
});

test('cannot delete an integration without a corresponding ability', function () {
    $user = User::factory()->create();
    $workspace = createUserWorkspace($user);
    $form = createForm($user, $workspace, ['title' => 'First form']);
    $integration = FormIntegration::factory()->for($form)->create([
        'integration_id' => 'zapier',
        'data' => ['hook_url' => $hookUrl = 'https://zapier.com/hook/test'],
    ]);

    Sanctum::actingAs($user);

    delete(route('zapier.webhooks.destroy'), [
        'form_id' => $form->id,
        'hookUrl' => $hookUrl,
    ])->assertForbidden();

    expect($integration->refresh()->deleted_at)->toBeNull();
});

test('cannot delete an integration for another workspace with a valid ability', function () {
    $user = User::factory()->create();
    $owner = User::factory()->create();
    $workspace = createUserWorkspace($owner);
    $form = createForm($owner, $workspace, ['title' => 'First form']);
    $integration = FormIntegration::factory()->for($form)->create([
        'integration_id' => 'zapier',
        'data' => ['hook_url' => $hookUrl = 'https://zapier.com/hook/test'],
    ]);

    Sanctum::actingAs($user, ['manage-integrations']);

    // Same cross-tenant concealment as the "create" case above: valid
    // ability, wrong tenant => 404, not 403.
    delete(route('zapier.webhooks.destroy'), [
        'form_id' => $form->id,
        'hookUrl' => $hookUrl,
    ])->assertNotFound();

    expect($integration->refresh()->deleted_at)->toBeNull();
});

test('cannot poll submissions without a corresponding ability', function () {
    $user = User::factory()->create();
    $workspace = createUserWorkspace($user);
    $form = createForm($user, $workspace, ['title' => 'First form']);

    Sanctum::actingAs($user);

    $this->getJson(route('zapier.webhooks.poll', ['form_id' => $form->id]))
        ->assertForbidden();
});

test('cannot poll submissions for another workspace with a valid ability', function () {
    $user = User::factory()->create();
    $owner = User::factory()->create();
    $workspace = createUserWorkspace($owner);
    $form = createForm($owner, $workspace, ['title' => 'First form']);

    Sanctum::actingAs($user, ['manage-integrations']);

    // Same cross-tenant concealment as the "create"/"delete" cases above:
    // valid ability, wrong tenant => 404, not 403.
    $this->getJson(route('zapier.webhooks.poll', ['form_id' => $form->id]))
        ->assertNotFound();
});

test('delete an integration', function () {
    $user = User::factory()->create();
    $workspace = createUserWorkspace($user);

    $form = createForm($user, $workspace, ['title' => 'First form']);

    Sanctum::actingAs(
        $user,
        ['manage-integrations']
    );

    $integration = FormIntegration::factory()
        ->for($form)
        ->create([
            'integration_id' => 'zapier',
            'data' => [
                'hook_url' => $hookUrl = 'https://zapier.com/hook/test'
            ]
        ]);

    assertDatabaseCount('form_integrations', 1);

    delete(route('zapier.webhooks.destroy'), [
        'form_id' => $form->id,
        'hookUrl' => $hookUrl,
    ])
        ->assertOk()
        ->assertExactJson(['removed' => 1]);

    assertSoftDeleted('form_integrations', ['id' => $integration->id]);
});

test('cannot delete an integration with an incorrect hook url', function () {
    $user = User::factory()->create();
    $workspace = createUserWorkspace($user);

    $form = createForm($user, $workspace, ['title' => 'First form']);

    Sanctum::actingAs(
        $user,
        ['manage-integrations']
    );

    $integration = FormIntegration::factory()
        ->for($form)
        ->create([
            'integration_id' => 'zapier',
            'data' => [
                'hook_url' => 'https://zapier.com/hook/test'
            ]
        ]);

    delete(route('zapier.webhooks.destroy'), [
        'form_id' => $form->id,
        'hookUrl' => 'https://google.com',
    ])
        ->assertOk()
        ->assertExactJson(['removed' => 0]);

    assertDatabaseCount('form_integrations', 1);
});

test('poll for the latest submission', function () {
    $user = User::factory()->create();
    $workspace = createUserWorkspace($user);
    $form = createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'title',
                'name' => 'Name',
                'type' => 'text',
                'hidden' => false,
                'required' => true,
                'logic' => [
                    'conditions' => null,
                    'actions' => [],
                ],
            ],
            [
                'id' => 'age',
                'name' => 'Age',
                'type' => 'number',
                'hidden' => false,
                'required' => true,
            ],
        ],
    ]);

    // Create a submission for the form
    $formData = $this->generateFormSubmissionData($form);

    $this->postJson(route('forms.answer', $form->slug), $formData)
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form submission accepted for processing.',
        ]);

    // Create a webhook integration for the form
    $integration = FormIntegration::factory()
        ->for($form)
        ->create([
            'integration_id' => 'zapier',
            'data' => [
                'hook_url' => 'https://zapier.com/hook/test'
            ]
        ]);

    Sanctum::actingAs($user, ['view', 'manage-integrations']);

    // Call the poll endpoint
    $response = $this->getJson(route('zapier.webhooks.poll', ['form_id' => $form->id]));

    // Assert the response status is OK
    $response->assertOk();

    // Decode the response data
    $responseData = $response->json()[0];
    $receivedData = collect($responseData['data'])->values()->pluck('value')->toArray();
    $answers = collect($form['properties'])
        ->pluck('id')
        ->mapWithKeys(fn ($id) => [$id => $formData[$id]])
        ->all();

    $this->assertEmpty(array_diff(array_values($answers), $receivedData));
});

test('make up a submission when polling without any submission', function () {
    $user = User::factory()->create();
    $workspace = createUserWorkspace($user);
    $form = createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'title',
                'name' => 'Name',
                'type' => 'text',
                'hidden' => false,
                'required' => true,
                'logic' => [
                    'conditions' => null,
                    'actions' => [],
                ],
            ],
            [
                'id' => 'age',
                'name' => 'Age',
                'type' => 'number',
                'hidden' => false,
                'required' => true,
            ],
        ],
    ]);

    // Create a webhook integration for the form
    $integration = FormIntegration::factory()
        ->for($form)
        ->create([
            'integration_id' => 'zapier',
            'data' => [
                'hook_url' => 'https://zapier.com/hook/test'
            ]
        ]);

    Sanctum::actingAs($user, ['view', 'manage-integrations']);

    // Call the poll endpoint
    $this->withoutExceptionHandling();
    $response = $this->getJson(route('zapier.webhooks.poll', ['form_id' => $form->id]));
    // Assert the response status is OK
    $response->assertOk();

    // Decode the response data
    $responseData = $response->json()[0];

    $this->assertNotEmpty($responseData['data']);
    $this->assertTrue(count($responseData['data']) == 2);
});
