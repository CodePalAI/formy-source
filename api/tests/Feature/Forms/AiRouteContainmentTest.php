<?php

use App\Models\Forms\AI\AiFormCompletion;
use App\Models\User;
use App\Service\AI\AiRequestLimits;
use Illuminate\Support\Facades\Queue;

it('keeps every current AI route behind the author authentication boundary', function () {
    $routes = collect(app('router')->getRoutes()->getRoutes())
        ->filter(fn ($route) => str_starts_with((string) $route->getName(), 'forms.ai.'));

    expect($routes->map(fn ($route) => $route->getName())->sort()->values()->all())->toBe([
        'forms.ai.attachments.store',
        'forms.ai.chat',
        'forms.ai.generate',
        'forms.ai.generate-fields',
        'forms.ai.generate-formula',
        'forms.ai.notifications.store',
        'forms.ai.origin',
        'forms.ai.read-document',
        'forms.ai.show',
        'forms.ai.usage',
    ]);

    foreach ($routes as $route) {
        expect($route->gatherMiddleware())
            ->toContain('resolve.actor')
            ->toContain('auth.multi');
    }
});

it('rejects a guest before every current AI operation', function (
    string $method,
    string $routeName,
    array $routeParameters,
    array $payload
) {
    $url = route($routeName, $routeParameters);
    $response = $method === 'GET'
        ? $this->getJson($url)
        : $this->postJson($url, $payload);

    $response->assertUnauthorized();
})->with([
    'whole form' => ['POST', 'forms.ai.generate', [], ['form_prompt' => 'contact form']],
    'paper document' => ['POST', 'forms.ai.read-document', [], []],
    'usage' => ['GET', 'forms.ai.usage', [], []],
    'completion' => ['GET', 'forms.ai.show', ['aiFormCompletion' => 1], []],
    'fields' => ['POST', 'forms.ai.generate-fields', [], ['fields_prompt' => 'phone']],
    'notifications' => ['POST', 'forms.ai.notifications.store', ['form' => 1], []],
    'formula' => ['POST', 'forms.ai.generate-formula', [], ['formula_prompt' => 'sum']],
    'chat' => ['POST', 'forms.ai.chat', [], []],
    'attachment' => ['POST', 'forms.ai.attachments.store', [], []],
    'origin' => ['GET', 'forms.ai.origin', ['form' => 1], []],
]);

it('does not expose AI to a guest when pricing policy is disabled', function () {
    config([
        'app.self_hosted' => true,
        'formy.pricing_enabled' => false,
        'services.openai.api_key' => 'configured-key',
    ]);

    $this->postJson(route('forms.ai.generate'), [
        'form_prompt' => 'contact form',
    ])->assertUnauthorized();
});

it('lets a resolved local actor use authenticated AI routes without JWT', function () {
    Queue::fake();

    $user = User::factory()->create(['email' => 'local@formy.test']);
    $this->createUserWorkspace($user);

    config([
        'formy.actor_provider' => 'local',
        'formy.local_actor.email' => $user->email,
        'formy.pricing_enabled' => false,
    ]);

    $response = $this->postJson(route('forms.ai.generate'), [
        'form_prompt' => 'טופס יצירת קשר',
    ])->assertSuccessful();

    expect(AiFormCompletion::findOrFail($response->json('ai_form_completion_id'))->user_id)
        ->toBe($user->id);
});

it('rejects prompts above the deployment safety ceiling', function () {
    $this->actingAsProUser();

    $this->postJson(route('forms.ai.generate'), [
        'form_prompt' => str_repeat('a', AiRequestLimits::MAX_PROMPT_CHARS + 1),
    ])->assertUnprocessable()
        ->assertJsonValidationErrors('form_prompt');
});

it('rejects oversized editor structures before persisting an AI completion', function () {
    $this->actingAsProUser();

    $this->postJson(route('forms.ai.generate-fields'), [
        'fields_prompt' => 'add one field',
        'current_form_structure' => [
            'properties' => [[
                'id' => 'field-1',
                'name' => 'Existing field',
                'type' => 'text',
                'padding' => str_repeat('x', AiRequestLimits::MAX_FORM_STRUCTURE_BYTES),
            ]],
        ],
    ])->assertUnprocessable()
        ->assertJsonValidationErrors('current_form_structure');

    expect(AiFormCompletion::query()->count())->toBe(0);
});

it('rejects undeclared generation parameters', function () {
    $this->actingAsProUser();

    $this->postJson(route('forms.ai.generate'), [
        'form_prompt' => 'contact form',
        'generation_params' => [
            'presentation_style' => 'classic',
            'unbounded_provider_option' => true,
        ],
    ])->assertUnprocessable()
        ->assertJsonValidationErrors('generation_params');
});

it('accepts who chose the presentation style, and only the known sources', function () {
    $this->actingAsProUser();

    $this->postJson(route('forms.ai.generate'), [
        'form_prompt' => 'contact form',
        'generation_params' => [
            'presentation_style' => 'classic',
            'presentation_style_source' => 'operator',
        ],
    ])->assertUnprocessable()
        ->assertJsonValidationErrors('generation_params.presentation_style_source');
});
