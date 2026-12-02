<?php

namespace App\Traits;

use App\Models\User;
use App\Models\Workspace;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\Plans\NativeEntitlementChanges;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

trait EnsureUserHasWorkspace
{
    /**
     * Ensure a user has at least one workspace.
     * If they don't, create a new workspace for them.
     */
    protected function ensureUserHasWorkspace(User $user): void
    {
        app(NativeEntitlementChanges::class)->run([$user->id], [], function () use ($user): void {
            $user = app(UserAuthorizationLock::class)->acquire($user->id);
            if ($user->workspaces()->count() !== 0) {
                return;
            }
            Log::info('Creating new workspace for user with no workspaces', [
                'user_id' => $user->id,
                'user_email' => $user->email,
            ]);

            $newWorkspace = Workspace::create([
                'name' => 'סביבת העבודה שלי',
            ]);

            $user->workspaces()->sync([
                $newWorkspace->id => [
                    'role' => 'admin',
                ],
            ], false);
        });
    }
}
