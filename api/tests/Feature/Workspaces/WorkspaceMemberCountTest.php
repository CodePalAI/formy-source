<?php

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

beforeEach(function () {
    Mail::fake();
    Queue::fake();
    Http::preventStrayRequests();
    $this->user = $this->actingAsProUser();
    $this->workspace = Workspace::factory()->create();
    $this->workspace->users()->attach($this->user, ['role' => 'admin']);
});

function listedWorkspaceMemberCount(TestCase $test, Workspace $workspace): int
{
    $response = $test->getJson(route('open.workspaces.index'))->assertSuccessful();
    $row = collect($response->json())->firstWhere('id', $workspace->id);
    expect($row)->not->toBeNull();

    return $row['users_count'];
}

it('does not reuse a previous instance member count after a relationship changes', function (bool $eager) {
    $member = User::factory()->create();
    $first = $this->workspace->fresh();
    if ($eager) {
        $first->load('users');
    }
    expect($first->users_count)->toBe(1);

    $this->workspace->users()->attach($member, ['role' => 'user']);
    $next = $this->workspace->fresh();
    if ($eager) {
        $next->load('users');
    }

    expect($next->users_count)->toBe(2);
})->with([false, true]);

it('reports the new member count immediately after a direct addition', function () {
    $member = User::factory()->create(['email_verified_at' => now()]);
    expect(listedWorkspaceMemberCount($this, $this->workspace))->toBe(1);

    $this->postJson(route('open.workspaces.users.add', $this->workspace), [
        'email' => $member->email,
        'role' => 'user',
    ])->assertSuccessful();

    expect(listedWorkspaceMemberCount($this, $this->workspace))->toBe(2);
});

it('reports the new member count immediately after a removal', function () {
    $member = User::factory()->create();
    $this->workspace->users()->attach($member, ['role' => 'user']);
    expect(listedWorkspaceMemberCount($this, $this->workspace))->toBe(2);

    $this->deleteJson(route('open.workspaces.users.remove', [
        'workspace' => $this->workspace,
        'user' => $member,
    ]))->assertSuccessful();

    expect(listedWorkspaceMemberCount($this, $this->workspace))->toBe(1);
});

it('shows remaining members the updated count after another member leaves', function () {
    $remaining = User::factory()->create();
    $this->workspace->users()->attach($remaining, ['role' => 'admin']);
    expect(listedWorkspaceMemberCount($this, $this->workspace))->toBe(2);

    $this->postJson(route('open.workspaces.leave', $this->workspace))->assertSuccessful();
    $this->actingAs($remaining);

    expect(listedWorkspaceMemberCount($this, $this->workspace))->toBe(1);
});

it('ignores an existing cross-request count cache when rendering current membership', function () {
    $this->workspace->forget('users_count');
    $this->workspace->remember('users_count', 900, fn () => 99);

    expect(listedWorkspaceMemberCount($this, $this->workspace))->toBe(1);
});

it('reuses a loaded membership or one count query within an instance', function (bool $eager) {
    $workspace = $this->workspace->fresh();
    if ($eager) {
        $workspace->load('users');
    }
    DB::enableQueryLog();

    try {
        expect($workspace->users_count)->toBe(1)
            ->and($workspace->users_count)->toBe(1);
        expect(DB::getQueryLog())->toHaveCount($eager ? 0 : 1);
    } finally {
        DB::disableQueryLog();
        DB::flushQueryLog();
    }
})->with([false, true]);
