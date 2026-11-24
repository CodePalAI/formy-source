<?php

namespace App\Service\Integrations\Sheets;

use App\Models\Integration\SheetsSubmissionDelivery;
use App\Notifications\Integrations\SheetsDeliveryFailingNotification;
use App\Notifications\Integrations\SheetsRowsUncertainNotification;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Notification;

/**
 * Turns the states a human must act on into an actual email.
 *
 * Without this the feature fails in the one way that loses the customer: an
 * owner watches a spreadsheet that is quietly missing a response and finds out
 * at the end of the month, from their bookkeeper. Silence is the worst
 * possible outcome for something whose entire purpose is that the rows appear.
 *
 * The two cases are throttled differently on purpose.
 *
 * An uncertain delivery is alerted per row and never collapsed: each one is a
 * separate set of amounts that may or may not be in the sheet, and folding
 * three into one email is exactly how the third is forgotten.
 *
 * A failing connection is the opposite. Revoked Google access or a deleted tab
 * fails identically on every response, so per-row mail during one Google
 * outage would send an alert for every invoice. That one is announced once a
 * day per connection and cause.
 */
class SheetsDeliveryAlerter
{
    private const UNCERTAIN_TTL_DAYS = 14;

    public function alertUncertain(SheetsSubmissionDelivery $delivery): void
    {
        $workspace = $delivery->workspace;

        if (! $workspace) {
            return;
        }

        // Re-read rather than trusting the caller: a worker that lost its claim
        // still runs its own error branch, and telling an owner their rows may
        // be missing when another worker confirmed the write is worse than
        // saying nothing.
        if ($delivery->state !== SheetsSubmissionDelivery::STATE_UNCERTAIN) {
            return;
        }

        // Guarded per row, so a redelivered message cannot mail twice about the
        // same response while two genuinely uncertain responses both arrive.
        if (! Cache::add($this->uncertainKey($delivery), 1, now()->addDays(self::UNCERTAIN_TTL_DAYS))) {
            return;
        }

        $this->notifyOwners($workspace, new SheetsRowsUncertainNotification(
            $delivery,
            $delivery->formIntegration?->form?->title,
        ));
    }

    /**
     * Reports that a connection is refusing writes outright.
     *
     * The error code is part of the key so two genuinely different faults on
     * one connection are two different episodes; collapsing them would let the
     * first fault of the day decide which problem the owner is told about. The
     * reminder returns daily on its own because nothing here notices a repair
     * — the next successful delivery simply stops the next reminder.
     */
    public function alertFailing(SheetsSubmissionDelivery $delivery): void
    {
        $workspace = $delivery->workspace;

        if (! $workspace || ! $delivery->form_integration_id) {
            return;
        }

        if (! in_array($delivery->state, [
            SheetsSubmissionDelivery::STATE_FAILED_SAFE,
            SheetsSubmissionDelivery::STATE_BLOCKED,
        ], true)) {
            return;
        }

        // A cause that fixes itself within minutes is not worth an email. The
        // destination is still being prepared, or a connection was refused
        // once; the sweep retries both without anyone doing anything. Mailing
        // about them is how a product teaches people to filter its mail, and
        // then the one alert that mattered goes unread too. Once the automatic
        // attempt budget is exhausted, however, a person needs to know.
        if (in_array($delivery->error_code, SheetsDeliveryResumer::SELF_HEALING_CAUSES, true)
            && $delivery->attempts < SheetsDeliveryResumer::MAX_AUTO_ATTEMPTS) {
            return;
        }

        $key = 'sheets:delivery-failing:' . $delivery->form_integration_id
            . ':' . ($delivery->error_code ?? 'unknown');

        if (! Cache::add($key, 1, now()->addDay())) {
            return;
        }

        $this->notifyOwners($workspace, new SheetsDeliveryFailingNotification(
            $delivery,
            $delivery->formIntegration?->form?->title,
        ));
    }

    /**
     * Route an outcome to the right alert, or to none.
     *
     * Callers settle a delivery and hand the result here rather than deciding
     * for themselves, so the job, the sweep and any future caller cannot drift
     * on which states are worth an owner's attention.
     */
    public function alertForState(SheetsSubmissionDelivery $delivery): void
    {
        match ($delivery->state) {
            SheetsSubmissionDelivery::STATE_UNCERTAIN => $this->alertUncertain($delivery),
            SheetsSubmissionDelivery::STATE_FAILED_SAFE,
            SheetsSubmissionDelivery::STATE_BLOCKED => $this->alertFailing($delivery),
            default => null,
        };
    }

    private function notifyOwners(mixed $workspace, mixed $notification): void
    {
        $admins = $workspace->owners()->get();

        if ($admins->isEmpty()) {
            return;
        }

        Notification::send($admins, $notification);
    }

    private function uncertainKey(SheetsSubmissionDelivery $delivery): string
    {
        return 'sheets:uncertain-notified:' . $delivery->getKey();
    }
}
