<?php

namespace App\Service\Journey;

use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Tymon\JWTAuth\Exceptions\JWTException;

class JourneyActor
{
    public function resolve(Request $request): ?User
    {
        try {
            $guard = Auth::guard('api');
            $user = $guard->user();
            $credential = $request->bearerToken() || $guard->getToken();
            abort_if($credential && !$user, 401);
            if ($credential) {
                $claims = $guard->payload();
                abort_if($claims->get('impersonating') || $claims->get('admin_impersonating'), 403);
            }
        } catch (JWTException) {
            abort(401);
        }
        $this->assertAllowed($user);

        return $user;
    }

    public function assertAllowed(?User $user): void
    {
        abort_if($user && ($user->admin || $user->moderator || $user->template_editor || $user->is_blocked), 403);
    }
}
