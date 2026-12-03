<?php

use App\Events\Forms\FormSubmitted;
use App\Integrations\External\AutomationProvider;
use App\Integrations\Handlers\ActivepiecesIntegration;
use App\Integrations\Handlers\N8nIntegration;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormIntegrationsEvent;
use App\Models\User;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;

use function Pest\Laravel\assertDatabaseCount;
use function Pest\Laravel\assertSoftDeleted;
use function Pest\Laravel\deleteJson;
use function Pest\Laravel\getJson;
use function Pest\Laravel\postJson;

/*
|--------------------------------------------------------------------------
| Formy's n8n node and Activepieces piece
|--------------------------------------------------------------------------
|
| `/external/n8n/*` and `/external/activepieces/*` are what the connectors'
| "New Submission" trigger calls when a workflow is switched on and off
| (`integrations/n8n`, `integrations/activepieces`). Pinned here: a subscription
| is an ordinary row of the platform's own integration type, re-subscribing
| never doubles deliveries, unsubscribing touches nothing it does not own, a
| token learns nothing about forms outside its workspaces, and a correction to
| an existing response never reaches a trigger that promises a new one.
|
*/

dataset('connectors', [
    'n8n' => ['n8n'],
    'activepieces' => ['activepieces'],
]);

function connectorHook(string $provider, string $suffix = 'abc123'): string
{
    // example.com resolves to public addresses, which the public-URL rule
    // requires of every hook it accepts.
    return "https://example.com/{$provider}/webhook/{$suffix}";
}

function connectorRoute(string $provider, string $name): string
{
    return route("{$provider}.{$name}");
}

test('subscribing creates an active row of the platform\'s own type', function (string $provider) {
    $user = User::factory()->create();
    $form = createForm($user, createUserWorkspace($user));

    Sanctum::actingAs($user, ['manage-integrations']);

    $response = postJson(connectorRoute($provider, 'webhook.attach'), [
        'form_id' => $form->id,
        'hookUrl' => $hookUrl = connectorHook($provider),
        'workflow_url' => 'https://automations.example.com/workflow/42',
    ])->assertOk();

    $integration = FormIntegration::sole();

    expect($integration->integration_id)->toBe($provider)
        ->and($integration->status)->toBe(FormIntegration::STATUS_ACTIVE)
        ->and($integration->data->webhook_url)->toBe($hookUrl)
        ->and($integration->data->provider_url)->toBe('https://automations.example.com/workflow/42');

    $response->assertExactJson([
        'id' => $integration->id,
        'form_id' => $form->id,
        'form_title' => $form->title,
        'hook_url' => $hookUrl,
    ]);
})->with('connectors');

test('subscribing the same hook again updates the row instead of adding one', function (string $provider) {
    $user = User::factory()->create();
    $form = createForm($user, createUserWorkspace($user));

    Sanctum::actingAs($user, ['manage-integrations']);

    $payload = ['form_id' => $form->id, 'hookUrl' => connectorHook($provider, 'retried')];

    postJson(connectorRoute($provider, 'webhook.attach'), $payload)->assertOk();
    postJson(connectorRoute($provider, 'webhook.attach'), $payload + [
        'workflow_url' => 'https://automations.example.com/workflow/7',
    ])->assertOk();

    // A second row would deliver every submission twice, and the two would be
    // indistinguishable in the form's integrations list.
    assertDatabaseCount('form_integrations', 1);
    expect(FormIntegration::sole()->data->provider_url)->toBe('https://automations.example.com/workflow/7');
})->with('connectors');

