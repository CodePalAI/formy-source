<?php

use App\Models\User;
use App\Models\UserPageView;
use App\Service\Activity\PageActivity;
use Illuminate\Support\Carbon;

/**
 * The page heartbeat behind the admin console's current page and page history.
 *
 * Every signed-in account is recorded, whatever it chose in the cookie banner;
 * signed-out visitors and impersonated sessions never are.
 */
function pageBeat(mixed $test, array $payload = [], array $headers = [])
{
    return $test->withHeaders($headers)->postJson(route('user.page-activity'), array_merge([
        'path' => '/forms/[slug]/edit',
        'route' => 'forms-slug-edit',
        'tab' => 'tab-0000000001',
    ], $payload));
}

it('records the page pattern a signed-in tab is on', function () {
    $user = $this->actingAsUser();

    pageBeat($this)->assertNoContent();

    $view = UserPageView::sole();
    expect($view->user_id)->toBe($user->id)
        ->and($view->path)->toBe('/forms/[slug]/edit')
        ->and($view->route)->toBe('forms-slug-edit')
        ->and($view->tab_id)->toBe('tab-0000000001');
});

it('records people who declined analytics and marketing cookies', function () {
    $user = $this->actingAsUser();
    $declined = urlencode(json_encode(['version' => 1, 'analytics' => false, 'marketing' => false]));

    pageBeat($this, [], [
        'x-formy-marketing-consent' => 'denied',
        'Cookie' => "formy_cookie_consent={$declined}",
    ])->assertNoContent()->assertCookieMissing('formy_cookie_consent');

    expect(UserPageView::where('user_id', $user->id)->count())->toBe(1);
});

it('stretches one row while the tab stays on a page and opens a new one when it moves', function () {
    $user = $this->actingAsUser();
    // Forward from the sign-in, never back: a token issued "in the future" is
    // unreadable, and the controller treats unreadable claims as impersonation.
    $start = now()->addMinute()->startOfSecond();
    $this->travelTo($start);

    pageBeat($this)->assertNoContent();
    $this->travelTo($start->copy()->addMinute());
    pageBeat($this)->assertNoContent();
    $this->travelTo($start->copy()->addMinutes(2));
    pageBeat($this, ['path' => '/home', 'route' => 'home'])->assertNoContent();

    $views = UserPageView::where('user_id', $user->id)->orderBy('id')->get();
    expect($views)->toHaveCount(2)
        ->and($views[0]->path)->toBe('/forms/[slug]/edit')
        ->and($views[0]->started_at->equalTo($start))->toBeTrue()
        ->and($views[0]->last_seen_at->equalTo($start->copy()->addMinute()))->toBeTrue()
        ->and($views[1]->path)->toBe('/home');
});

it('starts a new visit after a long gap on the same page', function () {
    $user = $this->actingAsUser();
    // Forward from the sign-in, never back: a token issued "in the future" is
    // unreadable, and the controller treats unreadable claims as impersonation.
    $start = now()->addMinute()->startOfSecond();
    $this->travelTo($start);
    pageBeat($this)->assertNoContent();

    $this->travelTo($start->copy()->addSeconds(PageActivity::MERGE_SECONDS + 1));
    pageBeat($this)->assertNoContent();

    expect(UserPageView::where('user_id', $user->id)->count())->toBe(2);
});

it('keeps two open tabs apart', function () {
    $user = $this->actingAsUser();

    pageBeat($this)->assertNoContent();
    pageBeat($this, ['tab' => 'tab-0000000002', 'path' => '/home', 'route' => 'home'])->assertNoContent();
    pageBeat($this)->assertNoContent();
    pageBeat($this, ['tab' => 'tab-0000000002', 'path' => '/home', 'route' => 'home'])->assertNoContent();

    expect(UserPageView::where('user_id', $user->id)->count())->toBe(2);
});

it('is not activity: it moves neither last seen nor presence', function () {
    $user = $this->actingAsUser();
    User::query()->whereKey($user->id)->update(['last_seen_at' => null, 'last_present_at' => null]);

    pageBeat($this)->assertNoContent();

    $fresh = $user->fresh();
    expect($fresh->last_seen_at)->toBeNull()
        ->and($fresh->last_present_at)->toBeNull();
});

it('never records a signed-out visitor', function () {
    pageBeat($this)->assertUnauthorized();

    expect(UserPageView::count())->toBe(0);
});

it('never records an impersonated session', function (array $claims, int $status) {
    $user = User::factory()->create();
    $token = auth('api')->claims($claims)->login($user);

    pageBeat($this, [], ['Authorization' => "Bearer {$token}"])->assertStatus($status);

    expect(UserPageView::count())->toBe(0);
})->with([
    // Acknowledged and dropped, so the impersonating tab sees nothing.
    'admin' => [['admin_impersonating' => true, 'impersonator_id' => 999], 204],
    // ImpersonationMiddleware's route allowlist turns a moderator away first.
    'moderator' => [['impersonating' => true, 'impersonator_id' => 999], 403],
]);

it('refuses anything that is not a route pattern', function (array $payload) {
    $this->actingAsUser();

    pageBeat($this, $payload)->assertUnprocessable();

    expect(UserPageView::count())->toBe(0);
})->with([
    'query string' => [['path' => '/forms/abc?token=secret']],
    'fragment' => [['path' => '/forms/abc#x']],
    'encoded value' => [['path' => '/password/reset/a%2Fb']],
    'full address' => [['path' => 'https://formy.co.il/home']],
    'missing path' => [['path' => null]],
    'odd route name' => [['route' => 'home page']],
    'odd tab id' => [['tab' => 'short']],
]);

it('erases history past retention and keeps the rest', function () {
    $user = User::factory()->create();
    $now = Carbon::parse('2026-11-01 10:00:00');
    $this->travelTo($now);

    UserPageView::create([
        'user_id' => $user->id, 'path' => '/home', 'route' => 'home',
        'started_at' => $now->copy()->subDays(PageActivity::RETENTION_DAYS + 1),
        'last_seen_at' => $now->copy()->subDays(PageActivity::RETENTION_DAYS + 1),
    ]);
    UserPageView::create([
        'user_id' => $user->id, 'path' => '/settings', 'route' => 'settings',
        'started_at' => $now->copy()->subDay(), 'last_seen_at' => $now->copy()->subDay(),
    ]);

    $this->artisan('activity:prune-pages')->expectsOutput('Deleted 1 page row(s).')->assertSuccessful();

    expect(UserPageView::pluck('path')->all())->toBe(['/settings']);
});
