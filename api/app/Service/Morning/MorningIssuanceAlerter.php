<?php

namespace App\Service\Morning;

use App\Models\Morning\MorningConnection;
use App\Models\Morning\MorningDocumentIssuance;
use App\Notifications\Morning\MorningConnectionInvalidNotification;
use App\Notifications\Morning\MorningIssuanceFailingNotification;
use App\Notifications\Morning\MorningUncertainIssuanceNotification;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Notification;

/**
 * Turns the two states a human must act on into an actual email.
 *
 * An uncertain issuance is alerted per row and never deduplicated: each one is
 * a separate document that may or may not exist, and collapsing three of them
 * into one email is exactly how the third gets forgotten. A broken connection
 * is the opposite — it will fail on every submission until someone fixes the
 * key — so that one is announced once per credential version.
 */
class MorningIssuanceAlerter
{
    private const CONNECTION_TTL_DAYS = 14;

    public function alertUncertain(MorningDocumentIssuance $issuance): void
    {
        $workspace = $issuance->workspace;

        if (!$workspace) {
            return;
        }

        // Guarded per row rather than per workspace: a job retried by the queue
        // must not email twice about the same document, but two different
        // uncertain documents must both be reported.
        if (!Cache::add($this->issuanceKey($issuance), 1, now()->addDays(self::CONNECTION_TTL_DAYS))) {
            return;
        }

        $admins = $workspace->owners()->get();

        if ($admins->isEmpty()) {
            return;
        }

        Notification::send($admins, new MorningUncertainIssuanceNotification(
            $issuance,
            $issuance->formIntegration?->form?->title,
        ));
    }

    /**
     * Reports that a form's issuances are failing outright.
     *
     * Throttled per form integration, not per row, and for a day rather than a
     * fortnight. A broken mapping fails identically on every submission, so
     * per-row mail would be a flood; but unlike a bad credential it has no
     * "version" to key on and no verifier that notices the repair, so the
     * reminder has to come back on its own while the form is still broken.
     *
     * The error code is part of the key so two genuinely different faults on
     * one form are two different episodes. Collapsing them would mean the first
     * failure of the day decides which problem the owner gets told about.
     */
    public function alertFailing(MorningDocumentIssuance $issuance, ?string $reason = null): void
    {
        $workspace = $issuance->workspace;

        if (!$workspace || !$issuance->form_integration_id) {
            return;
        }

        // Re-read from the row rather than trusting the caller. A worker that
        // lost its claim still runs its own error branch, and mailing "your
        // form stopped issuing" about a document another worker successfully
        // created would be worse than saying nothing.
        if ($issuance->state !== MorningDocumentIssuance::STATE_FAILED_SAFE) {
            return;
        }

        $key = 'morning:failing-notified:' . $issuance->form_integration_id . ':' . ($issuance->error_code ?? 'unknown');

        if (!Cache::add($key, 1, now()->addDay())) {
            return;
        }

        $admins = $workspace->owners()->get();

        if ($admins->isEmpty()) {
            return;
        }

        Notification::send($admins, new MorningIssuanceFailingNotification(
            $issuance,
            $issuance->formIntegration?->form?->title,
            $reason,
        ));
    }

    public function alertConnectionInvalid(MorningConnection $connection): void
    {
        $workspace = $connection->workspace;

        if (!$workspace) {
            return;
        }

        // Keyed by credential version so a rotation that fails again is a new
        // episode worth reporting, while the same bad key stays quiet.
        $key = 'morning:connection-invalid:' . $connection->id . ':' . (int) $connection->credential_version;

        if (!Cache::add($key, 1, now()->addDays(self::CONNECTION_TTL_DAYS))) {
            return;
        }

        $admins = $workspace->owners()->get();

        if ($admins->isEmpty()) {
            return;
        }

        Notification::send($admins, new MorningConnectionInvalidNotification($connection));
    }

    /**
     * Called when a connection verifies again, so the next failure is reported.
     */
    public function clearConnection(MorningConnection $connection): void
    {
        Cache::forget('morning:connection-invalid:' . $connection->id . ':' . (int) $connection->credential_version);
    }

    private function issuanceKey(MorningDocumentIssuance $issuance): string
    {
        return 'morning:uncertain-notified:' . $issuance->id;
    }
}
