<?php

namespace App\Service\AI\Guest;

use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Forms\AI\AiGuestSession;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Moves a guest's converted form into the account they signed up or logged in
 * with.
 *
 * The capability that let the guest read the result is what proves the result
 * is theirs: whoever holds it within the claim window may claim it, once.
 * Claiming it again from the same account answers the same way (a retried
 * request, a reload); claiming it from another account is refused. The claim
 * window is its own, longer than the preview, so signing up never races the
 * preview's expiry.
 *
 * Nothing is charged: the conversion was paid from the guest budget. From here
 * the completion is the account's - it is read through the authoring routes,
 * and the form it becomes links to it on its first save.
 */
final class GuestAiClaims
{
    public function __construct(private GuestAiCapabilities $capabilities)
    {
    }

    /**
     * @return array{completion: AiFormCompletion, structure: array<string, mixed>}
     *
     * @throws GuestAiRefusal
     */
    public function claim(User $user, mixed $token): array
    {
        if (! GuestAiCapabilities::wellFormed($token)) {
            throw new GuestAiRefusal('unknown', 404, trans('messages.guest_ai.unknown'));
        }

        return DB::transaction(function () use ($user, $token): array {
            $session = AiGuestSession::query()
                ->where('token_hash', GuestAiCapabilities::hash($token))
                ->lockForUpdate()
                ->first();
            $completion = $session === null
                ? null
                : AiFormCompletion::query()->whereKey($session->ai_form_completion_id)->lockForUpdate()->first();

            if ($session === null || $completion === null) {
                throw new GuestAiRefusal('unknown', 404, trans('messages.guest_ai.unknown'));
            }

            if ($session->claimed_by_user_id !== null) {
                if ((int) $session->claimed_by_user_id === (int) $user->id && (int) $completion->user_id === (int) $user->id) {
                    return ['completion' => $completion, 'structure' => self::structure($completion)];
                }

                throw new GuestAiRefusal('claimed', 409, trans('messages.guest_ai.claimed_elsewhere'));
            }

            if (! $session->claimOpen()) {
                throw new GuestAiRefusal('expired', 410, trans('messages.guest_ai.claim_expired'));
            }

            if ($completion->status === AiFormCompletion::STATUS_FAILED) {
                throw new GuestAiRefusal('failed', 409, trans('messages.guest_ai.claim_failed'));
            }

            if ($completion->status !== AiFormCompletion::STATUS_COMPLETED || self::structure($completion) === []) {
                throw new GuestAiRefusal('not_ready', 409, trans('messages.guest_ai.not_ready'));
            }

            $session->forceFill(['claimed_by_user_id' => $user->id, 'claimed_at' => now()])->save();
            // The account is who it belongs to now; the hashed address that
            // counted the guest's limits has no further use on it.
            $completion->forceFill(['user_id' => $user->id, 'ip' => ''])->save();

            Log::info('Guest AI conversion claimed', ['completion_id' => $completion->id, 'user_id' => $user->id]);

            return ['completion' => $completion, 'structure' => self::structure($completion)];
        });
    }

    /**
     * @return array<string, mixed>
     */
    private static function structure(AiFormCompletion $completion): array
    {
        $result = $completion->result;

        if (is_string($result)) {
            $result = json_decode($result, true);
        }

        return is_array($result) ? $result : [];
    }
}
