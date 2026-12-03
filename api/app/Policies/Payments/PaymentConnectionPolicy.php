<?php

namespace App\Policies\Payments;

use App\Models\Payments\PaymentConnection;
use App\Models\User;
use Illuminate\Auth\Access\HandlesAuthorization;

/**
 * Members may see which payment connections exist (the form editor picks
 * one); only workspace admins may add, update, check or disconnect them.
 * Membership is re-derived from the connection's own workspace.
 */
class PaymentConnectionPolicy
{
    use HandlesAuthorization;

    public function view(User $user, PaymentConnection $connection): bool
    {
        $workspace = $connection->workspace;

        return $workspace !== null && $user->ownsWorkspace($workspace);
    }

    public function manage(User $user, PaymentConnection $connection): bool
    {
        $workspace = $connection->workspace;

        return $workspace !== null && $user->ownsWorkspace($workspace) && $workspace->isAdminUser($user);
    }
}
