<?php

namespace App\Service\Auth;

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

class AuthActorProvider implements CurrentActorProvider
{
    public function resolve(Request $request): CurrentActor
    {
        $requestUser = $request->user();
        $authUser = Auth::user();
        $user = $requestUser instanceof User ? $requestUser : ($authUser instanceof User ? $authUser : null);

        if (!$user) {
            return new CurrentActor();
        }

        // IMPORTANT: do NOT eager-load `workspaces` onto the auth user instance.
        //
        // Doing so (e.g. via `loadMissing(['workspaces' => ...])`) pre-populates
        // the `workspaces` relation on `Auth::user()` — which is then carried
        // into downstream policy checks that short-circuit on
        // `relationLoaded('workspaces')` (see User::ownsWorkspace). When the
        // pre-load fires before a workspace mutation in the same request
        // lifecycle (or before a follow-up request reuses the cached user
        // instance, as happens in feature tests where the AuthManager survives
        // across requests), the policy reads a stale empty collection and
        // wrongly denies access. Resolve the workspace via the relation's
        // query builder instead so the user instance stays pristine.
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
