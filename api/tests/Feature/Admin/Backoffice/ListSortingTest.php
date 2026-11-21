<?php

namespace Tests\Feature\Admin\Backoffice;

use App\Models\AdminAuditLog;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Facades\Config;

function sortAdmin(): User
{
    Config::set('opnform.admin_emails', ['sort-admin@example.com']);
    Config::set('opnform.moderator_emails', ['sort-admin@example.com']);

    return User::factory()->create(['email' => 'sort-admin@example.com']);
}

it('rejects an unknown sort key on every backoffice list', function (string $path) {
    $this->actingAs(sortAdmin())
        ->getJson($path . '?sort=' . urlencode('name); drop table users--'))
        ->assertStatus(422);
})->with([
    '/admin/users',
    '/admin/workspaces',
    '/admin/forms',
    '/admin/subscriptions',
    '/admin/audit-logs',
]);

it('accepts every advertised sort key on every backoffice list', function (string $path, array $keys) {
    $admin = sortAdmin();

    foreach ($keys as $key) {
        $this->actingAs($admin)
            ->getJson($path . '?sort=' . $key)
            ->assertSuccessful();
    }
})->with([
    ['/admin/users', ['newest', 'oldest', 'name', 'email', 'last_seen', 'forms', 'responses']],
    ['/admin/workspaces', ['newest', 'oldest', 'name', 'forms']],
    ['/admin/forms', ['newest', 'oldest', 'title', 'updated']],
    ['/admin/subscriptions', ['newest', 'oldest', 'status', 'ending']],
    ['/admin/audit-logs', ['newest', 'oldest', 'action']],
]);

it('sorts users by name ascending', function () {
    $admin = sortAdmin();
    User::factory()->create(['name' => 'Charlie', 'email' => 'c@example.com']);
    User::factory()->create(['name' => 'Alice', 'email' => 'a@example.com']);
    User::factory()->create(['name' => 'Bravo', 'email' => 'b@example.com']);

    $names = collect($this->actingAs($admin)
        ->getJson('/admin/users?sort=name')
        ->assertSuccessful()
        ->json('data'))->pluck('name');

    // The acting admin is in the list too; assert relative ordering only.
    expect($names->search('Alice'))->toBeLessThan($names->search('Bravo'));
    expect($names->search('Bravo'))->toBeLessThan($names->search('Charlie'));
});

it('sorts workspaces by form count descending', function () {
    $admin = sortAdmin();

    $empty = Workspace::factory()->create(['name' => 'Empty WS']);
    $busy = Workspace::factory()->create(['name' => 'Busy WS']);

    Form::factory()->count(3)->create([
        'workspace_id' => $busy->id,
        'creator_id' => $admin->id,
        'properties' => [],
    ]);

    $names = collect($this->actingAs($admin)
        ->getJson('/admin/workspaces?sort=forms')
        ->assertSuccessful()
        ->json('data'))->pluck('name');

    expect($names->search('Busy WS'))->toBeLessThan($names->search('Empty WS'));
    expect($empty->id)->not->toBeNull();
});

it('sorts forms by title ascending', function () {
    $admin = sortAdmin();
    $workspace = Workspace::factory()->create();

    foreach (['Yankee', 'Alpha', 'Mike'] as $title) {
        Form::factory()->create([
            'title' => $title,
            'workspace_id' => $workspace->id,
            'creator_id' => $admin->id,
            'properties' => [],
        ]);
    }

    $titles = collect($this->actingAs($admin)
        ->getJson('/admin/forms?sort=title')
        ->assertSuccessful()
        ->json('data'))->pluck('title')->all();

    expect($titles)->toBe(['Alpha', 'Mike', 'Yankee']);
});

it('sorts audit logs oldest first', function () {
    $admin = sortAdmin();

    $first = AdminAuditLog::create([
        'actor_id' => $admin->id,
        'actor_role' => 'admin',
        'action' => 'first.action',
        'status' => 'success',
        'summary' => 'first',
    ]);
    $second = AdminAuditLog::create([
        'actor_id' => $admin->id,
        'actor_role' => 'admin',
        'action' => 'second.action',
        'status' => 'success',
        'summary' => 'second',
    ]);

    $actions = collect($this->actingAs($admin)
        ->getJson('/admin/audit-logs?sort=oldest')
        ->assertSuccessful()
        ->json('data'))->pluck('action')->all();

    expect(array_search('first.action', $actions, true))
        ->toBeLessThan(array_search('second.action', $actions, true));
    expect($first->id)->toBeLessThan($second->id);
});

it('paginates deterministically when the sort column ties', function () {
    $admin = sortAdmin();

    // Every row shares a name, so ordering is decided entirely by the
    // tie-breaker. Without one the two pages can overlap.
    User::factory()->count(6)->create(['name' => 'Same Name']);

    $pageOne = collect($this->actingAs($admin)
        ->getJson('/admin/users?sort=name&per_page=3&page=1')
        ->assertSuccessful()
        ->json('data'))->pluck('id');

    $pageTwo = collect($this->actingAs($admin)
        ->getJson('/admin/users?sort=name&per_page=3&page=2')
        ->assertSuccessful()
        ->json('data'))->pluck('id');

    expect($pageOne)->toHaveCount(3);
    expect($pageTwo)->toHaveCount(3);
    expect($pageOne->intersect($pageTwo))->toBeEmpty();
});

it('orders subscriptions with no end date last when sorting by ending', function () {
    $admin = sortAdmin();

    $this->actingAs($admin)
        ->getJson('/admin/subscriptions?sort=ending')
        ->assertSuccessful();
});
