<?php

namespace App\Service\Auth;

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Http\Request;

class LocalActorProvider implements CurrentActorProvider
{
    public function resolve(Request $request): CurrentActor
    {
        // Same rationale as AuthActorProvider: avoid eager-loading `workspaces`
        // onto the actor user. The user instance is wired into `Auth::user()`
        // by ResolveActor; pre-loading relations on it leaks into downstream
        // policy short-circuits (see User::ownsWorkspace) and produces stale
        // results across requests in the test runtime.
        $user = User::query()
            ->where('email', config('formy.local_actor.email'))
            ->first();

        if (!$user instanceof User) {
            return new CurrentActor();
        }

        return new CurrentActor($user, $this->resolveWorkspace($request, $user));
    }

    private function resolveWorkspace(Request $request, User $user): ?Workspace
    {
        $workspaceParam = $request->route('workspace');
        if ($workspaceParam instanceof Workspace && $user->ownsWorkspace($workspaceParam)) {
            return $workspaceParam;
        }

        $workspaceId = $request->route('workspace') ?? $request->input('workspace_id');
        if ($workspaceId) {
            $workspace = $user->workspaces()
                ->where('workspaces.id', (int) $workspaceId)
                ->first();
            if ($workspace instanceof Workspace) {
                return $workspace;
            }
        }

        return $user->workspaces()->first();
    }
}
