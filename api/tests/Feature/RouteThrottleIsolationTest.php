<?php

use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Queue;

/**
 * Guards against the recurring "unnamed throttle shares the global bucket" bug.
 *
 * The browser API now uses a named limiter. Numeric action limiters still
 * need prefixes: without them they share a counter across unrelated actions,
 * and stacked minute/hour windows increment the same counter twice.
 *
 * Every stacked limiter must therefore pass a third "prefix" argument (or use a
 * named RateLimiter, which Laravel namespaces by limiter name).
 */
beforeEach(function () {
    config(['app.env' => 'production']);
    Queue::fake();
});

it('keeps AI form generation separate from normal API traffic', function () {
    $this->actingAsProUser();
    $this->withMiddleware(ThrottleRequests::class);

    // A dashboard/editor page makes well over four ordinary API calls before
    // the user ever clicks "generate".
    for ($request = 0; $request < 6; $request++) {
        $this->getJson('/content/feature-flags')->assertSuccessful();
    }

    $this->postJson(route('forms.ai.generate'), [
        'form_prompt' => 'טופס יצירת קשר עם שם, אימייל וטלפון.',
    ])->assertSuccessful();

    $this->postJson(route('forms.ai.generate-fields'), [
        'fields_prompt' => 'הוסיפו שדה כתובת ושדה עיר.',
    ])->assertSuccessful();
});

it('still enforces the AI generation budget once it is genuinely exhausted', function () {
    $this->actingAsProUser();
    $this->withMiddleware(ThrottleRequests::class);

    for ($attempt = 0; $attempt < 4; $attempt++) {
        $this->postJson(route('forms.ai.generate'), [
            'form_prompt' => "טופס מספר {$attempt} עם שדות בסיסיים.",
        ])->assertSuccessful();
    }

    $this->postJson(route('forms.ai.generate'), [
        'form_prompt' => 'טופס נוסף שאמור להיחסם.',
    ])->assertStatus(429);
});

it('keeps pro-offer acceptance separate from normal API traffic', function () {
    $this->withMiddleware(ThrottleRequests::class);
    $server = ['REMOTE_ADDR' => '203.0.113.30'];

    for ($request = 0; $request < 6; $request++) {
        $this->withServerVariables($server)
            ->getJson('/content/feature-flags')
            ->assertSuccessful();
    }

    // An unknown token 404s, which is enough to prove the request was not
    // rejected by the rate limiter before reaching the controller.
    $this->withServerVariables($server)
        ->getJson(route('pro-offers.show', ['token' => 'non-existent-token']))
        ->assertStatus(404);
});

it('requires a named or explicitly prefixed limiter on every registered route', function () {
    $router = app('router');
    $checked = 0;

    foreach ($router->getRoutes() as $route) {
        foreach ($router->gatherRouteMiddleware($route) as $middleware) {
            $prefix = ThrottleRequests::class . ':';
            if (! str_starts_with($middleware, $prefix)) {
                continue;
            }

            $parameters = explode(',', substr($middleware, strlen($prefix)));
            if (is_numeric($parameters[0])) {
                expect($parameters[2] ?? '', $route->uri() . ' uses an unprefixed throttle')
                    ->not->toBe('');
            } else {
                expect(\Illuminate\Support\Facades\RateLimiter::limiter($parameters[0]))
                    ->toBeCallable();
            }
            $checked++;
        }
    }

    expect($checked)->toBeGreaterThan(100);
});

it('does not let presence or Sheets actions spend each others budgets', function () {
    $user = $this->actingAsProUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    $this->withMiddleware(ThrottleRequests::class);
    $this->freezeTime();

    for ($attempt = 0; $attempt < 30; $attempt++) {
        $this->getJson('/content/feature-flags')->assertOk();
    }
    for ($attempt = 0; $attempt < 20; $attempt++) {
        $this->postJson('/user/presence')->assertNoContent();
    }
    $this->postJson('/user/presence')->assertStatus(429)->assertHeader('Retry-After', '60');

    $session = route('open.forms.integrations.google-sheets.picker-session', $form);
    $selection = route('open.forms.integrations.google-sheets.picker-selection', $form);
    for ($attempt = 0; $attempt < 20; $attempt++) {
        // Invalid input reaches the real request validator without calling Google.
        $this->postJson($session)->assertUnprocessable()->assertJsonValidationErrors('oauth_id');
    }
    $this->postJson($session)->assertStatus(429);
    $this->postJson($selection)->assertUnprocessable()->assertJsonValidationErrors('oauth_id');

    $columns = "/open/forms/{$form->id}/integrations/999999/sheets-columns";
    for ($attempt = 0; $attempt < 10; $attempt++) {
        $this->getJson($columns . '/preflight')->assertNotFound();
    }
    $this->postJson($columns . '/recheck')->assertStatus(429);
    $this->getJson('/content/feature-flags')->assertOk();
});
