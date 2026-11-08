<?php

namespace App\Listeners\Fireberry;

use App\Models\Forms\FillLink;
use App\Models\Partners\PartnerConnection;
use App\Service\Fireberry\Returns\ReturnBuilder;
use App\Service\Forms\FillLinks\FillLinkCompleted;
use App\Service\Partners\Connections\PartnerConnections;
use Throwable;

/**
 * A fill link sent from Fireberry was answered: count it, and get its
 * answers on their way back to the card.
 *
 * It runs right after the response's own transaction commits, before the
 * submission announces itself (FormSubmitted, signing invitations, Drive and
 * Sheets), so nothing here may ever throw: the response is saved, and a
 * failure on the card's side must neither show the respondent an error nor
 * skip what follows. Everything is reported instead; the panel can still
 * bring the answers back when the card is opened.
 */
class HandleFillLinkCompleted
{
    public function __construct(private readonly ReturnBuilder $builder)
    {
    }

    public function handle(FillLinkCompleted $event): void
    {
        try {
            $this->record($event);
        } catch (Throwable $exception) {
            report($exception);
        }
    }

    private function record(FillLinkCompleted $event): void
    {
        $link = FillLink::query()->with('form', 'submission')->find($event->fillLinkId);
        $ref = (array) ($link?->external_ref ?? []);

        if ($link === null || ($ref['partner'] ?? null) !== PartnerConnection::PARTNER_FIREBERRY || $link->submission === null) {
            return;
        }

        // The funnel and the test count, then the way back to the card: each
        // on its own, so one failing never holds up the other.
        try {
            $connection = PartnerConnection::query()->find((int) ($ref['connection_id'] ?? 0));
            if ($connection !== null) {
                PartnerConnections::make()->markFirst($connection, 'first_completion_at');
                if ($link->is_test) {
                    PartnerConnection::query()->whereKey($connection->id)->increment('test_completions');
                }
            }
        } catch (Throwable $exception) {
            report($exception);
        }

        $this->builder->build($link, $link->submission);
    }
}
