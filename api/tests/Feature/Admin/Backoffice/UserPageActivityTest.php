<?php

namespace Tests\Feature\Admin\Backoffice;

use App\Models\User;
use App\Models\UserPageView;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Config;

function pageActivityAdmin(): User
{
    Config::set('opnform.admin_emails', ['page-activity-admin@example.com']);

    return User::factory()->create(['email' => 'page-activity-admin@example.com']);
}

function pageView(User $user, string $path, Carbon $started, Carbon $lastSeen, string $tab = 'tab-0000000001'): UserPageView
{
    return UserPageView::create([
        'user_id' => $user->id,
        'tab_id' => $tab,
        'path' => $path,
        'route' => trim(str_replace(['/', '[', ']'], ['-', '', ''], $path), '-') ?: 'index',
        'started_at' => $started,
        'last_seen_at' => $lastSeen,
    ]);
}

it('shows the page each listed account is on right now', function () {
    $admin = pageActivityAdmin();
    $now = Carbon::parse('2026-11-01 10:00:00');
    $this->travelTo($now);

    $editing = User::factory()->create(['email' => 'editing@example.com']);
    pageView($editing, '/home', $now->copy()->subMinutes(20), $now->copy()->subMinutes(10));
    pageView($editing, '/forms/[slug]/edit', $now->copy()->subMinutes(9), $now->copy()->subSeconds(30));

    $gone = User::factory()->create(['email' => 'gone@example.com']);
    pageView($gone, '/home', $now->copy()->subHour(), $now->copy()->subMinutes(6));

    User::factory()->create(['email' => 'never@example.com']);

    $rows = collect($this->actingAs($admin)
        ->getJson('/admin/users?per_page=100')
        ->assertSuccessful()
        ->json('data'))->keyBy('email');

    expect($rows['editing@example.com']['current_page'])->toBe([
        'path' => '/forms/[slug]/edit',
        'route' => 'forms-slug-edit',
        'started_at' => $now->copy()->subMinutes(9)->toIso8601String(),
        'last_seen_at' => $now->copy()->subSeconds(30)->toIso8601String(),
    ]);
    // Present as an explicit null, never absent.
    expect($rows['gone@example.com'])->toHaveKey('current_page')
        ->and($rows['gone@example.com']['current_page'])->toBeNull()
        ->and($rows['never@example.com']['current_page'])->toBeNull();
});

it('includes the current page on the single-account read', function () {
    $admin = pageActivityAdmin();
    $user = User::factory()->create();
    pageView($user, '/settings/account', now()->subMinute(), now());

    $this->actingAs($admin)
        ->getJson("/admin/users/{$user->id}")
        ->assertSuccessful()
        ->assertJsonPath('data.current_page.path', '/settings/account');
});

it('lists an account\'s recent pages, newest first', function () {
    $admin = pageActivityAdmin();
    $now = Carbon::parse('2026-11-01 10:00:00');
    $this->travelTo($now);

    $user = User::factory()->create();
    pageView($user, '/home', $now->copy()->subHours(2), $now->copy()->subHours(2)->addMinutes(3));
    pageView($user, '/forms/[slug]/show/submissions', $now->copy()->subHour(), $now->copy()->subMinutes(50));
    pageView($user, '/forms/[slug]/edit', $now->copy()->subMinutes(2), $now->copy()->subSeconds(20));
    pageView($user, '/pricing', $now->copy()->subDays(40), $now->copy()->subDays(40));
    pageView(User::factory()->create(), '/templates', $now->copy()->subMinute(), $now);

    $response = $this->actingAs($admin)
        ->getJson("/admin/users/{$user->id}/pages")
        ->assertSuccessful()
        ->assertHeader('Cache-Control', 'no-store, private');

    expect($response->json('current.path'))->toBe('/forms/[slug]/edit')
        ->and(collect($response->json('pages'))->pluck('path')->all())->toBe([
            '/forms/[slug]/edit',
            '/forms/[slug]/show/submissions',
            '/home',
        ])
        ->and($response->json('retention_days'))->toBe(30);
});

it('reports no current page once the tab has gone quiet', function () {
    $admin = pageActivityAdmin();
    $user = User::factory()->create();
    pageView($user, '/home', now()->subHour(), now()->subMinutes(6));

    $this->actingAs($admin)
        ->getJson("/admin/users/{$user->id}/pages")
        ->assertSuccessful()
        ->assertJsonPath('current', null)
        ->assertJsonCount(1, 'pages');
});

it('keeps page history admin-only', function () {
    $user = User::factory()->create();
    $other = User::factory()->create();

    $this->actingAs($other)->getJson("/admin/users/{$user->id}/pages")->assertForbidden();
    auth()->forgetGuards();
    $this->getJson("/admin/users/{$user->id}/pages")->assertUnauthorized();
});
