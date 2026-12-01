<?php

namespace App\Service\Fireberry\Auth;

use App\Models\Fireberry\FireberryIdentity;
use App\Models\Partners\PartnerConnection;
use Illuminate\Http\JsonResponse;

/**
 * Turns a proven identity into what a component holds: a short access token
 * in the body, and (for sign-ins and refreshes) the partitioned refresh
 * cookie on the response.
 */
final class FireberrySessionIssuer
{
    public static function make(): self
    {
        return new self();
    }

    public function respond(
        FireberryIdentity $identity,
        PartnerConnection $connection,
        array $extra = [],
        bool $withRefresh = true,
        ?string $familyId = null,
        int $status = 200,
    ): JsonResponse {
        $access = FireberrySessionTokens::fromConfig()->mint($identity, $connection);

        $response = response()->json(array_merge([
            'session' => ['token' => $access['token'], 'expires_at' => $access['expires_at']],
            'identity' => self::identitySummary($identity),
        ], $extra), $status);

        if ($withRefresh) {
            $issued = FireberryRefreshTokens::make()->issue($identity, $familyId);
            $response->headers->setCookie($issued['cookie']);
        }

        return $response->header('Cache-Control', 'no-store');
    }

    /** What a component may know about the signed-in person. */
    public static function identitySummary(FireberryIdentity $identity): array
    {
        return [
            'id' => (int) $identity->id,
            'name' => $identity->displayName(),
            'email' => (string) $identity->email,
            'role' => (string) $identity->role,
            'status' => (string) $identity->status,
            'can_manage' => $identity->canManage(),
            'is_owner' => $identity->isOwner(),
        ];
    }
}
