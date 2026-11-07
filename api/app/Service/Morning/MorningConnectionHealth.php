<?php

namespace App\Service\Morning;

use App\Models\Morning\MorningConnection;

/**
 * Records that Morning refused a connection's credentials.
 *
 * With connecting by approval, a refusal usually means the owner removed
 * Formy inside Morning, the connection lapsed, or the Morning subscription
 * ended — not a typo. The connection is marked invalid with a code the UI
 * turns into "reconnect" or "renew, then check again", so issuance stops
 * failing one submission at a time.
 *
 * Admins are emailed only when a connection that had been working stops: a
 * brand-new connection that fails its first check is already on the owner's
 * screen.
 */
class MorningConnectionHealth
{
    /**
     * Token-exchange refusals that are about the credential itself, as
     * opposed to a transport problem or a bug on our side.
     */
    public const CREDENTIAL_REJECTIONS = [
        'partner_cancelled',
        'partner_inactive',
        'subscription_inactive',
        'missing_credentials',
    ];

    /**
     * Refusals of the key by the resource API (Morning's 2700, 2701, 2702):
     * the token still mints, but nothing can be issued with it until the
     * owner connects again. Also what a failed first check is recorded as.
     */
    public const KEY_REJECTIONS = [
        'key_invalid',
        'key_state_invalid',
        'key_extra_authentication',
        'verification_failed',
    ];

    public function rejected(MorningConnection $connection, MorningApiException $e): void
    {
        // A disconnected connection is history, not something to repair.
        if ($connection->trashed() || $connection->status === MorningConnection::STATUS_REVOKED) {
            return;
        }

        if ($connection->status === MorningConnection::STATUS_INVALID
            && $connection->last_error_code === $e->errorCode) {
            return;
        }

        $wasWorking = $connection->last_verified_at !== null
            && in_array($connection->status, [
                MorningConnection::STATUS_VERIFIED,
                MorningConnection::STATUS_PLAN_PAUSED,
            ], true);

        $connection->markInvalid($e->errorCode, $e->getMessage());

        app(MorningTelemetry::class)->record(MorningTelemetry::CONNECTION_INVALID, [
            'connection_id' => $connection->id,
            'workspace_id' => $connection->workspace_id,
            'environment' => $connection->environment,
            'code' => $e->errorCode,
            'was_working' => $wasWorking,
        ]);

        if ($wasWorking) {
            app(MorningIssuanceAlerter::class)->alertConnectionInvalid($connection);
        }
    }
}