test('subscribing again switches a subscription paused in Formy back on', function (string $provider) {
    $user = User::factory()->create();
    $form = createForm($user, createUserWorkspace($user));

    FormIntegration::factory()->for($form)->create([
        'integration_id' => $provider,
        'status' => FormIntegration::STATUS_INACTIVE,
        'data' => ['webhook_url' => $hookUrl = connectorHook($provider, 'paused')],
    ]);

    Sanctum::actingAs($user, ['manage-integrations']);

    postJson(connectorRoute($provider, 'webhook.attach'), [
        'form_id' => $form->id,
        'hookUrl' => $hookUrl,
    ])->assertOk();

    assertDatabaseCount('form_integrations', 1);
    expect(FormIntegration::sole()->status)->toBe(FormIntegration::STATUS_ACTIVE);
})->with('connectors');

test('unsubscribing removes only the platform\'s own row for that hook', function (string $provider) {
    $user = User::factory()->create();
    $form = createForm($user, createUserWorkspace($user));
    $sharedUrl = connectorHook($provider, 'shared');
    $other = $provider === 'n8n' ? 'activepieces' : 'n8n';

    // What an owner does today without a connector: point the plain Webhook
    // integration at the platform's webhook URL by hand.
    $handMade = FormIntegration::factory()->for($form)->create([
        'integration_id' => 'webhook',
        'data' => ['webhook_url' => $sharedUrl],
    ]);
    $otherPlatform = FormIntegration::factory()->for($form)->create([
        'integration_id' => $other,
        'data' => ['webhook_url' => $sharedUrl],
    ]);
    $owned = FormIntegration::factory()->for($form)->create([
        'integration_id' => $provider,
        'data' => ['webhook_url' => $sharedUrl],
    ]);

    Sanctum::actingAs($user, ['manage-integrations']);

    deleteJson(connectorRoute($provider, 'webhook.detach'), [
        'form_id' => $form->id,
        'hookUrl' => $sharedUrl,
    ])->assertOk()->assertExactJson(['removed' => 1]);

    // Soft deleted like every other removal, so its delivery history keeps
    // pointing at something.
    assertSoftDeleted($owned);
    expect(FormIntegration::find($handMade->id))->not->toBeNull()
        ->and(FormIntegration::find($otherPlatform->id))->not->toBeNull();
})->with('connectors');

test('unsubscribing a hook that is already gone succeeds', function (string $provider) {
    $user = User::factory()->create();
    $form = createForm($user, createUserWorkspace($user));

    Sanctum::actingAs($user, ['manage-integrations']);

    deleteJson(connectorRoute($provider, 'webhook.detach'), [
        'form_id' => $form->id,
        'hookUrl' => connectorHook($provider, 'never-existed'),
    ])->assertOk()->assertExactJson(['removed' => 0]);
})->with('connectors');

test('a private hook is refused on subscribe but a stored one can still be removed', function (string $provider) {
    $user = User::factory()->create();
    $form = createForm($user, createUserWorkspace($user));

    Sanctum::actingAs($user, ['manage-integrations']);

    postJson(connectorRoute($provider, 'webhook.attach'), [
        'form_id' => $form->id,
        'hookUrl' => 'https://127.0.0.1/webhook/abc',
    ])->assertUnprocessable()->assertJsonValidationErrors('hookUrl');

    assertDatabaseCount('form_integrations', 0);

    FormIntegration::factory()->for($form)->create([
        'integration_id' => $provider,
        'data' => ['webhook_url' => 'https://127.0.0.1/webhook/abc'],
    ]);

    deleteJson(connectorRoute($provider, 'webhook.detach'), [
        'form_id' => $form->id,
        'hookUrl' => 'https://127.0.0.1/webhook/abc',
    ])->assertOk()->assertExactJson(['removed' => 1]);
})->with('connectors');

test('a workflow link that is not http or https is refused', function (string $provider) {
    $user = User::factory()->create();
    $form = createForm($user, createUserWorkspace($user));

    Sanctum::actingAs($user, ['manage-integrations']);

    // Rendered as a link on the integration row.
    postJson(connectorRoute($provider, 'webhook.attach'), [
        'form_id' => $form->id,
        'hookUrl' => connectorHook($provider),
        'workflow_url' => 'javascript:alert(1)',
    ])->assertUnprocessable()->assertJsonValidationErrors('workflow_url');

    assertDatabaseCount('form_integrations', 0);
})->with('connectors');

