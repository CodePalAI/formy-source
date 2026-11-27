<?php

namespace App\Policies\Morning;

use App\Models\Morning\MorningConnection;
use App\Models\User;
use Illuminate\Auth\Access\HandlesAuthorization;

/**
 * Morning credentials are workspace-admin only.
 *
 * A member who can edit a form must not be able to attach, rotate or read the
 * accounting credentials of the business that form issues invoices for. Every
 * check re-derives membership from the workspace relation rather than trusting
 * an id in the request.
 */
class MorningConnectionPolicy
{
    use HandlesAuthorization;

    public function viewAny(User $user): bool
    {
        return true;
    }

    public function view(User $user, MorningConnection $connection): bool
    {
        return $this->administers($user, $connection);
    }

    public function update(User $user, MorningConnection $connection): bool
    {
        return $this->administers($user, $connection);
    }

    public function delete(User $user, MorningConnection $connection): bool
    {
        return $this->administers($user, $connection);
    }

    /** Test, rotate and disconnect all touch live credentials. */
    public function manageCredentials(User $user, MorningConnection $connection): bool
    {
        return $this->administers($user, $connection);
    }

    private function administers(User $user, MorningConnection $connection): bool
    {
        $workspace = $connection->workspace;

        if (!$workspace) {
            return false;
        }

        return $user->ownsWorkspace($workspace) && $workspace->isAdminUser($user);
    }
}
