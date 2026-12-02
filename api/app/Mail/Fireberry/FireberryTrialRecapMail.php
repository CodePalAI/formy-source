<?php

namespace App\Mail\Fireberry;

use App\Mail\OpenFormMail;
use App\Models\User;
use Illuminate\Bus\Queueable;
use Illuminate\Queue\SerializesModels;

/**
 * The Fireberry trial's recap on day 10, day 13 and when it ends: what Formy
 * did in the CRM so far, what happens next, and the price, in plain words.
 */
class FireberryTrialRecapMail extends OpenFormMail
{
    use Queueable;
    use SerializesModels;

    public const STAGES = ['day10', 'day13', 'ended'];

    /** @param array{sent:int, signed:int, fields:int} $stats */
    public function __construct(
        public User $owner,
        public string $stage,
        public array $stats,
    ) {
    }

    public function build()
    {
        $basic = (array) config('plans.tiers.basic.price', []);
        $plan = (string) config('plans.tiers.basic.name', 'Basic');
        $format = static fn ($value) => rtrim(rtrim(number_format((float) $value, 2, '.', ''), '0'), '.');

        return $this
            ->markdown('mail.fireberry.trial-recap', [
                'headline' => trans('fireberry.recap.headline_' . $this->stage),
                'greeting' => trans('fireberry.recap.greeting', ['name' => $this->owner->name]),
                'stats' => $this->stats['sent'] > 0
                    ? trans('fireberry.recap.stats', $this->stats)
                    : trans('fireberry.recap.stats_empty'),
                'next' => trans('fireberry.recap.' . $this->stage, ['plan' => $plan]),
                'price' => isset($basic['monthly'], $basic['yearly'])
                    ? trans('fireberry.recap.price', ['plan' => $plan, 'monthly' => $format($basic['monthly']), 'yearly' => $format($basic['yearly'])])
                    : null,
                'cta' => trans('fireberry.recap.cta'),
                'url' => (string) config('fireberry.host_origin', 'https://app.fireberry.com'),
                'preheader' => trans('fireberry.recap.preheader', $this->stats),
            ])
            ->subject(trans('fireberry.recap.subject_' . $this->stage));
    }
}
