<?php

namespace App\Mail;

use App\Models\User;
use App\Service\Plans\PlanPolicy;
use Carbon\CarbonInterface;
use Illuminate\Bus\Queueable;
use Illuminate\Queue\SerializesModels;

/**
 * "You are running low on signed documents", or "you have used them all".
 *
 * Queued, unlike the signer identity code: nobody is sitting on a page waiting
 * for it, and a mail failure must not take the nightly job down with it.
 *
 * The copy deliberately states the numbers rather than only the percentage.
 * "80% used" tells an owner nothing actionable; "120 of 150 this month" tells
 * them whether the thirty left will cover the week. It names the plan that
 * lifts the limit on every tier, and the button goes straight to it: checkout,
 * a plan change for a paying subscriber, or a conversation for Unlimited.
 */
class SignatureQuotaWarningMail extends OpenFormMail
{
    use Queueable;
    use SerializesModels;

    public function __construct(
        public User $owner,
        public int $used,
        public int $allowance,
        public int $threshold,
        public string $periodLabel,
        public string $manageUrl,
        // The plan the button leads to. Null when no plan would lift the limit,
        // and the button falls back to the price list.
        public ?string $targetTier = null,
        // How the button gets there: checkout, change, contact or pricing
        // (see SignedAllowance::upgradeLink()).
        public string $linkKind = 'pricing',
        // The signature-form trial, when the owner can still start it: see
        // PlanTrialService::reofferFor().
        public ?array $trialOffer = null,
        // The target plan's monthly signed-document allowance, for the offer line.
        public ?int $targetAllowance = null,
        // When an exhausted allowance starts over; null for a window that does
        // not reset on a date.
        public ?CarbonInterface $resetsAt = null,
        // Up to five of the account's live forms that collect signatures, with
        // their Markdown already escaped, and how many more there are.
        public array $liveForms = [],
        public int $moreLiveForms = 0,
        // While the signature-form trial supplies the plan: when it ends, and
        // Free's monthly allowance after it. The copy then speaks of the trial
        // instead of an allowance that resets.
        public ?CarbonInterface $trialEndsAt = null,
        public ?int $freeAllowance = null,
    ) {
    }

    /**
     * Build the message.
     *
     * @return $this
     */
    public function build()
    {
        $remaining = max(0, $this->allowance - $this->used);
        $exhausted = $remaining === 0;

        return $this
            ->markdown('mail.billing.signature-quota-warning', [
                'name' => $this->owner->name,
                'used' => $this->used,
                'allowance' => $this->allowance,
                'remaining' => $remaining,
                'exhausted' => $exhausted,
                // The trial's word is resolved here, under the mail's own locale.
                'periodLabel' => $this->trialEndsAt !== null
                    ? trans('messages.mail.signature_quota.period.trial')
                    : $this->periodLabel,
                'manageUrl' => $this->manageUrl,
                'planLabel' => $this->targetTier !== null ? PlanPolicy::tierLabel($this->targetTier) : null,
                'contactSales' => $this->linkKind === 'contact',
                'resetsOn' => $this->day($this->resetsAt),
                'trialEndsOn' => $this->day($this->trialEndsAt),
                'freeAllowance' => $this->freeAllowance,
                'formTitles' => $this->liveForms,
                'moreForms' => $this->moreLiveForms,
                'trial' => $this->trialOffer !== null ? [
                    'plan' => PlanPolicy::tierLabel($this->trialOffer['tier']),
                    'days' => $this->trialOffer['days'],
                    'count' => $this->trialOffer['allowance'],
                    'url' => $this->trialOffer['url'],
                ] : null,
            ])
            ->subject(trans(
                $exhausted
                    ? 'messages.mail.subject.signature_quota_exhausted'
                    : 'messages.mail.subject.signature_quota_warning'
            ));
    }

    private function day(?CarbonInterface $at): ?string
    {
        return $at?->copy()
            ->setTimezone(config('email.send_window.timezone', 'Asia/Jerusalem'))
            ->isoFormat('LL');
    }
}