test('the sample has the shape a delivery has', function (string $provider) {
    $user = User::factory()->create();
    $form = createForm($user, createUserWorkspace($user));

    Sanctum::actingAs($user, ['manage-integrations']);

    $generated = getJson(connectorRoute($provider, 'submissions.recent') . '?form_id=' . $form->id)
        ->assertOk()
        ->json();

    expect($generated)->toHaveCount(1)
        ->and($generated[0])->toHaveKeys(['form_id', 'form_title', 'form_slug', 'data'])
        ->and($generated[0])->not->toHaveKey('submission')
        ->and($generated[0])->not->toHaveKey('message')
        ->and($generated[0])->not->toHaveKey('submission_id');

    $submission = $form->submissions()->create([
        'data' => $this->generateFormSubmissionData($form),
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    $real = getJson(connectorRoute($provider, 'submissions.recent') . '?form_id=' . $form->id)
        ->assertOk()
        ->json();

    // A real response replaces the generated one at once and carries its id,
    // as a delivery does.
    expect($real[0]['submission_id'])->toBe($submission->id);
})->with('connectors');

test('a token without manage-integrations is refused', function (string $provider) {
    $user = User::factory()->create();
    $form = createForm($user, createUserWorkspace($user));

    Sanctum::actingAs($user, ['forms-read', 'forms-write', 'workspaces-read']);

    postJson(connectorRoute($provider, 'webhook.attach'), [
        'form_id' => $form->id,
        'hookUrl' => connectorHook($provider),
    ])->assertForbidden();

    deleteJson(connectorRoute($provider, 'webhook.detach'), [
        'form_id' => $form->id,
        'hookUrl' => connectorHook($provider),
    ])->assertForbidden();

    getJson(connectorRoute($provider, 'submissions.recent') . '?form_id=' . $form->id)->assertForbidden();

    assertDatabaseCount('form_integrations', 0);
})->with('connectors');

test('a form outside the token\'s workspaces answers like a form that does not exist', function (string $provider) {
    $owner = User::factory()->create();
    $form = createForm($owner, createUserWorkspace($owner));

    $outsider = User::factory()->create();
    createUserWorkspace($outsider);
    Sanctum::actingAs($outsider, ['manage-integrations']);

    $missingId = $form->id + 1000;

    foreach ([$form->id, $missingId] as $formId) {
        postJson(connectorRoute($provider, 'webhook.attach'), [
            'form_id' => $formId,
            'hookUrl' => connectorHook($provider),
        ])->assertNotFound();

        deleteJson(connectorRoute($provider, 'webhook.detach'), [
            'form_id' => $formId,
            'hookUrl' => connectorHook($provider),
        ])->assertNotFound();

        getJson(connectorRoute($provider, 'submissions.recent') . '?form_id=' . $formId)->assertNotFound();
    }

    assertDatabaseCount('form_integrations', 0);
})->with('connectors');

test('a read-only member cannot subscribe', function (string $provider) {
    $owner = User::factory()->create();
    $workspace = createUserWorkspace($owner);
    $form = createForm($owner, $workspace);

    $readonly = User::factory()->create();
    $readonly->workspaces()->sync([$workspace->id => ['role' => 'readonly']], false);
    Sanctum::actingAs($readonly, ['manage-integrations']);

    postJson(connectorRoute($provider, 'webhook.attach'), [
        'form_id' => $form->id,
        'hookUrl' => connectorHook($provider),
    ])->assertForbidden();

    assertDatabaseCount('form_integrations', 0);
})->with('connectors');

test('a subscription needs a form and a hook', function (string $provider) {
    $user = User::factory()->create();
    createUserWorkspace($user);

    Sanctum::actingAs($user, ['manage-integrations']);

    postJson(connectorRoute($provider, 'webhook.attach'), [])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['form_id', 'hookUrl']);
})->with('connectors');

test('the platforms map to their own integration types and handlers', function () {
    expect(AutomationProvider::N8n->integrationId())->toBe('n8n')
        ->and(AutomationProvider::N8n->hookUrlKey())->toBe('webhook_url')
        ->and(AutomationProvider::N8n->handler())->toBe(N8nIntegration::class)
        ->and(AutomationProvider::Activepieces->integrationId())->toBe('activepieces')
        ->and(AutomationProvider::Activepieces->hookUrlKey())->toBe('webhook_url')
        ->and(AutomationProvider::Activepieces->handler())->toBe(ActivepiecesIntegration::class)
        ->and(FormIntegration::getIntegration('n8n'))->not->toBeNull()
        ->and(FormIntegration::getIntegration('activepieces'))->not->toBeNull();
});

/*
| Deliveries
*/

dataset('connector handlers', [
    'n8n' => ['n8n', N8nIntegration::class],
    'activepieces' => ['activepieces', ActivepiecesIntegration::class],
]);

function connectorDelivery(string $provider, string $handler, bool $isEdit = false, bool $matchedExisting = false): FormIntegration
{
    $owner = User::factory()->create();
    $form = createForm($owner, createUserWorkspace($owner), [
        'properties' => [
            ['id' => 'name', 'name' => 'שם מלא', 'type' => 'text', 'hidden' => false, 'required' => true],
        ],
    ]);

    $integration = FormIntegration::factory()->for($form)->create([
        'integration_id' => $provider,
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => ['webhook_url' => connectorHook($provider, 'delivery')],
    ]);

    $event = new FormSubmitted($form, ['name' => 'Dana Cohen', 'submission_id' => 77], [], [], $isEdit, $matchedExisting);

    (new $handler($event, $integration->fresh(), ['name' => $provider]))->run();

    return $integration;
}

function lastConnectorEvent(FormIntegration $integration): FormIntegrationsEvent
{
    return FormIntegrationsEvent::where('integration_id', $integration->id)->latest('id')->firstOrFail();
}

test('a new response is sent once, in the automation shape, within ten seconds', function (string $provider, string $handler) {
    $timeouts = [];
    Http::fake(function (Request $request, array $options) use (&$timeouts) {
        $timeouts[] = $options['timeout'] ?? null;

        return Http::response(['message' => 'Workflow was started'], 200);
    });

    $integration = connectorDelivery($provider, $handler);

    Http::assertSent(function (Request $request) use ($provider) {
        $payload = $request->data();

        return $request->url() === connectorHook($provider, 'delivery')
            && $payload['submission_id'] === 77
            && $payload['data']['name']['value'] === 'Dana Cohen'
            && $payload['data']['name']['name'] === 'שם מלא'
            && !array_key_exists('submission', $payload)
            && !array_key_exists('message', $payload);
    });

    expect($timeouts)->toBe([10])
        ->and(lastConnectorEvent($integration)->status)->toBe(FormIntegrationsEvent::STATUS_SUCCESS);
})->with('connector handlers');

test('a correction to an existing response is not sent, and says why', function (string $provider, string $handler) {
    Http::fake();

    $integration = connectorDelivery($provider, $handler, isEdit: true);

    Http::assertNothingSent();
    expect(lastConnectorEvent($integration)->status)->toBe(FormIntegrationsEvent::STATUS_SKIPPED)
        ->and(lastConnectorEvent($integration)->data->reason)->toBe('automation_edit_not_sent');
})->with('connector handlers');

test('a submission saved onto the record it matches is still a new submission', function (string $provider, string $handler) {
    Http::fake([connectorHook($provider, 'delivery') => Http::response([], 200)]);

    $integration = connectorDelivery($provider, $handler, isEdit: true, matchedExisting: true);

    Http::assertSentCount(1);
    expect(lastConnectorEvent($integration)->status)->toBe(FormIntegrationsEvent::STATUS_SUCCESS);
})->with('connector handlers');
