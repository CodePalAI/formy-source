<?php

namespace App\Http\Controllers\Fireberry;

use App\Http\Controllers\Auth\Traits\ManagesJWT;
use App\Http\Controllers\Controller;
use App\Models\Fireberry\FireberryHandoff;
use App\Models\Fireberry\FireberryIdentity;
use App\Models\Partners\PartnerConnection;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * One-time sign-in from a Fireberry component to formy.co.il.
 *
 * People who started from Fireberry have no password; "edit in Formy" and
 * "upgrade" open formy.co.il in a new tab already signed in. The link is
 * single-use, lives a minute, rides in the URL fragment (never sent to a
 * server or a Referer) and works only for an owner or editor whose Formy
 * account is a member of the connected workspace. It signs in through the
 * same path as a password sign-in, so a blocked account is refused and an
 * account with two-factor verification still has to pass it.
 */
class FireberryHandoffController extends Controller
{
    use ManagesJWT;

    /** Paths a handoff may land on. */
    private const NEXT_PATTERN = '#^/(home|pricing|forms/[A-Za-z0-9-]+/(edit|show(/[a-z-]+)?)|settings(/[a-z-]+)?|subscriptions?(/[a-z-]+)?)$#';

    public function store(Request $request): JsonResponse
    {
        /** @var FireberryIdentity $identity */
        $identity = $request->attributes->get('fireberry_identity');
        /** @var PartnerConnection $connection */
        $connection = $request->attributes->get('fireberry_connection');
        $data = $request->validate(['next' => ['required', 'string', 'max:200', 'regex:' . self::NEXT_PATTERN]]);

        $user = $identity->user;
        abort_unless(
            $identity->canManage() && $user !== null && ! $user->is_blocked
                && $connection->workspace?->users()->whereKey($user->id)->exists(),
            403,
            trans('fireberry.errors.manage_only'),
        );

        $token = Str::random(48);
        FireberryHandoff::query()->create([
            'user_id' => $user->id,
            'fireberry_identity_id' => $identity->id,
            'token_hash' => FireberryHandoff::hashToken($token),
            'next_path' => $data['next'],
            'expires_at' => now()->addSeconds(max(30, (int) config('fireberry.handoff.ttl_seconds', 60))),
        ]);

        $front = rtrim((string) (config('app.front_url') ?: config('app.url')), '/');

        return response()->json([
            'url' => $front . '/auth/handoff#t=' . $token,
        ], 201)->header('Cache-Control', 'no-store');
    }

    /** formy.co.il trades the fragment's token for an ordinary sign-in. */
    public function exchange(Request $request): JsonResponse
    {
        $data = $request->validate(['token' => ['required', 'string', 'size:48', 'alpha_num']]);

        $handoff = DB::transaction(function () use ($data) {
            /** @var FireberryHandoff|null $row */
            $row = FireberryHandoff::query()->where('token_hash', FireberryHandoff::hashToken($data['token']))
                ->lockForUpdate()->first();

            if ($row === null || $row->used_at !== null || $row->expires_at->isPast()) {
                return null;
            }

            $row->forceFill(['used_at' => now()])->save();

            return $row;
        });

        /** @var User|null $user */
        $user = $handoff?->user;

        if ($user === null || $user->is_blocked) {
            return response()->json(['message' => trans('fireberry.errors.session_expired'), 'code' => 'fireberry.handoff_invalid'], 410);
        }

        return $this->sendLoginResponse($user, ['method' => 'fireberry_handoff', 'remember' => false], [
            'next' => $handoff->next_path,
        ])->header('Cache-Control', 'no-store');
    }
}
