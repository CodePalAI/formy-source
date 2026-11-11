<?php

namespace App\Http\Middleware\Evidence;

use Closure;
use Illuminate\Http\Request;

class EnsureEvidenceOperator
{
    public function handle(Request $request, Closure $next)
    {
        $user = $request->user();

        if (! $user) {
            return response()->json(['message' => __('messages.middleware.forbidden')], 403);
        }

        if ((bool) $user->admin) {
            $request->attributes->set('evidence_role', 'admin');

            return $next($request);
        }

        $email = strtolower(trim((string) $user->email));
        $emergencyContacts = (array) config('evidence.emergency_contacts', []);

        if ($email !== '' && in_array($email, $emergencyContacts, true) && $user->hasTwoFactorEnabled()) {
            $request->attributes->set('evidence_role', 'emergency');

            return $next($request);
        }

        return response()->json(['message' => __('messages.middleware.forbidden')], 403);
    }
}
