<?php

namespace App\Service\Plans;

use App\Models\Billing\ProGrantOffer;
use App\Service\Email\EmailSendWindow;
use App\Service\Email\Recovery\RecoveryDecision;
use App\Service\Email\Recovery\RecoveryJourneyRecorder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

/**
 * When the trial's own emails may go out.
 *
 * The halfway check-in, the two reminders and the "trial ended" email are
 * ours to time, not replies to something the owner just did, so they keep the
 * hours every proactive email keeps: none at night, on Shabbat or on a
 * festival ({@see EmailSendWindow}). The lifecycle command runs hourly and
 * would otherwise send them whenever the trial's clock happened to land, which
 * for a trial started in the evening is the evening.
 *
 * Only the email waits. The grant still ends on the hour it is due. A held
 * email is rolled forward to the next opening and the first run after that
 * opening sends it once, unless its moment has passed by then: a check-in or
 * reminder held past the trial's end is not sent, the "trial ended" email is.
 * Each hold is written to the email journey once, so the Communications tab
 * can say why the email came late.
 *
 * The window alone, not the contact ceiling: every one of them has a deadline
 * (a reminder is useless after the trial ends), and a budget hold of a day or
 * more could carry them past it. The opt-in receipt ("your trial started")
 * answers a click and is not held at all.
 */
class TrialEmailWindow
{
    public const MIDPOINT = 'midpoint_held_until';

    public const REMINDER = 'reminder_held_until';

    public const LAST_DAY = 'last_day_held_until';

    public const ENDED = 'ended_email_held_until';

    public function __construct(
        private readonly EmailSendWindow $window,
        private readonly RecoveryJourneyRecorder $journal,
    ) {
    }

    /**
     * Null when `$mailable` may go now. Otherwise the moment it may, having
     * recorded the hold on the offer's `$column` and, for a new hold, in the
     * email journey.
     */
    public function holdUntil(ProGrantOffer $offer, string $column, string $mailable, ?Carbon $now = null): ?Carbon
    {
        $now ??= Carbon::now();

        // Already held and recorded; the first run after the opening sends it.
        $held = $offer->{$column};
        if ($held instanceof Carbon && $held->greaterThan($now)) {
            return $held;
        }

        $category = (string) config('email.categories.' . $mailable, config('email.default_category', 'transactional'));
        $reason = $this->window->blockReason($category, $now);
        if ($reason === null) {
            return null;
        }

        $until = $this->window->nextOpening($category, $now)->copy()->setTimezone(config('app.timezone'));
        $offer->forceFill([$column => $until])->save();

        if ($offer->user) {
            $this->journal->record($offer->user, RecoveryDecision::defer(
                RecoveryDecision::REASON_SEND_WINDOW,
                $until,
                context: [
                    'detail' => $reason,
                    'template_key' => self::templateKey($mailable),
                    'pro_grant_offer_id' => $offer->id,
                ],
            ));
        }

        Log::info('billing.plan_trial.email_held', [
            'offer_id' => $offer->id,
            'user_id' => $offer->user_id,
            'email' => class_basename($mailable),
            'reason' => $reason,
            'until' => $until->toIso8601String(),
        ]);

        return $until;
    }

    /**
     * Ended trials whose "trial ended" email was held and whose opening has
     * come. The grant itself already ended on time.
     *
     * @return Collection<int, ProGrantOffer>
     */
    public function endedEmailsDue(?Carbon $now = null): Collection
    {
        return ProGrantOffer::query()
            ->with('user')
            ->where('source', ProGrantOffer::SOURCE_TRIAL)
            ->where('status', ProGrantOffer::STATUS_ENDED)
            ->whereNull('ended_email_sent_at')
            ->whereNotNull(self::ENDED)
            ->where(self::ENDED, '<=', $now ?? Carbon::now())
            ->get();
    }

    /** The key the email log files this Mailable under; see `email.system_template_keys`. */
    private static function templateKey(string $mailable): string
    {
        $mapped = config('email.system_template_keys.' . $mailable);

        return is_string($mapped) && $mapped !== ''
            ? $mapped
            : 'system.' . Str::kebab(class_basename($mailable));
    }
}
