<?php

namespace Tests\Feature\Admin\Backoffice;

use App\Http\Middleware\Authenticate;
use App\Http\Middleware\CheckUserIsBlocked;
use App\Http\Middleware\Evidence\EnsureEvidenceOperator;
use App\Http\Middleware\Evidence\RejectImpersonation;
use App\Http\Middleware\ImpersonationMiddleware;
use App\Http\Middleware\IsAdmin;
use App\Http\Middleware\TrackUserActivity;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Queue;

beforeEach(function () {
    config([
        'app.env' => 'production',
        'opnform.admin_emails' => ['admin-one@example.test', 'admin-two@example.test'],
        'opnform.moderator_emails' => ['moderator@example.test'],
    ]);
    Queue::fake();
    $this->freezeTime();
    $this->withMiddleware(ThrottleRequests::class);
});

it('allows 600 admin requests without consuming ordinary traffic and recovers after expiry', function () {
    $this->actingAs($this->createUser(['email' => 'admin-one@example.test']));

    expect(config('formy.throttle.admin_per_minute'))->toBe(600);

    for ($attempt = 1; $attempt <= 600; $attempt++) {
        $this->getJson('/admin/alerts/summary')
            ->assertSuccessful()
            ->assertHeader('X-RateLimit-Limit', '600')
            ->assertHeader('X-RateLimit-Remaining', (string) (600 - $attempt));
    }

    $this->getJson('/admin/alerts/summary')
        ->assertStatus(429)
        ->assertHeader('X-RateLimit-Limit', '600')
        ->assertHeader('X-RateLimit-Remaining', '0')
        ->assertHeader('Retry-After', '60');

    $this->getJson('/content/feature-flags')
        ->assertSuccessful()
        ->assertHeader('X-RateLimit-Limit', '600')
        ->assertHeader('X-RateLimit-Remaining', '599');
    $this->getJson('/moderator/search-users?q=')
        ->assertSuccessful()
        ->assertHeader('X-RateLimit-Limit', '600')
        ->assertHeader('X-RateLimit-Remaining', '599');

    $this->travel(61)->seconds();

    $this->getJson('/admin/alerts/summary')
        ->assertSuccessful()
        ->assertHeader('X-RateLimit-Remaining', '599');
});

it('retains an independent configured endpoint budget without exhausting the admin budget', function (string $path) {
    config(['formy.throttle.api_authenticated_per_minute' => 3]);
    $this->actingAs($this->createUser(['email' => 'admin-one@example.test']));

    for ($attempt = 1; $attempt <= 3; $attempt++) {
        $this->getJson($path)
            ->assertSuccessful()
            ->assertHeader('X-RateLimit-Limit', '3')
            ->assertHeader('X-RateLimit-Remaining', (string) (3 - $attempt));
    }

    $this->getJson($path)->assertStatus(429);
    $this->getJson('/admin/alerts/summary')
        ->assertSuccessful()
        ->assertHeader('X-RateLimit-Limit', '600')
        ->assertHeader('X-RateLimit-Remaining', '599');
})->with([
    'ordinary API traffic' => '/content/feature-flags',
    'moderator support traffic' => '/moderator/search-users?q=',
]);

it('honors the configured admin limit across endpoints and HTTP methods', function () {
    config(['formy.throttle.admin_per_minute' => 2]);
    $this->actingAs($this->createUser(['email' => 'admin-one@example.test']));

    $this->getJson('/admin/alerts/summary')
        ->assertSuccessful()
        ->assertHeader('X-RateLimit-Limit', '2')
        ->assertHeader('X-RateLimit-Remaining', '1');
    $this->getJson('/admin/overview')
        ->assertSuccessful()
        ->assertHeader('X-RateLimit-Remaining', '0');
    $this->postJson('/admin/email-templates/preview')->assertStatus(429);
});

it('keys the admin budget by account rather than IP', function () {
    config(['formy.throttle.admin_per_minute' => 1]);
    $first = $this->createUser(['email' => 'admin-one@example.test']);
    $second = $this->createUser(['email' => 'admin-two@example.test']);
    $this->withServerVariables(['REMOTE_ADDR' => '203.0.113.50']);

    $this->actingAs($first)->getJson('/admin/alerts/summary')->assertSuccessful();
    $this->getJson('/admin/alerts/summary')->assertStatus(429);

    $this->actingAs($second)->getJson('/admin/alerts/summary')->assertSuccessful();

    $this->withServerVariables(['REMOTE_ADDR' => '203.0.113.51']);
    $this->actingAs($first)->getJson('/admin/alerts/summary')->assertStatus(429);
});

it('keeps a finite positive budget when the configured limit is nonpositive', function (int $limit) {
    config(['formy.throttle.admin_per_minute' => $limit]);
    $this->actingAs($this->createUser(['email' => 'admin-one@example.test']));

    $this->getJson('/admin/alerts/summary')
        ->assertSuccessful()
        ->assertHeader('X-RateLimit-Limit', '1');
    $this->getJson('/admin/alerts/summary')->assertStatus(429);
})->with([0, -1]);

it('still rejects unauthenticated and non-admin callers', function (?string $email, int $status) {
    if ($email !== null) {
        $this->actingAs($this->createUser(['email' => $email]));
    }

    $this->getJson('/admin/alerts/summary')->assertStatus($status);
    $this->postJson('/admin/email-templates/preview')->assertStatus($status);
})->with([
    'guest' => [null, 401],
    'ordinary user' => ['member@example.test', 403],
    'moderator only' => ['moderator@example.test', 403],
]);

it('replaces only the general throttle on every admin route and preserves its guards', function () {
    $router = app('router');
    $routes = collect($router->getRoutes()->getRoutes());
    $adminRoutes = $routes->filter(fn ($route) => str_starts_with($route->uri(), 'admin/'));
    $moderatorRoutes = $routes->filter(fn ($route) => str_starts_with($route->uri(), 'moderator/'));

    expect($adminRoutes)->not->toBeEmpty();
    expect($moderatorRoutes)->not->toBeEmpty();

    foreach ($adminRoutes as $route) {
        // The signing-service console also admits the configured emergency
        // contact (pause, notices, incident notice only), so it is guarded by
        // the evidence operator gate instead of IsAdmin; see
        // ops/signing-service/architecture.md section 8.
        $operatorGate = str_starts_with($route->uri(), 'admin/signing-service/')
            ? [EnsureEvidenceOperator::class, RejectImpersonation::class]
            : [IsAdmin::class];

        expect($route->excludedMiddleware())->toBe(['throttle:formy.api']);
        expect($router->gatherRouteMiddleware($route))
            ->toContain(
                ThrottleRequests::class . ':formy.admin',
                Authenticate::class . ':api',
                CheckUserIsBlocked::class,
                ImpersonationMiddleware::class,
                TrackUserActivity::class,
                ...$operatorGate,
            )
            ->not->toContain(ThrottleRequests::class . ':formy.api');
    }

    foreach ($moderatorRoutes as $route) {
        expect($router->gatherRouteMiddleware($route))
            ->toContain(ThrottleRequests::class . ':formy.api')
            ->not->toContain(ThrottleRequests::class . ':formy.admin');
    }
});
