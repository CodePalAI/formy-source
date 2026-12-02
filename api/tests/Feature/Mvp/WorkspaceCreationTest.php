<?php

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Route;

/**
 * Workspace creation end-to-end.
 *
 * Contract:
 *   - `POST /open/workspaces/create` is registered with `resolve.actor`
 *     middleware and the `formy.mvp.workspaces.create` throttle limiter.
 *   - Creation persists a new workspace, attaches the current actor as
 *     `admin`, and returns the workspace id + resource.
 *   - Validation rejects empty names with HTTP 422.
 *   - Free-tier cap in `WorkspacePolicy@create` is always enforced for
 *     non-subscribed users after their first workspace.
 */
beforeEach(function () {
    // Auth-default path: resolve actor from the authenticated user context.
    config([
        'formy.actor_provider' => 'auth',
    ]);
});

function mvpWorkspaceCreationActor(): User
{
    $user = User::factory()->create();
    \Laravel\Sanctum\Sanctum::actingAs($user, ['workspaces-read', 'workspaces-write']);
    return $user;
}

it('registers the workspace create route with resolve.actor and throttle', function () {
    expect(Route::has('open.workspaces.create'))->toBeTrue();

    $route = Route::getRoutes()->getByName('open.workspaces.create');
    $middleware = $route->gatherMiddleware();

    expect($middleware)->toContain('resolve.actor');
    expect($middleware)->toContain('throttle:formy.mvp.workspaces.create');
    expect($route->methods())->toContain('POST');
});

it('creates a new workspace attached to the current actor as admin', function () {
    config(['app.self_hosted' => true]);
    Cache::flush();

    $user = mvpWorkspaceCreationActor();
    $user->workspaces()->detach();

    $response = $this->postJson(route('open.workspaces.create'), [
        'name' => 'סביבת עבודה חדשה',
        'emoji' => '🧪',
    ]);

    $response->assertSuccessful();
    expect($response->json('workspace_id'))->not->toBeNull();
    expect($response->json('workspace.name'))->toBe('סביבת עבודה חדשה');

    $workspace = Workspace::find($response->json('workspace_id'));
    expect($workspace)->not->toBeNull();

    // Actor is attached with the `admin` role.
    $pivot = $user->workspaces()->withPivot('role')
        ->where('workspaces.id', $workspace->id)->first();
    expect($pivot)->not->toBeNull();
    expect($pivot->pivot->role)->toBe('admin');
});

it('rejects creation with an empty name (422)', function () {
    config(['app.self_hosted' => true]);
    Cache::flush();

    $user = mvpWorkspaceCreationActor();
    $user->workspaces()->detach();

    $this->postJson(route('open.workspaces.create'), [
        'name' => '',
    ])->assertStatus(422);
});

it('keeps the free-tier cap for non-subscribed users', function () {
    config([
        'app.self_hosted' => false,
        'cashier.api_key' => 'paddle_key',
    ]);

    $user = mvpWorkspaceCreationActor();
    $this->createUserWorkspace($user);
    expect($user->is_subscribed)->toBeFalse();

    $response = $this->postJson(route('open.workspaces.create'), [
        'name' => 'שנייה',
    ]);

    // 403 via policy deny message.
    expect($response->status())->toBe(403);
});
