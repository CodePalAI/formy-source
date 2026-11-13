<?php

namespace App\Service\Auth;

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\UserWorkspace;
use App\Models\Workspace;
use App\Service\Plans\NativeEntitlementChanges;
use App\Service\Plans\EntitlementLimits;
use Closure;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

final readonly class UserDeletion
{
    public function __construct(private UserAuthorizationLock $actors)
    {
    }

    /** Prefix retries run no model callback, provider cleanup or external effect. */
    public function run(User $user, Closure $delete): ?bool
    {
        $outerLevel = DB::transactionLevel();
        for ($attempt = 0; $attempt < 3; $attempt++) {
            try {
                $roots = $this->roots($user->id);
                $result = app(NativeEntitlementChanges::class)->run($roots['users'], $roots['workspaces'], function () use ($user, $delete, $roots): bool|string|null {
                    if ($this->roots($user->id) !== $roots) {
                        return 'prefix_changed';
                    }
                    $memberWorkspaces = UserWorkspace::where('user_id', $user->id)->pluck('workspace_id');
                    $soleWorkspaces = UserWorkspace::whereIn('workspace_id', $memberWorkspaces)
                        ->groupBy('workspace_id')->havingRaw('count(*) = 1')->pluck('workspace_id')->all();
                    Form::withTrashed()->where(fn ($query) => $query->where('creator_id', $user->id)
                        ->orWhereIn('workspace_id', $soleWorkspaces))
                        ->orderBy('id')->lockForUpdate()->get(['id']);
                    $result = $delete();
                    if ($result === false) {
                        throw new UserDeletionCancelled();
                    }

                    return $result;
                }, globalFlags: true, keyChangeUserIds: [$user->id]);
            } catch (ModelNotFoundException $exception) {
                if ($outerLevel > 0 || ! User::whereKey($user->id)->exists()) {
                    throw $exception;
                }
                $result = 'prefix_changed';
            } catch (UserDeletionCancelled) {
                return false;
            }
            if ($result !== 'prefix_changed') {
                return $result;
            }
            if ($outerLevel > 0) {
                break;
            }
        }

        throw new ConflictHttpException(__('messages.auth.account_changed_retry'));
    }

    private function roots(int $userId): array
    {
        $limits = app(EntitlementLimits::class);
        $maxWorkspaces = $limits->get('max_workspace_roots');
        $maxUsers = $limits->get('max_user_roots');
        $workspaces = array_values(array_unique([
            ...UserWorkspace::where('user_id', $userId)->distinct()->orderBy('workspace_id')->limit($maxWorkspaces + 1)->pluck('workspace_id')->all(),
            ...Form::withTrashed()->where('creator_id', $userId)->distinct()->orderBy('workspace_id')->limit($maxWorkspaces + 1)->pluck('workspace_id')->all(),
        ]));
        sort($workspaces, SORT_NUMERIC);
        $users = array_values(array_unique([
            $userId, ...UserWorkspace::whereIn('workspace_id', $workspaces)->distinct()->orderBy('user_id')->limit($maxUsers + 1)->pluck('user_id')->all(),
        ]));
        sort($users, SORT_NUMERIC);

        return ['users' => $users, 'workspaces' => $workspaces];
    }
}
