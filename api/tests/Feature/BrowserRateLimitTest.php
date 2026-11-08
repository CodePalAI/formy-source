<?php

use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\Forms\FormSubmission;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;

beforeEach(function () {
    config(['app.env' => 'production']);
    Queue::fake()->except([StoreFormSubmissionJob::class]);
    Http::preventStrayRequests();
    $this->freezeTime();
    $this->withMiddleware(ThrottleRequests::class);
});

it('allows the full 600 request endpoint budget and recovers after expiry', function (bool $authenticated) {
    if ($authenticated) {
        $this->actingAs($this->createUser());
    }

    for ($attempt = 1; $attempt <= 600; $attempt++) {
        $this->getJson('/content/feature-flags')
            ->assertOk()
            ->assertHeader('X-RateLimit-Limit', '600')
            ->assertHeader('X-RateLimit-Remaining', (string) (600 - $attempt));
    }
    $this->getJson('/content/feature-flags')
        ->assertStatus(429)
        ->assertHeader('Retry-After', '60')
        ->assertHeader('X-RateLimit-Remaining', '0');

    // An exhausted read endpoint must not lock the user out of other actions.
    if ($authenticated) {
        $this->postJson('/user/presence')->assertNoContent();
    } else {
        $this->postJson('/login')->assertUnprocessable();
    }

    $this->travel(61)->seconds();
    $this->getJson('/content/feature-flags')->assertOk()->assertHeader('X-RateLimit-Remaining', '599');
})->with(['account' => true, 'guest' => false]);

it('uses separate account budgets behind one IP and does not reset them after an IP change', function () {
    config(['formy.throttle.api_authenticated_per_minute' => 1]);
    $first = $this->createUser();
    $second = $this->createUser();
    $this->withServerVariables(['REMOTE_ADDR' => '203.0.113.50']);

    $this->actingAs($first)->getJson('/content/feature-flags')->assertOk();
    $this->getJson('/content/feature-flags')->assertStatus(429);
    $this->actingAs($second)->getJson('/content/feature-flags')->assertOk();

    $this->withServerVariables(['REMOTE_ADDR' => '203.0.113.51']);
    $this->actingAs($first)->getJson('/content/feature-flags')->assertStatus(429);
});

it('uses the forwarded client IP rather than sharing one load balancer bucket', function () {
    config(['formy.throttle.api_guest_per_minute' => 1]);
    $this->withServerVariables(['REMOTE_ADDR' => '10.0.0.10']);

    $this->withHeader('X-Forwarded-For', '203.0.113.60')->getJson('/content/feature-flags')->assertOk();
    $this->getJson('/content/feature-flags')->assertStatus(429);
    $this->withHeader('X-Forwarded-For', '203.0.113.61')->getJson('/content/feature-flags')->assertOk();
});

it('does not reset a budget by changing route parameters or query strings', function () {
    config(['formy.throttle.api_guest_per_minute' => 2]);

    $this->getJson('/forms/missing-one?x=1')->assertNotFound();
    $this->getJson('/forms/missing-two?x=2')->assertNotFound();
    $this->getJson('/forms/missing-three?x=3')->assertStatus(429);
    $this->getJson('/content/feature-flags')->assertOk();
});

it('isolates writes from reads while HEAD shares the GET budget', function () {
    config(['formy.throttle.api_guest_per_minute' => 1]);
    Route::middleware('api')->group(function () {
        Route::get('/rate-limit-test/{id}', fn () => response()->json(['ok' => true]));
        Route::put('/rate-limit-test/{id}', fn () => response()->json(['ok' => true]));
    });

    $this->getJson('/rate-limit-test/1')->assertOk();
    $this->head('/rate-limit-test/2')->assertStatus(429);
    $this->putJson('/rate-limit-test/1')->assertOk();
    $this->putJson('/rate-limit-test/2')->assertStatus(429);
});

it('keeps each configured browser limit positive', function (string $profile, int $limit) {
    config(['formy.throttle.api_' . $profile . '_per_minute' => $limit]);
    if ($profile === 'authenticated') {
        $this->actingAs($this->createUser());
    }

    $this->getJson('/content/feature-flags')->assertOk()->assertHeader('X-RateLimit-Limit', '1');
    $this->getJson('/content/feature-flags')->assertStatus(429);
})->with(['authenticated', 'guest'])->with([0, -1]);

it('can complete a real submission after validation and autosave budgets are exhausted', function () {
    $user = $this->actingAsBusinessUser();
    $fieldId = (string) Str::uuid();
    $form = $this->createForm($user, $this->createUserWorkspace($user), [
        'enable_partial_submissions' => true,
        'properties' => [['id' => $fieldId, 'name' => 'Name', 'type' => 'text', 'required' => true]],
    ]);
    $this->actingAsGuest();
    config(['formy.throttle.api_guest_per_minute' => 3]);
    $url = route('forms.answer', $form->slug);
    $data = [$fieldId => 'A respondent'];
    $precognition = ['Precognition' => 'true', 'Precognition-Validate-Only' => $fieldId];

    for ($attempt = 0; $attempt < 3; $attempt++) {
        $this->postJson($url, $data, $precognition)->assertNoContent();
    }
    $this->postJson($url, $data, $precognition)->assertStatus(429);

    $draft = $this->postJson($url, $data + [
        'is_partial' => true,
        'expected_form_revision' => $form->fresh()->definition_revision,
    ])->assertSuccessful();
    $data['submission_hash'] = $draft->json('submission_hash');
    $data['expected_submission_revision'] = $form->submissions()->sole()->submission_revision;
    expect($data['submission_hash'])->not->toBeEmpty();
    for ($attempt = 0; $attempt < 2; $attempt++) {
        $this->postJson($url, $data + [
            'is_partial' => true,
            'expected_form_revision' => $form->fresh()->definition_revision,
        ])->assertSuccessful();
        $data['expected_submission_revision'] = $form->submissions()->sole()->submission_revision;
    }
    $this->postJson($url, $data + [
        'is_partial' => true,
        'expected_form_revision' => $form->fresh()->definition_revision,
    ])->assertStatus(429);

    $this->postJson($url, $data + [
        'expected_form_revision' => $form->fresh()->definition_revision,
    ])->assertSuccessful();
    $submission = $form->submissions()->sole();
    expect($submission->status)->toBe(FormSubmission::STATUS_COMPLETED);
    expect($submission->data[$fieldId])->toBe('A respondent');
});

it('retains the separate 60 request external API limit', function () {
    Sanctum::actingAs($this->createUser(), ['*']);

    for ($attempt = 0; $attempt < 60; $attempt++) {
        $this->getJson('/external/zapier/validate')->assertSuccessful()->assertHeader('X-RateLimit-Limit', '60');
    }
    $this->getJson('/external/zapier/validate')->assertStatus(429)->assertHeader('Retry-After', '60');
    $this->getJson('/content/feature-flags')->assertOk();
});

it('exposes the rate limit window to cross-origin clients', function (bool $devCors) {
    config([
        'formy.throttle.api_guest_per_minute' => 1,
        'app.dev_cors' => $devCors,
        'app.dev_cors_origins' => ['https://forms.example.test'],
    ]);
    $this->withHeader('Origin', 'https://forms.example.test')->getJson('/content/feature-flags')->assertOk();
    $response = $this->getJson('/content/feature-flags')->assertStatus(429)->assertHeader('Retry-After', '60');

    $exposed = array_map('trim', explode(',', strtolower($response->headers->get('Access-Control-Expose-Headers'))));
    expect($exposed)->toContain('retry-after', 'x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset');
})->with([false, true]);
