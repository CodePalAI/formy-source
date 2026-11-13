<?php

namespace App\Console\Commands\Fireberry;

use App\Mail\Fireberry\FireberryTrialRecapMail;
use App\Models\Email\EmailMessage;
use App\Models\Fireberry\FireberryReturn;
use App\Models\Forms\FillLink;
use App\Models\Partners\PartnerTrial;
use App\Service\Email\EmailSendWindow;
use App\Service\Fireberry\FireberryAvailability;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Mail;
use Throwable;

/**
 * The Fireberry trial's recaps: day 10, day 13, and the day it ends.
 *
 * Proactive mail, so it keeps the hours every lifecycle email keeps (none at
 * night or on Shabbat); a recap held past its moment is skipped rather than
 * sent late, except the "ended" one. The same numbers are shown in the
 * components (FireberryEntitlement::summary()).
 */
class SendFireberryTrialRecaps extends Command
{
    protected $signature = 'fireberry:trial-recaps';

    protected $description = 'Send the Fireberry trial recaps on days 10 and 13 and when the trial ends';

    public function handle(EmailSendWindow $window): int
    {
        // No Fireberry mail while Fireberry is off or paused. A recap whose
        // window (days 10-12, 13-14, three days after the end) is still open
        // when it is back goes out on the next run; one whose window passed
        // is not sent late.
        if (! FireberryAvailability::enabled()) {
            $this->line('Fireberry is off or paused: no recaps');

            return self::SUCCESS;
        }

        if (! $window->isOpen(EmailMessage::CATEGORY_LIFECYCLE)) {
            $this->line('send window closed');

            return self::SUCCESS;
        }

        $sent = 0;
        $now = Carbon::now();

        PartnerTrial::query()->with('connection.owner')
            ->where('started_at', '>=', $now->copy()->subDays(30))
            ->orderBy('id')
            ->each(function (PartnerTrial $trial) use ($now, &$sent) {
                $stage = $this->stage($trial, $now);
                $owner = $trial->connection?->owner;

                if ($stage === null || $owner === null) {
                    return;
                }

                try {
                    Mail::to($owner)->send(new FireberryTrialRecapMail($owner, $stage, $this->stats($trial)));
                } catch (Throwable $exception) {
                    report($exception);

                    return;
                }

                $trial->forceFill($stage === 'day10' ? ['recap_10_sent_at' => $now] : ['recap_13_sent_at' => $now])->save();
                if ($stage === 'ended') {
                    $meta = (array) ($trial->connection->meta ?? []);
                    $meta['trial_ended_email_at'] = $now->toIso8601String();
                    $trial->connection->forceFill(['meta' => $meta])->save();
                }
                $sent++;
            });

        $this->line($sent . ' Fireberry trial recap(s) sent');

        return self::SUCCESS;
    }

    private function stage(PartnerTrial $trial, Carbon $now): ?string
    {
        $day = (int) floor($trial->started_at->floatDiffInDays($now)) + 1;

        if (! $trial->isRunning()) {
            $endedSent = (array) ($trial->connection?->meta ?? []);

            return isset($endedSent['trial_ended_email_at']) || $trial->ends_at->lt($now->copy()->subDays(3)) ? null : 'ended';
        }

        if ($day >= 13 && $day < 15 && $trial->recap_13_sent_at === null) {
            return 'day13';
        }

        if ($day >= 10 && $day < 13 && $trial->recap_10_sent_at === null) {
            return 'day10';
        }

        return null;
    }

    /** @return array{sent:int, signed:int, fields:int} */
    private function stats(PartnerTrial $trial): array
    {
        // What this workspace sent; a reconnect elsewhere starts its own count.
        $links = FillLink::query()
            ->where('partner_connection_id', $trial->partner_connection_id)
            ->where('workspace_id', $trial->connection?->workspace_id ?? 0)
            ->where('external_partner', 'fireberry')
            ->where('is_test', false)
            ->where('created_at', '>=', $trial->started_at);

        $completed = (clone $links)->where('status', FillLink::STATUS_COMPLETED);
        $fields = FireberryReturn::query()->whereIn('fill_link_id', (clone $completed)->select('id'))->get()
            ->sum(fn (FireberryReturn $return) => collect((array) $return->targets)
                ->flatMap(fn ($t) => (array) ($t['fields'] ?? []))
                ->where('action', 'filled')->count());

        return [
            'sent' => (clone $links)->count(),
            'signed' => (clone $completed)->whereHas('submission', fn ($q) => $q->where('is_signed', true))->count(),
            'fields' => (int) $fields,
        ];
    }
}
